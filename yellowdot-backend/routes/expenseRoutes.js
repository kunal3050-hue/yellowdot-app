/**
 * expenseRoutes.js — Expense & Profit · staff API (desktop only)
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/expenses/meta                — categories, payment modes, what this person can do
 *   GET    /api/expenses                     — list (?month=YYYY-MM, category, status)
 *   GET    /api/expenses/summary             — the month's approved totals by category (?month)
 *   GET    /api/expenses/export              — the month's expenses as CSV (?month)  (export)
 *   POST   /api/expenses                     — add an expense                        (create)
 *   GET    /api/expenses/:id                 — one expense and its history
 *   PUT    /api/expenses/:id                 — edit                                  (edit)
 *   DELETE /api/expenses/:id                 — delete                                (delete)
 *   POST   /api/expenses/:id/approve         — approve                               (approve)
 *   POST   /api/expenses/:id/reject          — reject { reason }                     (approve)
 *   PUT    /api/expenses/:id/receipt         — upload a receipt (raw body, ≤5 MB)    (edit or create)
 *   GET    /api/expenses/:id/receipt         — download the receipt
 *   DELETE /api/expenses/:id/receipt         — remove the receipt                    (edit)
 *   GET    /api/profit?month=YYYY-MM         — the month's profit
 *   GET    /api/profit/trend?end=&months=    — month-by-month profit (default 12)
 *   GET    /api/profit/export?end=&months=   — the trend as CSV                      (export)
 *
 * Every route needs a staff account holding the "expense-profit" page
 * (expense_profit.view: admin, center_owner, center_admin). Each write also
 * checks its action on the role's expense_profit module. Without approve, a
 * person may only change their own expenses that are not yet approved (the
 * service enforces that). Every lookup is school-scoped.
 *
 * "Desktop only" is the frontend's call; the API is the same for any caller.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc    = require("../services/expenseService");
const profit = require("../services/profitService");
const { toCsv } = require("../services/reportCenterService");
const { periodOf } = require("../services/billingMoney");

const guard = [authenticate, blockUnknown, staffOnly, authorizeRoute("expense-profit")];
router.use("/api/expenses", ...guard);
router.use("/api/profit", ...guard);

const MODULE = "expense_profit";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;
const abilities = req => Object.fromEntries(
  ["create", "edit", "delete", "approve", "export"].map(a => [a, can(req, a)]),
);

const WORDS = {
  create: "add expenses", edit: "edit expenses", delete: "delete expenses",
  approve: "approve or reject expenses", export: "download expenses",
};
function need(req, action) {
  if (!can(req, action)) throw new svc.ExpenseError(`Your role cannot ${WORDS[action]}.`, 403, "FORBIDDEN");
}

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const opts = req => ({ actor: actorOf(req), canApprove: can(req, "approve") });
const str = v => (typeof v === "string" ? v : undefined);

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    if (e && (e.name === "ExpenseError" || e.name === "ProfitError")) {
      return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    }
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ success: false, error: "Could not complete the request. Please try again." });
  }
};

function sendCsv(res, name, rows, cols) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(toCsv(rows, cols));
}

// ── Expenses ─────────────────────────────────────────────────────────────────

router.get("/api/expenses/meta", handle("GET expenses/meta", req => ({
  success: true,
  categories: svc.CATEGORIES,
  paymentModes: svc.PAYMENT_MODES,
  statuses: svc.STATUSES,
  maxReceiptBytes: svc.MAX_RECEIPT_BYTES,
  can: abilities(req),
  me: actorOf(req).id,
})));

router.get("/api/expenses/summary", handle("GET expenses/summary", async req => ({
  success: true, summary: await svc.monthSummary(req.user.schoolId, str(req.query.month) || periodOf()),
})));

router.get("/api/expenses/export", handle("GET expenses/export", async (req, res) => {
  need(req, "export");
  const month = str(req.query.month) || periodOf();
  const rows = await svc.list(req.user.schoolId, { month });
  sendCsv(res, `expenses-${month}.csv`, rows, [
    ["date", "Date"], ["categoryLabel", "Category"], ["amount", "Amount (₹)"], ["paidTo", "Paid to"],
    ["paymentMode", "Paid by"], ["status", "Status"], ["note", "Note"], ["createdByName", "Added by"],
    ["approvedByName", "Approved by"], ["rejectReason", "Reject reason"],
  ]);
}));

router.get("/api/expenses", handle("GET expenses", async req => ({
  success: true,
  expenses: await svc.list(req.user.schoolId, {
    month: str(req.query.month), category: str(req.query.category), status: str(req.query.status),
  }),
})));

router.post("/api/expenses", handle("POST expenses", async (req, res) => {
  need(req, "create");
  const expense = await svc.create(req.user.schoolId, req.body || {}, { ...opts(req), centerId: req.user.centerId || "" });
  res.status(201);
  return { success: true, expense };
}));

router.get("/api/expenses/:id", handle("GET expense", async req => ({
  success: true,
  expense: await svc.get(req.user.schoolId, req.params.id),
  history: await svc.history(req.user.schoolId, req.params.id),
})));

router.put("/api/expenses/:id", handle("PUT expense", async req => {
  need(req, "edit");
  return { success: true, expense: await svc.update(req.user.schoolId, req.params.id, req.body || {}, opts(req)) };
}));

router.delete("/api/expenses/:id", handle("DELETE expense", async req => {
  need(req, "delete");
  return { success: true, ...(await svc.remove(req.user.schoolId, req.params.id, opts(req))) };
}));

router.post("/api/expenses/:id/approve", handle("POST expense approve", async req => {
  need(req, "approve");
  return { success: true, expense: await svc.approve(req.user.schoolId, req.params.id, opts(req)) };
}));

router.post("/api/expenses/:id/reject", handle("POST expense reject", async req => {
  need(req, "approve");
  return { success: true, expense: await svc.reject(req.user.schoolId, req.params.id, req.body?.reason, opts(req)) };
}));

// Receipt upload: the permission check runs before the body is read, so a
// caller who may not upload never has their file read in.
const rawFile = express.raw({ type: () => true, limit: svc.MAX_RECEIPT_BYTES });
const receiptBody = (req, res, next) => {
  if (!can(req, "edit") && !can(req, "create")) {
    return res.status(403).json({ success: false, error: "Your role cannot attach receipts.", code: "FORBIDDEN" });
  }
  rawFile(req, res, err => {
    if (!err) return next();
    const big = err.type === "entity.too.large";
    res.status(big ? 413 : 400).json({
      success: false,
      error: big ? "The receipt is too large. The limit is 5 MB." : "The file did not arrive in full. Please try again.",
    });
  });
};
const fileNameOf = req => { try { return decodeURIComponent(req.get("x-file-name") || ""); } catch { return ""; } };

router.put("/api/expenses/:id/receipt", receiptBody, handle("PUT expense receipt", async req => ({
  success: true,
  expense: await svc.attachReceipt(req.user.schoolId, req.params.id, req.body, fileNameOf(req), opts(req)),
})));

router.get("/api/expenses/:id/receipt", handle("GET expense receipt", async (req, res) => {
  const file = await svc.openReceipt(req.user.schoolId, req.params.id);
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("Content-Disposition", `inline; filename="${file.fileName.replace(/["\\]/g, "")}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.send(file.buffer);
}));

router.delete("/api/expenses/:id/receipt", handle("DELETE expense receipt", async req => {
  need(req, "edit");
  return { success: true, expense: await svc.removeReceipt(req.user.schoolId, req.params.id, opts(req)) };
}));

// ── Profit ───────────────────────────────────────────────────────────────────

const trendArgs = req => ({
  endMonth: str(req.query.end) || periodOf(),
  months: req.query.months === undefined ? 12 : Number(req.query.months),
});

router.get("/api/profit/trend", handle("GET profit/trend", async req => ({
  success: true, trend: await profit.trend(req.user.schoolId, trendArgs(req)),
})));

router.get("/api/profit/export", handle("GET profit/export", async (req, res) => {
  need(req, "export");
  const t = await profit.trend(req.user.schoolId, trendArgs(req));
  sendCsv(res, `profit-${t.from}_to_${t.to}.csv`, t.months, [
    ["month", "Month"], ["income", "Fee income (₹)"], ["expenses", "Expenses (₹)"], ["payroll", "Payroll (₹)"],
    ["profit", "Profit (₹)"], ["margin", "Margin %"],
  ]);
}));

router.get("/api/profit", handle("GET profit", async req => ({
  success: true, profit: await profit.month(req.user.schoolId, str(req.query.month) || periodOf()),
})));

module.exports = router;
