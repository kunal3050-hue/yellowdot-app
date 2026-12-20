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
  const due = shortDate(invoice.dueDate);
  notif.notifyAsync(() => notif.fireForStudent(invoice.studentId, schoolId, {
    type:     notif.TYPES.FEE_INVOICE,
    childId:  invoice.studentId,
    title:    `New fee bill for ${who}`,
    message:  `${rupees(invoice.totalAmount)}${due ? `, due ${due}` : ""}. Tap to view the bill.`,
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
    title:    `Payment received for ${who}`,
    message:  `${rupees(payment.amount)} received, thank you.` +
              (left > 0 ? ` ${rupees(left)} still due.` : " The bill is fully paid."),
    deepLink: payment.paymentId ? `/parent-fees/receipt/${payment.paymentId}` : "/parent-fees",
  }));
}

function invoiceVoided(invoice, { schoolId } = {}) {
  if (!invoice?.studentId || !schoolId) return;
  const who = firstName(invoice.studentName);
  const month = monthName(invoice.period);
  notif.notifyAsync(() => notif.fireForStudent(invoice.studentId, schoolId, {
    type:     notif.TYPES.FEE_INVOICE_VOID,
    childId:  invoice.studentId,
    title:    `Fee bill cancelled for ${who}`,
    message:  `The ${rupees(invoice.totalAmount)} bill${month ? ` for ${month}` : ""} has been cancelled. You don't need to pay it.`,
    deepLink: invoice.invoiceId ? `/parent-fees/invoice/${invoice.invoiceId}` : "/parent-fees",
  }));
}

function paymentReversed(payment, invoice, { schoolId } = {}) {
  if (!payment?.studentId || !schoolId) return;
  const who = firstName(payment.studentName);
  const on = shortDate(payment.paymentDate);
  const due = Number(invoice?.balance) || 0;
  notif.notifyAsync(() => notif.fireForStudent(payment.studentId, schoolId, {
    type:     notif.TYPES.FEE_PAYMENT_REVERSED,
    childId:  payment.studentId,
    title:    `Payment reversed for ${who}`,
    message:  `The ${rupees(payment.amount)} payment${on ? ` recorded on ${on}` : ""} has been reversed.` +
              (due > 0 ? ` ${rupees(due)} is now due.` : "") +
              " Please contact the school if you have questions.",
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
      title: `Fee due on ${shortDate(inv.dueDate)}`,
      message: `${amount} for ${who} is due in 3 days.`,
    };
    case "due": return {
      type: notif.TYPES.FEE_DUE_TODAY,
      title: "Fee due today",
      message: `${amount} for ${who} is due today.`,
    };
    default: return {
      type: notif.TYPES.FEE_OVERDUE,
      title: "Fee overdue",
      message: `${amount} for ${who} was due on ${shortDate(inv.dueDate)}. Please pay at the earliest.`,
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
    const text = reminderText(stage, inv);
    await notify(inv.studentId, inv.schoolId, {
      ...text,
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
    console.error("[fee-reminders] pass failed:", err.message);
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
