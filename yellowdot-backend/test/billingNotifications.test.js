/**
 * billingNotifications.test.js — parents hear about bills, payments and due dates
 *
 * Runs the real billing service against the in-memory fakeFirestore, so a bill
 * raised or a payment recorded goes through the code that ships and the notice
 * is read back from the parent's notifications. The reminder pass gets a fixed
 * clock and a recording notifier, never real parents.
 */

const test   = require("node:test");
const assert = require("node:assert");
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const { db }  = require("../firebaseAdmin");
const billing = require("../services/billingService");
const bn      = require("../services/billingNotifications");

const CTX = { schoolId: "school-a", centerId: "centre-1", actorUserId: "user-admin" };

function withFakeDb(fn) {
  const saved = { collection: db.collection, runTransaction: db.runTransaction, batch: db.batch };
  const fake = createFakeFirestore();
  db.collection = fake.collection;
  db.runTransaction = fake.runTransaction;
  db.batch = fake.batch;
  return (async () => { try { return await fn(fake); } finally { Object.assign(db, saved); } })();
}

/** Notices are fire-and-forget; wait until `count` have landed. */
async function notices(fake, count) {
  for (let i = 0; i < 50; i++) {
    const list = fake.all("notifications");
    if (list.length >= count) return list;
    await new Promise(r => setImmediate(r));
  }
  return fake.all("notifications");
}

function seedFamily(fake, studentId = "YD001") {
  fake.seed("students", studentId, {
    studentId, studentName: "Aarav Shah", class: "Playgroup",
    status: "Active", schoolId: CTX.schoolId, centerId: CTX.centerId,
  });
  fake.seed("parents", "parent-1", { schoolId: CTX.schoolId, studentIds: [studentId] });
}

const NOW = new Date();
const pad = n => String(n).padStart(2, "0");
const PERIOD = `${NOW.getFullYear()}-${pad(NOW.getMonth() + 1)}`;
const DUE = (() => { const l = new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0); return `${l.getFullYear()}-${pad(l.getMonth() + 1)}-${pad(l.getDate())}`; })();

async function raiseBill(amount = 5000) {
  const plan = await billing.createPlan({ name: "Tuition", feeType: "tuition", amount, cadence: "monthly", effectiveFrom: "2026-01-01" }, CTX);
  return billing.createInvoice({ studentId: "YD001", period: PERIOD, dueDate: DUE, lines: [{ planId: plan.planId }] }, CTX);
}

// ── Bill raised, payment recorded ────────────────────────────────────────────

test("raising a bill tells the child's parent, with the amount and a link to the bill", () => withFakeDb(async (fake) => {
  seedFamily(fake);
  const invoice = await raiseBill(5000);
  const [n] = await notices(fake, 1);
  assert.equal(n.type, "fee_invoice");
  assert.equal(n.parentId, "parent-1");
  assert.equal(n.title, "New fee bill for Aarav");
  assert.match(n.message, /^₹5,000, due \d+ [A-Z][a-z]+\. Tap to view the bill\.$/);
  assert.equal(n.deepLink, `/parent-fees/invoice/${invoice.invoiceId}`);
}));

test("a monthly run tells each billed family once", () => withFakeDb(async (fake) => {
  seedFamily(fake);
  await billing.createPlan({ name: "Tuition", feeType: "tuition", amount: 4000, cadence: "monthly", effectiveFrom: "2026-01-01", classes: ["Playgroup"] }, CTX);
  const run = await billing.generateForPeriod({ period: PERIOD, dryRun: false, ...CTX }, CTX);
  assert.equal(run.createdCount, 1);
  const list = await notices(fake, 1);
  assert.equal(list.filter(n => n.type === "fee_invoice").length, 1);
}));

test("recording a payment tells the parent what was received and what is still due", () => withFakeDb(async (fake) => {
  seedFamily(fake);
  const invoice = await raiseBill(5000);
  await notices(fake, 1);
  const { payment } = await billing.recordPayment({ invoiceId: invoice.invoiceId, amount: 2000, paymentMode: "cash" }, CTX);
  const list = await notices(fake, 2);
  const n = list.find(x => x.type === "payment_received");
  assert.ok(n, "a payment notice");
  assert.equal(n.title, "Payment received for Aarav");
  assert.equal(n.message, "₹2,000 received, thank you. ₹3,000 still due.");
  assert.equal(n.deepLink, `/parent-fees/receipt/${payment.paymentId}`);

  await billing.recordPayment({ invoiceId: invoice.invoiceId, amount: 3000, paymentMode: "upi", reference: "UPI-123" }, CTX);
  const last = (await notices(fake, 3)).filter(x => x.type === "payment_received").pop();
  assert.equal(last.message, "₹3,000 received, thank you. The bill is fully paid.");
}));

test("a family with no linked parent account is simply skipped", () => withFakeDb(async (fake) => {
  fake.seed("students", "YD001", { studentId: "YD001", studentName: "Aarav Shah", class: "Playgroup", status: "Active", schoolId: CTX.schoolId, centerId: CTX.centerId });
  await raiseBill();
  assert.deepEqual(await notices(fake, 1), []);
}));

// ── Reminders ────────────────────────────────────────────────────────────────

