/**
 * billingNotifications.js — tell parents about bills, payments and due dates
 * ─────────────────────────────────────────────────────────────────────────────
 * Goes through notificationService, so each notice lands in the parent's bell
 * and, where the parent's phone is registered, as a phone notification.
 *
 *   invoiceRaised     a bill was raised (one at a time, or by a monthly run)
 *   paymentRecorded   staff recorded a payment against a bill
 *   invoiceVoided     a bill was cancelled
 *   paymentReversed   a recorded payment was reversed
 *   runReminders      once a day, for each unpaid bill:
 *                       3 days before it is due    "due on <date>"
 *                       on the due date            "due today"
 *                       1 and 7 days after it      "overdue"
 *
 * ── Only on the day, never catching up ───────────────────────────────────────
 * A reminder is sent only on its own day. A bill already 15 days overdue gets
 * nothing, so switching this on does not message every family with an old
 * balance at once, and a server that was down on a reminder day skips it
 * rather than sending it late. After the 7-day overdue notice the school
 * follows up in person: an app that nags weekly forever gets muted.
 *
 * ── Once per bill and stage ──────────────────────────────────────────────────
 * feeReminders/{invoiceId}__{stage} is created in a transaction before anyone
 * is told, as medicationReminders does, so restarts and a second server never
 * send twice. Sent from REMIND_FROM_HOUR school time, not at midnight.
 *
 * Cancellations and reversals never quote the staff member's reason: it is
 * written for the audit trail ("bounced cheque", "wrong child") and is not
 * always worded for a parent. The notice points them to the school instead.
 *
 * Every notice is fire-and-forget for the caller: a notification problem never
 * fails the billing write that triggered it.
 */

const { db } = require("../firebaseAdmin");
const notif  = require("./notificationService");
const { schoolToday, SCHOOL_TIMEZONE } = require("../utils/schoolDate");
const { text } = require("./notificationText");
const { jobFailed } = require("./errorMonitor");

const TICK_MS          = 60 * 60 * 1000;   // hourly
const REMIND_FROM_HOUR = 10;               // 10:00 school time
const STAGES = [
  { stage: "before_3", offset: -3 },
  { stage: "due",      offset:  0 },
  { stage: "overdue_1", offset: 1 },
  { stage: "overdue_7", offset: 7 },
];

let timer = null;

// ── Formatting ───────────────────────────────────────────────────────────────

function rupees(v) {
  const n = Number(v) || 0;
  const paise = Number.isInteger(n) ? 0 : 2;   // ₹5,000 but ₹2,500.50
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: paise, maximumFractionDigits: paise })}`;
}

/** "2026-12-25" → "25 Dec". */
function shortDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Whole days from `a` to `b`, both "YYYY-MM-DD". */
function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

function schoolHour(d, timeZone = SCHOOL_TIMEZONE) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(d));
}

/** "2026-12" → "December 2026". */
function monthName(period) {
  if (!/^\d{4}-\d{2}$/.test(period || "")) return "";
  return new Date(`${period}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

const firstName = name => String(name || "").trim().split(/\s+/)[0] || "your child";

// ── Event notices ────────────────────────────────────────────────────────────

function invoiceRaised(invoice, { schoolId } = {}) {
  if (!invoice?.studentId || !schoolId) return;
  const who = firstName(invoice.studentName);
  const due = shortDate(invoice.dueDate) ? invoice.dueDate : undefined;
  notif.notifyAsync(() => notif.fireForStudent(invoice.studentId, schoolId, {
    type:     notif.TYPES.FEE_INVOICE,
    childId:  invoice.studentId,
    ...text("feeInvoice", { name: who, amount: rupees(invoice.totalAmount), dueDate: due, _variant: due ? "due" : undefined }),
    deepLink: invoice.invoiceId ? `/parent-fees/invoice/${invoice.invoiceId}` : "/parent-fees",
  }));
}

function paymentRecorded(payment, invoice, { schoolId } = {}) {
  if (!payment?.studentId || !schoolId) return;
  const who = firstName(payment.studentName);
  const left = Number(invoice?.balance) || 0;
  notif.notifyAsync(() => notif.fireForStudent(payment.studentId, schoolId, {
    type:     notif.TYPES.FEE_PAYMENT,
    childId:  payment.studentId,
    ...text("feePayment", {
      name: who, amount: rupees(payment.amount), left: left > 0 ? rupees(left) : undefined,
      _variant: left > 0 ? "left" : undefined,
    }),
    deepLink: payment.paymentId ? `/parent-fees/receipt/${payment.paymentId}` : "/parent-fees",
  }));
}

