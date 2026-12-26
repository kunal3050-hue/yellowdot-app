/**
 * feeAdjustments.test.js — Discounts, Late Fees, Refunds & GST
 *
 * The arithmetic (feePricing) is tested pure. The rest runs Billing for real on
 * the in-memory Firestore: discounts and GST on a raised bill, late fees that
 * only ever rise and stop once only the fee itself is unpaid, waivers that
 * stick, refunds that cannot exceed their payment and block a reversal, and
 * the API's role checks. Every switch is off until the school turns it on, so
 * an existing school's bills read exactly as before.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const { db } = require("../firebaseAdmin");

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

// Route tests pick their caller with a header.
const PAGE = ["fee-adjustments"];
const OWNER_M  = { fee_adjustments: { view: true, create: true, edit: true, approve: true, export: true } };
const CADMIN_M = { fee_adjustments: { view: true, create: true, edit: true, approve: false, export: true } };
const CALLERS = {
  owner:   { userId: "o1", name: "Omar",  role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: OWNER_M },
  cadmin:  { userId: "c1", name: "Chan",  role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: CADMIN_M },
  viewer:  { userId: "v1", name: "Vee",   role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: { fee_adjustments: { view: true } } },
  teacher: { userId: "t1", name: "Tara",  role: "teacher",      schoolId: "S1", permissions: ["attendance"], roleMatrix: {} },
  other:   { userId: "x1", name: "Xav",   role: "center_owner", schoolId: "S2", permissions: PAGE, roleMatrix: OWNER_M },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

const P = require("../services/feePricing");
const billing = require("../services/billingService");
const rules = require("../services/feeRulesStore");
const refunds = require("../services/feeRefundService");
const profit = require("../services/profitService");
const { today, periodOf } = require("../services/billingMoney");

const S = "S1";
const CTX = { schoolId: S, centerId: "", actorUserId: "admin1" };
const PERIOD = periodOf();

function withFakeDb(fn) {
  const saved = { collection: db.collection, runTransaction: db.runTransaction, batch: db.batch };
  const fake = createFakeFirestore();
  db.collection = fake.collection;
  db.runTransaction = fake.runTransaction;
  db.batch = fake.batch;
  return (async () => {
    try { return await fn(fake); } finally { Object.assign(db, saved); }
  })();
}
const seedStudent = (fake, id, over = {}) => fake.seed("students", id, {
  studentId: id, studentName: `Child ${id}`, class: "Nursery", status: "Active", schoolId: S, ...over,
});
const fee = (lineId, feeType, amount, label = feeType) => ({ lineId, kind: "fee", label, feeType, amount, planId: "", dueDate: "" });

// ── Pure arithmetic ──────────────────────────────────────────────────────────

test("percent and fixed discounts stack but never take a fee below zero", () => {
  const lines = [fee("L1", "tuition", 5000), fee("L2", "transport", 1000)];
  const out = P.discountLines(lines, [
    { source: "sibling", label: "Sibling", kind: "percent", value: 10, feeTypes: ["tuition"] },
    { source: "concession", label: "Scholarship", kind: "fixed", value: 6000, feeTypes: [] },
  ]);
  assert.deepEqual(out.map(l => [l.appliesTo, l.amount]), [["L1", -500], ["L1", -4500], ["L2", -1000]]);
  assert.ok(out.every(l => l.kind === "discount"));
  assert.equal(out[0].feeType, "tuition", "a discount line carries the fee type it reduces, for GST");
});

test("GST is charged per fee type on the discounted amount, CGST and SGST rounded separately", () => {
  const lines = [fee("L1", "tuition", 5000), fee("L2", "activity", 333.33),
    { ...fee("D1", "activity", -33.33), kind: "discount" }];
  const { taxRows, taxTotal } = P.computeGst(lines, { activity: 18 });
  assert.equal(taxRows.length, 1, "tuition is exempt");
  assert.deepEqual(taxRows[0], { feeType: "activity", rate: 18, taxable: 300, cgst: 27, sgst: 27 });
  assert.equal(taxTotal, 54);
  assert.equal(P.computeGst(lines, {}).taxTotal, 0, "no rates, no tax — every invoice raised before GST");
});

test("late fee: grace days, fixed, per day with cap, and never before the start date", () => {
  const s = { enabled: true, mode: "fixed", amount: 200, graceDays: 5, startsFrom: "2026-01-01" };
  assert.equal(P.lateFeeFor({ dueDate: "2026-03-10", asOf: "2026-03-15", settings: s }), 0, "still in grace");
  assert.equal(P.lateFeeFor({ dueDate: "2026-03-10", asOf: "2026-03-16", settings: s }), 200);
  assert.equal(P.lateFeeFor({ dueDate: "2025-12-10", asOf: "2026-03-16", settings: s }), 0, "due before late fees were on");
  const d = { ...s, mode: "per_day", amount: 50, cap: 400 };
  assert.equal(P.lateFeeFor({ dueDate: "2026-03-10", asOf: "2026-03-18", settings: d }), 150);
  assert.equal(P.lateFeeFor({ dueDate: "2026-03-10", asOf: "2026-04-30", settings: d }), 400);
  assert.equal(P.lateFeeFor({ dueDate: "2026-03-10", asOf: "2026-04-30", settings: { ...d, enabled: false } }), 0);
});

test("sibling rule: the highest position not above the child's wins; the first child gets none", () => {
  const r = [{ siblingOrder: 2, discountPercent: 10 }, { siblingOrder: 4, discountPercent: 20 }];
  assert.equal(P.siblingRuleFor(r, 1), null);
  assert.equal(P.siblingRuleFor(r, 3).discountPercent, 10);
  assert.equal(P.siblingRuleFor(r, 6).discountPercent, 20);
});

test("the fee type list is the same in Billing and the rules store", () => {
  assert.deepEqual([...rules.FEE_TYPES], [...billing.FEE_TYPES]);
});

// ── Discounts and GST on raised bills ────────────────────────────────────────

test("with everything off, a bill is raised exactly as before", () => withFakeDb(async (fake) => {
  seedStudent(fake, "A", { familyId: "F1", siblingOrder: 1 });
  seedStudent(fake, "B", { familyId: "F1", siblingOrder: 2 });
  const inv = await billing.createInvoice({ studentId: "B", period: PERIOD, lines: [{ label: "Tuition", feeType: "tuition", amount: 5000 }] }, CTX);
  assert.equal(inv.lines.length, 1);
  assert.equal(inv.totalAmount, 5000);
  assert.equal(inv.taxTotal, 0);
  assert.deepEqual(inv.gstRates, {});
}));

test("sibling discount and GST apply when the school turns them on", () => withFakeDb(async (fake) => {
  seedStudent(fake, "A", { familyId: "F1", siblingOrder: 1 });
  seedStudent(fake, "B", { familyId: "F1", siblingOrder: 2 });
  seedStudent(fake, "Gone", { familyId: "F2", siblingOrder: 1, status: "Inactive" });
  seedStudent(fake, "C", { familyId: "F2", siblingOrder: 2 });
  await rules.updateSettings({
    siblingDiscount: { enabled: true, feeTypes: ["tuition"] },
    gst: { enabled: true, gstin: "27ABCDE1234F1Z5", rates: { activity: 18 } },
  }, CTX);

  const lines = [{ label: "Tuition", feeType: "tuition", amount: 5000 }, { label: "Art club", feeType: "activity", amount: 1000 }];
  const b = await billing.createInvoice({ studentId: "B", period: PERIOD, lines }, CTX);
  assert.equal(b.discountTotal, -500, "2nd child: 10% off tuition only");
  assert.equal(b.subtotal, 5500);
  assert.equal(b.taxTotal, 180);
  assert.equal(b.totalAmount, 5680);
  assert.equal(b.gstin, "27ABCDE1234F1Z5");

  const c = await billing.createInvoice({ studentId: "C", period: PERIOD, lines }, CTX);
  assert.equal(c.discountTotal, 0, "an elder sibling who left does not count — C is now the first child");

  // Paying the whole bill settles it, GST included.
  const { invoice } = await billing.recordPayment({ invoiceId: b.invoiceId, amount: 5680 }, CTX);
  assert.equal(invoice.status, "Paid");
}));

test("a concession applies only in its months; the dry run shows discount and tax", () => withFakeDb(async (fake) => {
  seedStudent(fake, "K");
  await billing.createPlan({ name: "Tuition", feeType: "tuition", amount: 4000, cadence: "monthly", effectiveFrom: "2026-01-01" }, CTX);
  await rules.createConcession({ studentId: "K", label: "Staff child", kind: "percent", value: 50, validFrom: PERIOD, validTo: PERIOD }, CTX);
  const run = await billing.generateForPeriod({ ...CTX, period: PERIOD, dryRun: true });
  assert.equal(run.planned[0].discount, -2000);
  assert.equal(run.planned[0].amount, 2000);
  assert.equal(run.discountTotal, -2000);

  const later = `${Number(PERIOD.slice(0, 4)) + 1}${PERIOD.slice(4)}`;
  const run2 = await billing.generateForPeriod({ ...CTX, period: later, dryRun: true });
  assert.equal(run2.planned[0].discount, 0, "the concession ended");
}));

test("a bill written before this module still takes payments and credit notes unchanged", () => withFakeDb(async (fake) => {
  fake.seed("feeInvoices", "OLD", {
    invoiceId: "OLD", invoiceNumber: "INV-1", studentId: "Z", period: "2026-01", dueDate: "2026-01-31",
    lines: [{ lineId: "L1", label: "Tuition", feeType: "tuition", amount: 3000 }],
    adjustments: [], subtotal: 3000, adjustmentTotal: 0, totalAmount: 3000, paidAmount: 0, balance: 3000,
    status: "Overdue", schoolId: S,
  });
  await rules.updateSettings({ gst: { enabled: true, gstin: "27ABCDE1234F1Z5", rates: { tuition: 18 } } }, CTX);
  const credited = await billing.addCreditNote("OLD", { amount: 500, reason: "Holiday" }, CTX);
  assert.equal(credited.totalAmount, 2500, "turning GST on does not tax old bills");
  const { invoice } = await billing.recordPayment({ invoiceId: "OLD", amount: 2500 }, CTX);
  assert.equal(invoice.status, "Paid");
}));

test("a one-off discount comes off before GST and cannot go below what was paid", () => withFakeDb(async (fake) => {
  seedStudent(fake, "M");
  await rules.updateSettings({ gst: { enabled: true, gstin: "27ABCDE1234F1Z5", rates: { activity: 18 } } }, CTX);
  const inv = await billing.createInvoice({ studentId: "M", period: PERIOD, lines: [{ label: "Art", feeType: "activity", amount: 1000 }] }, CTX);
  assert.equal(inv.totalAmount, 1180);
  const d = await billing.addInvoiceDiscount(inv.invoiceId, { kind: "percent", value: 50, reason: "Joined mid-month" }, CTX);
  assert.equal(d.totalAmount, 590);
  await billing.recordPayment({ invoiceId: inv.invoiceId, amount: 590 }, CTX);
  await assert.rejects(
    billing.addInvoiceDiscount(inv.invoiceId, { kind: "fixed", value: 100, reason: "More" }, CTX),
    /below the 590 already paid|Nothing left/,
  );
}));

// ── Late fees ────────────────────────────────────────────────────────────────

test("late fees rise once a day, stop when only the fee is unpaid, and a waiver sticks", () => withFakeDb(async (fake) => {
  seedStudent(fake, "L");
  const inv = await billing.createInvoice({
    studentId: "L", period: "2026-03", invoiceDate: "2026-03-01", dueDate: "2026-03-10",
    lines: [{ label: "Tuition", feeType: "tuition", amount: 3000 }],
  }, CTX);
  await rules.updateSettings({ lateFee: { enabled: true, mode: "per_day", amount: 20, cap: 100, graceDays: 2, startsFrom: "2026-01-01" } }, CTX);

  let r = await billing.applyLateFees({ schoolId: S, asOf: "2026-03-14" });
  assert.equal(r.charged[0].lateFee, 40);
  r = await billing.applyLateFees({ schoolId: S, asOf: "2026-03-14" });
  assert.equal(r.charged.length, 0, "running twice in a day charges nothing new");
  r = await billing.applyLateFees({ schoolId: S, asOf: "2026-03-30" });
  assert.equal(r.charged[0].lateFee, 100, "capped");

  // The original 3000 paid: only the late fee is owed, and it stops growing.
  await billing.recordPayment({ invoiceId: inv.invoiceId, amount: 3000, paymentDate: "2026-03-30" }, CTX);
  r = await billing.applyLateFees({ schoolId: S, asOf: "2026-04-20" });
  assert.equal(r.charged.length, 0);

  const w = await billing.waiveLateFee(inv.invoiceId, "First time", CTX);
  assert.equal(w.lateFee, 0);
  assert.equal(w.status, "Paid");
  assert.ok(w.lateFeeWaived);
  await billing.reversePayment((await billing.listPayments({ schoolId: S }))[0].paymentId, "Bounced", CTX);
  r = await billing.applyLateFees({ schoolId: S, asOf: "2026-04-25" });
  assert.equal(r.charged.length, 0, "a waived bill is never charged again");
}));

// ── Refunds ──────────────────────────────────────────────────────────────────

test("refunds: limited to the payment, approval before payout, and they block a reversal", () => withFakeDb(async (fake) => {
  seedStudent(fake, "R");
  const inv = await billing.createInvoice({ studentId: "R", period: PERIOD, lines: [{ label: "Tuition", feeType: "tuition", amount: 4000 }] }, CTX);
  const { payment } = await billing.recordPayment({ invoiceId: inv.invoiceId, amount: 4000 }, CTX);
  const staff = { schoolId: S, actor: { id: "c1", name: "Chan" }, canApprove: false };
  const boss = { schoolId: S, actor: { id: "o1", name: "Omar" } };

  const r1 = await refunds.request({ paymentId: payment.paymentId, amount: 3000, reason: "Withdrawn" }, staff);
  assert.equal(r1.status, "requested");
  await assert.rejects(refunds.request({ paymentId: payment.paymentId, amount: 1500, reason: "x" }, staff), /At most 1000/);
  await assert.rejects(refunds.markPaid(r1.refundId, { payoutMode: "cash" }, boss), /not been approved/);
  await assert.rejects(billing.reversePayment(payment.paymentId, "oops", CTX), /refund against it/);

  await refunds.approve(r1.refundId, boss);
  await assert.rejects(refunds.markPaid(r1.refundId, { payoutMode: "upi" }, boss), /reference/);
  const paid = await refunds.markPaid(r1.refundId, { payoutMode: "upi", payoutReference: "UTR123", paidOutDate: today() }, boss);
  assert.equal(paid.status, "paid");

  const after = await billing.getInvoice(inv.invoiceId, { schoolId: S });
  assert.equal(after.status, "Paid", "a refund does not reopen the bill");

  const r2 = await refunds.request({ paymentId: payment.paymentId, amount: 1000, reason: "Overcharge" }, { ...boss, canApprove: true });
  assert.equal(r2.status, "approved", "an approver's own refund is approved on save");
  await refunds.reject(r2.refundId, "Changed mind", boss);
  assert.equal((await refunds.refundable(payment.paymentId, { schoolId: S })).available, 1000, "a rejected refund frees its amount");
  await assert.rejects(refunds.get(r1.refundId, { schoolId: "S2" }), /not found/);
}));

test("Expense & Profit subtracts paid refunds from income in their payout month", () => {
  const [row] = profit.computeMonths(["2026-12"], {
    payments: [{ paymentDate: "2026-12-02", amount: 10000, reversed: false }],
    refunds: [
      { status: "paid", paidOutDate: "2026-12-20", amount: 2500.5 },
      { status: "approved", paidOutDate: "", amount: 999 },
      { status: "paid", paidOutDate: "2026-11-30", amount: 100 },
    ],
  });
  assert.equal(row.feesCollected, 10000);
  assert.equal(row.refunds, 2500.5);
  assert.equal(row.income, 7499.5);
});

// ── API ──────────────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());
app.use(require("../routes/feeAdjustmentRoutes"));
let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());
async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method, headers: { "x-test-user": who, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, body: type.includes("json") ? await res.json() : await res.text() };
}

test("API: teachers are refused, a viewer cannot change rules, a centre admin cannot approve", () => withFakeDb(async (fake) => {
  assert.equal((await call("teacher", "GET", "/api/fee-adjustments/settings")).status, 403);
  assert.equal((await call("viewer", "PUT", "/api/fee-adjustments/settings", { gst: { enabled: false } })).status, 403);

  const bad = await call("owner", "PUT", "/api/fee-adjustments/settings", { gst: { enabled: true, gstin: "NOTAGSTIN" } });
  assert.equal(bad.status, 400);

  seedStudent(fake, "Q");
  const inv = await billing.createInvoice({ studentId: "Q", period: PERIOD, lines: [{ label: "Tuition", feeType: "tuition", amount: 1000 }] }, CTX);
  const { payment } = await billing.recordPayment({ invoiceId: inv.invoiceId, amount: 1000 }, CTX);
  const raised = await call("cadmin", "POST", "/api/fee-adjustments/refunds", { paymentId: payment.paymentId, amount: 200, reason: "Holiday" });
  assert.equal(raised.status, 200);
  assert.equal(raised.body.data.status, "requested");
  assert.equal((await call("cadmin", "POST", `/api/fee-adjustments/refunds/${raised.body.data.refundId}/approve`)).status, 403);
  assert.equal((await call("other", "POST", `/api/fee-adjustments/refunds/${raised.body.data.refundId}/approve`)).status, 404, "another school's refund");
  assert.equal((await call("owner", "POST", `/api/fee-adjustments/refunds/${raised.body.data.refundId}/approve`)).status, 200);

  const meta = await call("cadmin", "GET", "/api/fee-adjustments/meta");
  assert.equal(meta.body.abilities.approve, false);
  assert.equal(meta.body.abilities.edit, true);
}));