test("reminders fall 3 days before, on the day, and 1 and 7 days after; never otherwise", () => {
  const due = "2026-12-20";
  assert.equal(bn.stageFor(due, "2026-12-17"), "before_3");
  assert.equal(bn.stageFor(due, "2026-12-20"), "due");
  assert.equal(bn.stageFor(due, "2026-12-21"), "overdue_1");
  assert.equal(bn.stageFor(due, "2026-12-27"), "overdue_7");
  for (const d of ["2026-12-16", "2026-12-18", "2026-12-19", "2026-12-22", "2026-12-28", "2027-01-20"]) {
    assert.equal(bn.stageFor(due, d), null, d);
  }
  assert.equal(bn.stageFor("", "2026-12-20"), null);
});

const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`);   // school time

function seedInvoice(fake, id, over = {}) {
  fake.seed("feeInvoices", id, {
    schoolId: CTX.schoolId, studentId: "YD001", studentName: "Aarav Shah",
    dueDate: "2026-12-20", balance: 7000, status: "Pending", voided: false, ...over,
  });
}

test("the reminder pass sends each owed reminder once, with the balance and a link", () => withFakeDb(async (fake) => {
  seedInvoice(fake, "inv-due");
  seedInvoice(fake, "inv-later", { dueDate: "2026-12-23" });
  seedInvoice(fake, "inv-old", { dueDate: "2026-12-05", status: "Overdue" });   // 15 days late: nothing
  seedInvoice(fake, "inv-paid", { balance: 0, status: "Paid" });
  seedInvoice(fake, "inv-void", { status: "Void", voided: true });
  const sent = [];
  const notify = async (studentId, schoolId, payload) => sent.push({ studentId, schoolId, ...payload });

  const result = await bn.runReminders({ now: at("2026-12-20", "10:05"), notify });
  assert.deepEqual(result.map(r => `${r.invoiceId}/${r.stage}`).sort(), ["inv-due/due", "inv-later/before_3"]);
  const due = sent.find(s => s.deepLink.endsWith("inv-due"));
  assert.equal(due.type, "fee_due_today");
  assert.equal(due.title, "Fee due today");
  assert.equal(due.message, "₹7,000 for Aarav is due today.");
  assert.equal(due.schoolId, CTX.schoolId);
  assert.equal(sent.find(s => s.deepLink.endsWith("inv-later")).title, "Fee due on 23 Dec");

  // Later the same day, or after a restart: nothing new.
  assert.deepEqual(await bn.runReminders({ now: at("2026-12-20", "15:00"), notify }), []);
  assert.equal(sent.length, 2);
}));

test("no reminders before 10:00 school time", () => withFakeDb(async (fake) => {
  seedInvoice(fake, "inv-due");
  const sent = [];
  assert.deepEqual(await bn.runReminders({ now: at("2026-12-20", "09:30"), notify: async () => sent.push(1) }), []);
  assert.equal(sent.length, 0);
}));

test("overdue reminders name the due date", () => withFakeDb(async (fake) => {
  seedInvoice(fake, "inv-due", { status: "Overdue", balance: 2500.5 });
  const sent = [];
  await bn.runReminders({ now: at("2026-12-27", "11:00"), notify: async (s, sc, p) => sent.push(p) });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "fee_overdue");
  assert.equal(sent[0].message, "₹2,500.50 for Aarav was due on 20 Dec. Please pay at the earliest.");
}));

// ── Bill cancelled, payment reversed ─────────────────────────────────────────

test("cancelling a bill tells the parent they need not pay it, without the staff reason", () => withFakeDb(async (fake) => {
  seedFamily(fake);
  const invoice = await raiseBill(5000);
  await notices(fake, 1);
  await billing.voidInvoice(invoice.invoiceId, "Raised for the wrong child", CTX);
  const n = (await notices(fake, 2)).find(x => x.type === "fee_invoice_void");
  assert.ok(n, "a cancellation notice");
  assert.equal(n.title, "Fee bill cancelled for Aarav");
  assert.equal(n.message, `The ₹5,000 bill for ${bn.monthName(PERIOD)} has been cancelled. You don't need to pay it.`);
  assert.doesNotMatch(n.message, /wrong child/);
  assert.equal(n.deepLink, `/parent-fees/invoice/${invoice.invoiceId}`);
}));

test("reversing a payment tells the parent what is due again, without the staff reason", () => withFakeDb(async (fake) => {
  seedFamily(fake);
  const invoice = await raiseBill(5000);
  const { payment } = await billing.recordPayment({ invoiceId: invoice.invoiceId, amount: 2000, paymentMode: "cash" }, CTX);
  await notices(fake, 2);
  await billing.reversePayment(payment.paymentId, "Cheque bounced", CTX);
  const n = (await notices(fake, 3)).find(x => x.type === "payment_reversed");
  assert.ok(n, "a reversal notice");
  assert.equal(n.title, "Payment reversed for Aarav");
  assert.match(n.message, /^The ₹2,000 payment recorded on \d+ [A-Z][a-z]+ has been reversed\. ₹5,000 is now due\. Please contact the school if you have questions\.$/);
  assert.doesNotMatch(n.message, /bounced/i);
  assert.equal(n.priority, "high");
  assert.equal(n.deepLink, `/parent-fees/invoice/${invoice.invoiceId}`);
}));

test("a month name reads as the parent would say it", () => {
  assert.equal(bn.monthName("2026-12"), "December 2026");
  assert.equal(bn.monthName("bad"), "");
});
