/**
 * tallyExport.test.js — Report Center · Tally export
 *
 * Every voucher balances to the paisa (Tally refuses one that does not), uses
 * Tally's sign rule, and names the school's own ledgers. Void invoices,
 * reversed payments, pending expenses, unpaid refunds and draft payroll never
 * leave the app. Only owners/admins with report_center.export reach it.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch = fake.batch;

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const PAGES = ["report-center", "billing", "expense-profit"];
const FULL = { report_center: { view: true, export: true } };
const pro = { tenantId: "S1", subscriptionPlan: "professional", planVersion: 1, status: "active" };
const CALLERS = {
  owner:    { userId: "o1", role: "center_owner", schoolId: "S1", name: "Owner", permissions: PAGES, roleMatrix: FULL, tenant: pro },
  noExport: { userId: "v1", role: "center_admin", schoolId: "S1", permissions: PAGES, roleMatrix: { report_center: { view: true } }, tenant: pro },
  principal:{ userId: "p1", role: "principal",    schoolId: "S1", permissions: ["report-center", "billing"], roleMatrix: FULL, tenant: pro },
  starter:  { userId: "s1", role: "center_owner", schoolId: "S1", permissions: PAGES, roleMatrix: FULL, tenant: { ...pro, subscriptionPlan: "starter" } },
  other:    { userId: "x1", role: "center_owner", schoolId: "S2", permissions: PAGES, roleMatrix: FULL, tenant: pro },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => {
    const { tenant, ...user } = CALLERS[req.headers["x-test-user"]];
    req.user = user;
    req.tenant = tenant;
    next();
  },
});

// ── Records, as the owning services return them ────────────────────────────
const INVOICES = [
  { // fees + discount + late fee + 18% GST on activity, and a credit note
    invoiceId: "inv1", invoiceNumber: "INV-001", studentId: "YD01", studentName: "Aarav Shah", class: "Nursery",
    period: "2026-12", invoiceDate: "2026-12-01", voided: false,
    lines: [
      { feeType: "tuition", kind: "fee", amount: 5000.1 },
      { feeType: "activity", kind: "fee", amount: 1000 },
      { feeType: "tuition", kind: "discount", amount: -500.05 },
      { feeType: "other", kind: "late_fee", amount: 100 },
    ],
    taxRows: [{ feeType: "activity", rate: 18, taxable: 1000, cgst: 90, sgst: 90 }],
    subtotal: 5600.05, taxTotal: 180,
    adjustments: [{ adjustmentId: "a1", amount: -250, reason: "Holiday week", createdAt: "2026-12-10T05:00:00.000Z" }],
  },
  { invoiceId: "inv2", invoiceNumber: "INV-002", studentId: "YD02", studentName: "Zoya <&> Khan", class: "Playgroup",
    period: "2026-12", invoiceDate: "2026-12-02", voided: true,
    lines: [{ feeType: "tuition", kind: "fee", amount: 4000 }], taxRows: [], subtotal: 4000, taxTotal: 0, adjustments: [] },
  { invoiceId: "inv3", invoiceNumber: "INV-003", studentId: "YD03", studentName: "Old Bill", class: "Nursery",
    period: "2026-11", invoiceDate: "2026-11-01", voided: false,
    lines: [{ feeType: "tuition", kind: "fee", amount: 3000 }], taxRows: [], subtotal: 3000, taxTotal: 0,
    adjustments: [{ adjustmentId: "a2", amount: -100, reason: "Late join", createdAt: "2026-12-05T06:00:00.000Z" }] },
];
const PAYMENTS = [
  { paymentId: "pay1", receiptNumber: "RCPT-001", invoiceNumber: "INV-001", studentId: "YD01", studentName: "Aarav Shah", amount: 3000, paymentMode: "cash", paymentDate: "2026-12-03", reversed: false, reference: "" },
  { paymentId: "pay2", receiptNumber: "RCPT-002", invoiceNumber: "INV-001", studentId: "YD01", studentName: "Aarav Shah", amount: 2530.05, paymentMode: "upi", paymentDate: "2026-12-04", reversed: false, reference: "UTR9" },
  { paymentId: "pay3", receiptNumber: "RCPT-003", invoiceNumber: "INV-001", studentId: "YD01", studentName: "Aarav Shah", amount: 99, paymentMode: "cash", paymentDate: "2026-12-04", reversed: true, reference: "" },
];
const EXPENSES = [
  { id: "exp000001", date: "2026-12-05", category: "food", categoryLabel: "Food & snacks", amount: 1200.5, paidTo: "Fresh Mart", paymentMode: "cash", status: "approved", note: "" },
  { id: "exp000002", date: "2026-12-06", category: "repairs", categoryLabel: "Repairs & maintenance", amount: 800, paidTo: "Raju", paymentMode: "bank", status: "pending", note: "" },
];
const REFUNDS = [
  { refundId: "ref000001", receiptNumber: "RCPT-001", studentId: "YD01", studentName: "Aarav Shah", amount: 200, status: "paid", paidOutDate: "2026-12-08", payoutMode: "bank_transfer", payoutReference: "UTR1", reason: "Overpaid" },
  { refundId: "ref000002", receiptNumber: "RCPT-002", studentId: "YD01", studentName: "Aarav Shah", amount: 50, status: "approved", paidOutDate: "", payoutMode: "", reason: "" },
];
const RUNS = [
  { runId: "run11", year: 2026, month: 11, status: "locked", totals: { gross: 100000, deductions: 7200, net: 92800, employees: 6 } },
  { runId: "run12", year: 2026, month: 12, status: "draft", totals: { gross: 99000, deductions: 0, net: 99000, employees: 6 } },
];
const DATA = { invoices: INVOICES, payments: PAYMENTS, expenses: EXPENSES, refunds: REFUNDS, runs: RUNS };

const forSchool = (schoolId, rows) => (schoolId === "S1" ? rows : []);
const realBilling = require("../services/billingService");
stub("services/billingService.js", {
  ...realBilling,
  listInvoices: async ({ schoolId }) => forSchool(schoolId, INVOICES).filter(i => !i.voided),
  listPayments: async ({ schoolId, from, to }) => forSchool(schoolId, PAYMENTS).filter(p => !p.reversed && p.paymentDate >= from && p.paymentDate <= to),
});
const realExp = require("../services/expenseService");
stub("services/expenseService.js", { ...realExp, approvedBetween: async (schoolId, from, to) => forSchool(schoolId, EXPENSES).filter(e => e.status === "approved" && e.date >= from && e.date <= to) });
const realRefunds = require("../services/feeRefundService");
stub("services/feeRefundService.js", { ...realRefunds, paidBetween: async (schoolId, from, to) => forSchool(schoolId, REFUNDS).filter(r => r.status === "paid" && r.paidOutDate >= from && r.paidOutDate <= to) });
const realPayroll = require("../services/payrollService");
stub("services/payrollService.js", { ...realPayroll, listRuns: async ({ schoolId }) => forSchool(schoolId, RUNS) });

const tally = require("../services/tallyExportService");
const { toPaise } = require("../services/billingMoney");

const app = express();
app.use(express.json());
app.use(require("../routes/reportCenterRoutes"));
let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, url, { method = "GET", body } = {}) {
  const res = await fetch(base + url, {
    method, headers: { "x-test-user": who, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, disposition: res.headers.get("content-disposition"),
    body: type.includes("json") ? await res.json() : await res.text() };
}

const balanced = v => v.entries.reduce((t, e) => t + (e.dr ? 1 : -1) * toPaise(e.amount), 0) === 0;
const DEC = { from: "2026-12-01", to: "2026-12-31" };

// ── Pure ─────────────────────────────────────────────────────────────────────

test("every voucher balances to the paisa", () => {
  const { vouchers } = tally.buildVouchers(DATA, { from: "2026-11-01", to: "2026-12-31" });
  assert.ok(vouchers.length > 0);
  for (const v of vouchers) assert.ok(balanced(v), `${v.type} ${v.number} does not balance`);
});

test("sales: income by fee type, discount and late fee apart, GST split, child debited the bill", () => {
  const { vouchers, issues } = tally.buildVouchers(DATA, { ...DEC, kinds: ["sales"] });
  const sale = vouchers.find(v => v.number === "INV-001");
  const amt = name => sale.entries.find(e => e.ledger === name);
  assert.equal(sale.type, "Sales");
  assert.equal(sale.party, "Aarav Shah (YD01)");
  assert.deepEqual(amt("Aarav Shah (YD01)"), { ledger: "Aarav Shah (YD01)", dr: true, amount: 5780.05 });
  assert.deepEqual(amt("Tuition Fees"), { ledger: "Tuition Fees", dr: false, amount: 5000.1 });
  assert.deepEqual(amt("Fee Discounts"), { ledger: "Fee Discounts", dr: true, amount: 500.05 });
  assert.deepEqual(amt("Late Fee Income"), { ledger: "Late Fee Income", dr: false, amount: 100 });
  assert.equal(amt("Output CGST").amount, 90);
  assert.equal(amt("Output SGST").amount, 90);
  assert.deepEqual(issues, []);
  // Void invoices never go; a credit note on November's bill made in December does.
  assert.ok(!vouchers.some(v => v.number === "INV-002" || v.number === "INV-003"));
  const notes = vouchers.filter(v => v.type === "Credit Note").map(v => [v.number, v.date, v.amount]);
  assert.deepEqual(notes, [["INV-003-CN1", "2026-12-05", 100], ["INV-001-CN1", "2026-12-10", 250]]);
});

test("receipts, expenses, refunds: only what really moved, to cash or bank by mode", () => {
  const { vouchers } = tally.buildVouchers(DATA, { ...DEC, kinds: ["receipts", "expenses", "refunds"] });
  assert.deepEqual(vouchers.map(v => [v.type, v.number, v.entries[0].ledger, v.entries[1].ledger]), [
    ["Receipt", "RCPT-001", "Cash", "Aarav Shah (YD01)"],
    ["Receipt", "RCPT-002", "Bank Account", "Aarav Shah (YD01)"],
    ["Payment", "EXP-000001", "Food & snacks", "Cash"],
    ["Payment", "RF-000001", "Aarav Shah (YD01)", "Bank Account"],
  ]);
});

test("payroll: locked run as a journal on its month's last day; drafts stay out", () => {
  const { vouchers } = tally.buildVouchers(DATA, { from: "2026-11-01", to: "2026-12-31", kinds: ["payroll"] });
  assert.equal(vouchers.length, 1);
  const [j] = vouchers;
  assert.equal(j.type, "Journal");
  assert.equal(j.date, "2026-11-30");
  assert.deepEqual(j.entries, [
    { ledger: "Salaries", dr: true, amount: 100000 },
    { ledger: "Salary Payable", dr: false, amount: 92800 },
    { ledger: "Salary Deductions Payable", dr: false, amount: 7200 },
  ]);
  // A range that stops before the 30th leaves November's salaries for the next export.
  assert.equal(tally.buildVouchers(DATA, { from: "2026-11-01", to: "2026-11-29", kinds: ["payroll"] }).vouchers.length, 0);
});

test("the school's ledger names and one-ledger-for-all mode are used", () => {
  const settings = tally.resolveSettings({ partyMode: "single", ledgers: { cash: "Cash in Hand", fee_tuition: "Tuition Fee A/c" } });
  const { vouchers } = tally.buildVouchers(DATA, { ...DEC, kinds: ["sales", "receipts"], settings });
  const sale = vouchers.find(v => v.number === "INV-001");
  assert.equal(sale.party, "Fee Receivable");
  assert.ok(sale.entries.some(e => e.ledger === "Tuition Fee A/c"));
  assert.equal(vouchers.find(v => v.number === "RCPT-001").entries[0].ledger, "Cash in Hand");
});

test("XML: Tally's sign rule, escaped text, and masters for every ledger used", () => {
  const { vouchers } = tally.buildVouchers(DATA, { ...DEC, kinds: ["receipts"] });
  const xml = tally.toTallyXml(vouchers, { companyName: "Yellow Dot & Co" });
  assert.match(xml, /<SVCURRENTCOMPANY>Yellow Dot &amp; Co<\/SVCURRENTCOMPANY>/);
  assert.match(xml, /<VOUCHER VCHTYPE="Receipt" ACTION="Create"/);
  assert.match(xml, /<DATE>20261203<\/DATE>/);
  assert.match(xml, /<LEDGERNAME>Cash<\/LEDGERNAME><ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE><ISPARTYLEDGER>No<\/ISPARTYLEDGER><AMOUNT>-3000.00<\/AMOUNT>/);
  assert.match(xml, /<LEDGERNAME>Aarav Shah \(YD01\)<\/LEDGERNAME><ISDEEMEDPOSITIVE>No<\/ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes<\/ISPARTYLEDGER><AMOUNT>2530.05<\/AMOUNT>/);

  const masters = tally.toMastersXml(tally.ledgersUsed(vouchers, tally.resolveSettings()));
  assert.match(masters, /<LEDGER NAME="Aarav Shah \(YD01\)" ACTION="Create">[\s\S]*?<PARENT>Sundry Debtors<\/PARENT>/);
  assert.match(masters, /<LEDGER NAME="Bank Account" ACTION="Create">[\s\S]*?<PARENT>Bank Accounts<\/PARENT>/);

  const odd = tally.toTallyXml([{ ...vouchers[0], narration: "a<b>&\"c\u0007" }]);
  assert.match(odd, /<NARRATION>a&lt;b&gt;&amp;&quot;c<\/NARRATION>/);
});

test("ranges and kinds are checked", () => {
  assert.throws(() => tally.resolveRange({ from: "2026-12-05", to: "2026-12-01" }), /after the end/);
  assert.throws(() => tally.resolveRange({ from: "2025-01-01", to: "2026-12-01" }), /366 days/);
  assert.deepEqual(tally.resolveRange({ from: "2026-04-01", to: "2027-03-31" }, "2027-04-01"), { from: "2026-04-01", to: "2027-03-31" });
  assert.throws(() => tally.resolveKinds("nope"), /at least one/);
  assert.deepEqual(tally.resolveKinds("payroll,sales"), ["sales", "payroll"]);
});

// ── Routes ───────────────────────────────────────────────────────────────────

test("only owners/admins with export reach Tally; plan without Billing is locked", async () => {
  const owner = await call("owner", "/api/report-center/sections");
  assert.deepEqual(owner.body.sections.find(s => s.id === "tally"), { id: "tally", label: "Tally export", available: true, reason: "" });
  assert.equal((await call("noExport", "/api/report-center/tally")).status, 403);
  assert.equal((await call("principal", "/api/report-center/tally/xml")).status, 403);
  assert.equal((await call("principal", "/api/report-center/tally/settings")).status, 403);
  assert.equal((await call("starter", "/api/report-center/tally")).body.code, "PLAN_LOCKED");
});

test("report, XML, masters and CSV come from the same vouchers", async () => {
  const q = "from=2026-12-01&to=2026-12-31";
  const r = await call("owner", `/api/report-center/tally?${q}`);
  assert.equal(r.status, 200);
  const rep = r.body.report;
  assert.deepEqual(rep.totals.byType.map(t => [t.type, t.count]), [["Sales", 1], ["Credit Note", 2], ["Receipt", 2], ["Payment", 2]]);
  assert.ok(rep.ledgers.some(l => l.name === "Output CGST" && l.group === "Duties & Taxes"));

  const xml = await call("owner", `/api/report-center/tally/xml?${q}`);
  assert.match(xml.type, /application\/xml/);
  assert.match(xml.disposition, /tally-vouchers-2026-12-01_to_2026-12-31\.xml/);
  assert.equal((xml.body.match(/<VOUCHER /g) || []).length, rep.vouchers.length);

  const masters = await call("owner", `/api/report-center/tally/masters?${q}`);
  assert.equal((masters.body.match(/<LEDGER /g) || []).length, rep.ledgers.length);

  const csv = await call("owner", `/api/report-center/tally/export?${q}&table=entries`);
  assert.equal(csv.status, 200);
  const lines = csv.body.trim().split("\r\n");
  assert.equal(lines[0].replace("\uFEFF", ""), "Date,Voucher type,Voucher no.,Ledger,Debit,Credit,Narration,Reference");
  assert.equal(lines.length - 1, rep.entries.length);
  assert.match(lines[1], /^01-12-2026,Sales,INV-001,/);

  // Another school sees none of it.
  assert.equal((await call("other", `/api/report-center/tally?${q}`)).body.report.vouchers.length, 0);
});

test("ledger names: saved per school, defaults kept, used in the next export", async () => {
  const saved = await call("owner", "/api/report-center/tally/settings", { method: "PUT", body: {
    companyName: "Yellow Dot Seawoods", partyMode: "student",
    ledgers: { cash: "  Petty Cash \n", bank: "HDFC Current A/c", nope: "x", sgst: "" },
  } });
  assert.equal(saved.status, 200);
  const ledger = key => saved.body.settings.ledgers.find(l => l.key === key);
  assert.equal(ledger("cash").name, "Petty Cash");
  assert.equal(ledger("sgst").name, "Output SGST");
  assert.equal(saved.body.settings.companyName, "Yellow Dot Seawoods");

  const r = await call("owner", "/api/report-center/tally?from=2026-12-03&to=2026-12-04&kinds=receipts");
  assert.deepEqual(r.body.report.vouchers.map(v => v.entries[0].ledger), ["Petty Cash", "HDFC Current A/c"]);
  const xml = await call("owner", "/api/report-center/tally/xml?from=2026-12-03&to=2026-12-04&kinds=receipts");
  assert.match(xml.body, /<SVCURRENTCOMPANY>Yellow Dot Seawoods<\/SVCURRENTCOMPANY>/);

  assert.equal((await call("other", "/api/report-center/tally/settings")).body.settings.ledgers.find(l => l.key === "cash").name, "Cash");
  assert.equal((await call("owner", "/api/report-center/tally/settings", { method: "PUT", body: { partyMode: "weird" } })).status, 400);
});