function invoiceVoided(invoice, { schoolId } = {}) {
  if (!invoice?.studentId || !schoolId) return;
  const who = firstName(invoice.studentName);
  const month = monthName(invoice.period) ? invoice.period : undefined;
  notif.notifyAsync(() => notif.fireForStudent(invoice.studentId, schoolId, {
    type:     notif.TYPES.FEE_INVOICE_VOID,
    childId:  invoice.studentId,
    ...text("feeVoid", { name: who, amount: rupees(invoice.totalAmount), month, _variant: month ? "month" : undefined }),
    deepLink: invoice.invoiceId ? `/parent-fees/invoice/${invoice.invoiceId}` : "/parent-fees",
  }));
}

function paymentReversed(payment, invoice, { schoolId } = {}) {
  if (!payment?.studentId || !schoolId) return;
  const who = firstName(payment.studentName);
  const on = shortDate(payment.paymentDate) ? payment.paymentDate : undefined;
  const due = Number(invoice?.balance) || 0;
  notif.notifyAsync(() => notif.fireForStudent(payment.studentId, schoolId, {
    type:     notif.TYPES.FEE_PAYMENT_REVERSED,
    childId:  payment.studentId,
    ...text("feeReversed", {
      name: who, amount: rupees(payment.amount), paidOn: on, left: due > 0 ? rupees(due) : undefined,
      _variant: on && due > 0 ? "onDue" : on ? "on" : due > 0 ? "due" : undefined,
    }),
    deepLink: invoice?.invoiceId ? `/parent-fees/invoice/${invoice.invoiceId}` : "/parent-fees",
  }));
}

// ── Daily reminders ──────────────────────────────────────────────────────────

/** Which reminder a bill due on `dueDate` is owed on `today`, or null. */
function stageFor(dueDate, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate || "")) return null;
  const late = daysBetween(dueDate, today);
  return STAGES.find(s => s.offset === late)?.stage || null;
}

function reminderText(stage, inv) {
  const who = firstName(inv.studentName);
  const amount = rupees(inv.balance);
  switch (stage) {
    case "before_3": return {
      type: notif.TYPES.FEE_REMINDER,
      ...text("feeReminder", { name: who, amount, dueDate: inv.dueDate }),
    };
    case "due": return {
      type: notif.TYPES.FEE_DUE_TODAY,
      ...text("feeDueToday", { name: who, amount }),
    };
    default: return {
      type: notif.TYPES.FEE_OVERDUE,
      ...text("feeOverdue", { name: who, amount, dueDate: inv.dueDate }),
    };
  }
}

async function claim(invoiceId, stage, data) {
  const ref = db.collection("feeReminders").doc(`${invoiceId}__${stage}`);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, { invoiceId, stage, ...data, sentAt: new Date().toISOString() });
    return true;
  });
}

/**
 * One pass. `now` and `notify` are injectable so the rules can be tested
 * without a clock or real parents. Returns the reminders it sent.
 */
async function runReminders({ now = new Date(), notify = notif.fireForStudent } = {}) {
  if (schoolHour(now) < REMIND_FROM_HOUR) return [];
  const today = schoolToday(now);

  // Only bills that can still be owed; Paid and Void never get a reminder.
  const snap = await db.collection("feeInvoices")
    .where("status", "in", ["Pending", "Partial", "Overdue"]).get();

  const sent = [];
  for (const doc of snap.docs) {
    const inv = { invoiceId: doc.id, ...doc.data() };
    if (inv.voided || !(Number(inv.balance) > 0) || !inv.studentId || !inv.schoolId) continue;
    const stage = stageFor(inv.dueDate, today);
    if (!stage) continue;
    if (!(await claim(inv.invoiceId, stage, {
      schoolId: inv.schoolId, studentId: inv.studentId, dueDate: inv.dueDate, balance: Number(inv.balance), date: today,
    }))) continue;
    const words = reminderText(stage, inv);
    await notify(inv.studentId, inv.schoolId, {
      ...words,
      childId:  inv.studentId,
      deepLink: `/parent-fees/invoice/${inv.invoiceId}`,
    });
    sent.push({ invoiceId: inv.invoiceId, stage });
  }
  if (sent.length) console.log(`[fee-reminders] sent ${sent.length}: ${sent.map(s => `${s.invoiceId}/${s.stage}`).join(", ")}`);
  return sent;
}

async function tick() {
  try { return await runReminders(); }
  catch (err) {
    console.error("[fee-reminders] pass failed:", err.message); jobFailed("fee-reminders", err);
    return [];
  }
}

/** Start the hourly timer; a second call is ignored. Started from server.js, never by tests. */
function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  console.log(`[fee-reminders] armed — hourly, from ${REMIND_FROM_HOUR}:00 school time: 3 days before, due day, 1 and 7 days overdue`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = {
  invoiceRaised, paymentRecorded, invoiceVoided, paymentReversed, runReminders, tick, start, stop,
  stageFor, reminderText, rupees, shortDate, monthName, REMIND_FROM_HOUR, STAGES,
};
