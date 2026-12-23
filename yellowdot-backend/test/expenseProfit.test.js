/**
 * expenseProfit.test.js — Expense & Profit (owners/admins, desktop only)
 *
 * Expenses wait for approval; only approved ones count. An approver's own
 * expense is approved on save. Without approve, a person changes only their
 * own unapproved expenses. Profit = fee payments − approved expenses −
 * processed/locked payroll, summed exactly in paise. Everything is
 * school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller. Billing and Payroll have their own tests and are stubbed.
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

const PAGE = ["expense-profit"];
const OWNER_M = { expense_profit: { view: true, create: true, edit: true, delete: true, approve: true, export: true } };
const CADMIN_M = { expense_profit: { view: true, create: true, edit: true, delete: true, approve: false, export: true } };

const CALLERS = {
  owner:   { userId: "o1", name: "Omar",    role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: OWNER_M },
  owner2:  { userId: "o2", name: "Asha",    role: "admin",        schoolId: "S1", permissions: PAGE, roleMatrix: OWNER_M },
  cadmin:  { userId: "c1", name: "Chandra", role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: CADMIN_M },
  cadmin2: { userId: "c2", name: "Dev",     role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: CADMIN_M },
  viewer:  { userId: "v1", name: "Vee",     role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: { expense_profit: { view: true } } },
  teacher: { userId: "t1", name: "Tara",    role: "teacher",      schoolId: "S1", permissions: ["attendance"], roleMatrix: {} },
  other:   { userId: "x1", name: "Xavier",  role: "center_owner", schoolId: "S2", permissions: PAGE, roleMatrix: OWNER_M },
  parent:  { userId: "p1", name: "Pam",     role: "parent",       schoolId: "S1" },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

// Receipts go to a map instead of Storage.
const files = new Map();
stub("services/privateFileStore.js", {
  save: async (p, buf) => { files.set(p, buf); },
  read: async p => files.get(p),
  remove: async p => { files.delete(p); },
});

const realBilling = require("../services/billingService");
stub("services/billingService.js", {
  ...realBilling,
  listPayments: async ({ schoolId, from, to, includeReversed }) => [
    { paymentDate: "2026-11-03", amount: 0.1,  paymentMode: "cash", reversed: false, schoolId: "S1" },
    { paymentDate: "2026-11-20", amount: 0.2,  paymentMode: "upi",  reversed: false, schoolId: "S1" },
    { paymentDate: "2026-11-21", amount: 5000, paymentMode: "upi",  reversed: true,  schoolId: "S1" },
    { paymentDate: "2026-12-02", amount: 30000, paymentMode: "upi", reversed: false, schoolId: "S1" },
    { paymentDate: "2026-12-05", amount: 999,  paymentMode: "cash", reversed: false, schoolId: "S2" },
  ].filter(p => p.schoolId === schoolId && p.paymentDate >= from && p.paymentDate <= to && (includeReversed || !p.reversed)),
});
const realPayroll = require("../services/payrollService");
stub("services/payrollService.js", {
  ...realPayroll,
  listRuns: async ({ schoolId }) => [
    { runId: "r1", schoolId: "S1", year: 2026, month: 12, status: "processed", totals: { gross: 12000.55 } },
    { runId: "r2", schoolId: "S1", year: 2026, month: 11, status: "draft",     totals: { gross: 99999 } },
    { runId: "r3", schoolId: "S1", year: 2026, month: 10, status: "reversed",  totals: { gross: 88888 } },
    { runId: "r4", schoolId: "S1", year: 2026, month: 10, status: "locked",    totals: { gross: 10000 } },
  ].filter(r => r.schoolId === schoolId),
});

const app = express();
app.use(express.json());
app.use(require("../routes/expenseRoutes"));
const profitSvc = require("../services/profitService");

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const res = await fetch(base + url, {
    method,
    headers: { "x-test-user": who, ...(body && !isBuf ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? (isBuf ? body : JSON.stringify(body)) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, body: type.includes("json") ? await res.json() : await res.text() };
}

const expense = (over = {}) => ({ date: "2026-12-05", category: "rent", amount: 1000, paidTo: "Landlord", paymentMode: "bank", ...over });

test("teachers and parents are refused; a viewer cannot add", async () => {
  assert.equal((await call("teacher", "GET", "/api/expenses")).status, 403);
  assert.equal((await call("parent", "GET", "/api/profit")).status, 403);
  const v = await call("viewer", "POST", "/api/expenses", expense());
  assert.equal(v.status, 403);
  assert.equal(v.body.code, "FORBIDDEN");
});

test("meta tells each person what they can do", async () => {
  const o = await call("owner", "GET", "/api/expenses/meta");
  assert.equal(o.status, 200);
  assert.equal(o.body.can.approve, true);
  assert.ok(o.body.categories.find(c => c.id === "rent"));
  assert.ok(!o.body.categories.find(c => /salar/i.test(c.label)), "salaries come from Payroll, never an expense");
  const c = await call("cadmin", "GET", "/api/expenses/meta");
  assert.equal(c.body.can.approve, false);
  assert.equal(c.body.can.create, true);
});

test("an approver's own expense is approved on save; a center admin's waits", async () => {
  const o = await call("owner", "POST", "/api/expenses", expense());
  assert.equal(o.status, 201);
  assert.equal(o.body.expense.status, "approved");
  assert.equal(o.body.expense.approvedBy, "o1");

  const c = await call("cadmin", "POST", "/api/expenses", expense({ category: "food", amount: "1,250.50" }));
  assert.equal(c.status, 201);
  assert.equal(c.body.expense.status, "pending");
  assert.equal(c.body.expense.amount, 1250.5);
});

test("bad input is refused with a plain reason", async () => {
  for (const bad of [
    expense({ amount: 0 }), expense({ amount: -5 }), expense({ amount: 10.123 }), expense({ amount: 20_000_000 }),
    expense({ date: "2026-02-30" }), expense({ date: "2999-01-01" }), expense({ category: "salary" }),
    expense({ paymentMode: "bitcoin" }),
  ]) {
    const r = await call("owner", "POST", "/api/expenses", bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }
});

test("approve and reject: only approvers, reject needs a reason, rejected can be resubmitted", async () => {
  const { body: { expense: e } } = await call("cadmin", "POST", "/api/expenses", expense({ amount: 700, category: "repairs" }));

  assert.equal((await call("cadmin", "POST", `/api/expenses/${e.id}/approve`)).status, 403);
  assert.equal((await call("owner", "POST", `/api/expenses/${e.id}/reject`, { reason: "  " })).status, 400);

  const rej = await call("owner", "POST", `/api/expenses/${e.id}/reject`, { reason: "No bill" });
  assert.equal(rej.body.expense.status, "rejected");
  assert.equal(rej.body.expense.rejectReason, "No bill");

  // The person who added it fixes it: back to pending, reason cleared.
  const fix = await call("cadmin", "PUT", `/api/expenses/${e.id}`, { amount: 650 });
  assert.equal(fix.status, 200);
  assert.equal(fix.body.expense.status, "pending");
  assert.equal(fix.body.expense.rejectReason, "");

  const ok = await call("owner2", "POST", `/api/expenses/${e.id}/approve`);
  assert.equal(ok.body.expense.status, "approved");
  assert.equal((await call("owner2", "POST", `/api/expenses/${e.id}/approve`)).status, 409);
  assert.equal((await call("owner2", "POST", `/api/expenses/${e.id}/reject`, { reason: "late" })).status, 409);

  const hist = await call("owner", "GET", `/api/expenses/${e.id}`);
  assert.deepEqual(hist.body.history.map(h => h.action).reverse(), ["create", "reject", "edit", "approve"]);
});

test("without approve: only your own, and only before it is approved", async () => {
  const { body: { expense: mine } } = await call("cadmin", "POST", "/api/expenses", expense({ amount: 300 }));
  const { body: { expense: ownersOne } } = await call("owner", "POST", "/api/expenses", expense({ amount: 400 }));

  assert.equal((await call("cadmin2", "PUT", `/api/expenses/${mine.id}`, { amount: 1 })).status, 403, "someone else's");
  assert.equal((await call("cadmin2", "DELETE", `/api/expenses/${mine.id}`)).status, 403);
  assert.equal((await call("cadmin", "PUT", `/api/expenses/${ownersOne.id}`, { amount: 1 })).status, 403, "approved, not mine");

  await call("owner", "POST", `/api/expenses/${mine.id}/approve`);
  const locked = await call("cadmin", "PUT", `/api/expenses/${mine.id}`, { amount: 1 });
  assert.equal(locked.status, 403, "approved now");
  assert.match(locked.body.error, /approved/);

  // An approver may still edit an approved one; it stays approved.
  const ed = await call("owner", "PUT", `/api/expenses/${mine.id}`, { amount: 310 });
  assert.equal(ed.body.expense.status, "approved");
  assert.equal(ed.body.expense.amount, 310);

  assert.equal((await call("owner", "DELETE", `/api/expenses/${mine.id}`)).status, 200);
  assert.equal((await call("owner", "GET", `/api/expenses/${mine.id}`)).status, 404);
});

test("another school's expense is not found, and never listed", async () => {
  const { body: { expense: e } } = await call("owner", "POST", "/api/expenses", expense({ amount: 123 }));
  for (const [m, u, b] of [
    ["GET", `/api/expenses/${e.id}`], ["PUT", `/api/expenses/${e.id}`, { amount: 1 }], ["DELETE", `/api/expenses/${e.id}`],
    ["POST", `/api/expenses/${e.id}/approve`], ["GET", `/api/expenses/${e.id}/receipt`],
  ]) {
    assert.equal((await call("other", m, u, b)).status, 404, `${m} ${u}`);
  }
  const list = await call("other", "GET", "/api/expenses?month=2026-12");
  assert.equal(list.body.expenses.length, 0);
});

test("receipts: real images or PDFs only, served back to the school", async () => {
  const { body: { expense: e } } = await call("cadmin", "POST", "/api/expenses", expense({ amount: 55 }));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

  const fakePng = await call("cadmin", "PUT", `/api/expenses/${e.id}/receipt`, Buffer.from("<html>not an image</html>"),
    { "content-type": "image/png", "x-file-name": "bill.png" });
  assert.equal(fakePng.status, 400);

  const up = await call("cadmin", "PUT", `/api/expenses/${e.id}/receipt`, png,
    { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent("bill <1>.png") });
  assert.equal(up.status, 200);
  assert.deepEqual(up.body.expense.receipt, { fileName: "bill 1.png", contentType: "image/png", size: png.length });

  const down = await fetch(`${base}/api/expenses/${e.id}/receipt`, { headers: { "x-test-user": "owner" } });
  assert.equal(down.status, 200);
  assert.equal(down.headers.get("content-type"), "image/png");
  assert.equal(Buffer.compare(Buffer.from(await down.arrayBuffer()), png), 0);

  assert.equal((await call("viewer", "PUT", `/api/expenses/${e.id}/receipt`, png, { "content-type": "image/png" })).status, 403);

  await call("owner", "DELETE", `/api/expenses/${e.id}`);
  assert.equal(files.size, 0, "deleting the expense removes its receipt");
});

test("month summary counts approved only; pending shown apart", async () => {
  await call("owner", "POST", "/api/expenses", expense({ date: "2026-09-10", amount: 0.1, category: "food" }));
  await call("owner", "POST", "/api/expenses", expense({ date: "2026-09-11", amount: 0.2, category: "food" }));
  await call("cadmin", "POST", "/api/expenses", expense({ date: "2026-09-12", amount: 500, category: "food" }));
  const s = await call("owner", "GET", "/api/expenses/summary?month=2026-09");
  assert.equal(s.body.summary.approvedTotal, 0.3, "summed in paise, not floats");
  assert.equal(s.body.summary.pendingTotal, 500);
  assert.equal(s.body.summary.pendingCount, 1);
  assert.deepEqual(s.body.summary.byCategory.map(c => [c.category, c.total]), [["food", 0.3]]);
});

test("profit: fee income minus approved expenses minus processed/locked payroll", async () => {
  // November: income 0.1 + 0.2 (the reversed ₹5000 is left out); draft payroll ignored.
  await call("owner", "POST", "/api/expenses", expense({ date: "2026-11-15", amount: 0.1, category: "events" }));
  await call("cadmin", "POST", "/api/expenses", expense({ date: "2026-11-16", amount: 1000, category: "events" })); // pending

  const nov = await call("owner", "GET", "/api/profit?month=2026-11");
  assert.equal(nov.status, 200);
  assert.equal(nov.body.profit.income, 0.3);
  assert.equal(nov.body.profit.paymentsCount, 2);
  assert.equal(nov.body.profit.expenses, 0.1);
  assert.equal(nov.body.profit.payroll, 0, "a draft run is not a cost yet");
  assert.equal(nov.body.profit.profit, 0.2);
  assert.equal(nov.body.profit.pendingExpenses.total, 1000);

  const t = await call("owner", "GET", "/api/profit/trend?end=2026-12&months=3");
  assert.deepEqual(t.body.trend.months.map(m => m.month), ["2026-10", "2026-11", "2026-12"]);
  const oct = t.body.trend.months[0];
  assert.equal(oct.payroll, 10000, "locked counts, reversed does not");
  const dec = t.body.trend.months[2];
  assert.equal(dec.income, 30000, "another school's payment is not income");
  assert.equal(dec.payroll, 12000.55);

  assert.equal((await call("owner", "GET", "/api/profit?month=2026-13")).status, 400);
  assert.equal((await call("owner", "GET", "/api/profit/trend?months=99")).status, 400);
});

test("computeMonths is exact and has no margin without income", () => {
  const [row] = profitSvc.computeMonths(["2026-05"], {
    payments: [], approvedExpenses: [{ status: "approved", date: "2026-05-02", amount: 100 }], runs: [],
  });
  assert.equal(row.profit, -100);
  assert.equal(row.margin, null);
  assert.deepEqual(profitSvc.monthsEnding("2026-02", 3), ["2025-12", "2026-01", "2026-02"]);
});

test("CSV export needs export and defuses formulas", async () => {
  await call("owner", "POST", "/api/expenses", expense({ date: "2026-08-03", paidTo: "=HYPERLINK(\"x\")" }));
  assert.equal((await call("viewer", "GET", "/api/expenses/export?month=2026-08")).status, 403);
  const csv = await call("owner", "GET", "/api/expenses/export?month=2026-08");
  assert.equal(csv.status, 200);
  assert.match(csv.type, /text\/csv/);
  assert.ok(!/,=HYPERLINK/.test(csv.body), "a cell starting with = must not run");
  const p = await call("owner", "GET", "/api/profit/export?end=2026-12&months=2");
  assert.match(p.body, /Fee income/);
});
