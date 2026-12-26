/**
 * feeAdjustmentRoutes.js — Discounts, Late Fees, Refunds & GST · staff API (desktop only)
 * ────────────────────────────────────────────────────────────────────────────────────────
 *   GET  /api/fee-adjustments/meta                       fee types, GST rates, payout modes, abilities
 *   GET  /api/fee-adjustments/settings                   the school's rules
 *   PUT  /api/fee-adjustments/settings                   save { siblingDiscount?, lateFee?, gst? }   (edit)
 *   GET  /api/fee-adjustments/sibling-rules              sibling % by position (shared with Family Profile)
 *   PUT  /api/fee-adjustments/sibling-rules              { rules }                                    (edit)
 *   GET  /api/fee-adjustments/students                   active children, for pickers
 *   GET  /api/fee-adjustments/concessions                ?studentId
 *   POST /api/fee-adjustments/concessions                add a concession                             (edit)
 *   PUT  /api/fee-adjustments/concessions/:id            edit / end / reactivate                      (edit)
 *   POST /api/fee-adjustments/invoices/:id/discount      one-off discount { kind, value, feeType, reason } (edit)
 *   POST /api/fee-adjustments/invoices/:id/waive-late-fee { reason }                                  (edit)
 *   GET  /api/fee-adjustments/late-fees                  bills carrying a late fee + who is due one now
 *   POST /api/fee-adjustments/late-fees/run              charge what is due now                       (edit)
 *   GET  /api/fee-adjustments/payments                   ?q — recent payments to refund from
 *   GET  /api/fee-adjustments/payments/:id/refundable    how much of one payment can still go back
 *   GET  /api/fee-adjustments/refunds                    ?status&month
 *   POST /api/fee-adjustments/refunds                    raise { paymentId, amount, reason }          (create)
 *   POST /api/fee-adjustments/refunds/:id/approve                                                     (approve)
 *   POST /api/fee-adjustments/refunds/:id/reject         { reason }                                   (approve)
 *   POST /api/fee-adjustments/refunds/:id/pay            { payoutMode, payoutReference, paidOutDate } (approve)
 *   GET  /api/fee-adjustments/gst?month=YYYY-MM          the month's GST
 *   GET  /api/fee-adjustments/gst/export?month           as CSV                                       (export)
 *
 * Every route needs a staff account holding the "fee-adjustments" page
 * (fee_adjustments.view: admin, center_owner, center_admin). Each write also
 * checks its action on the role's fee_adjustments module. Every lookup is
 * school-scoped; another school's id is a 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const { db } = require("../firebaseAdmin");
const billing  = require("../services/billingService");
const rules    = require("../services/feeRulesStore");
const refunds  = require("../services/feeRefundService");
const gst      = require("../services/gstReportService");
const audit    = require("../services/billingAuditService");
const { GST_RATES } = require("../services/feePricing");
const { toCsv } = require("../services/reportCenterService");
const { periodOf, today } = require("../services/billingMoney");

const BASE = "/api/fee-adjustments";
router.use(BASE, authenticate, blockUnknown, staffOnly, authorizeRoute("fee-adjustments"));

const MODULE = "fee_adjustments";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;
const abilities = req => Object.fromEntries(["create", "edit", "approve", "export"].map(a => [a, can(req, a)]));

const WORDS = {
  create: "raise refunds", edit: "change discounts, late fees or GST",
  approve: "approve, reject or pay out refunds", export: "download the GST report",
};
class Forbidden extends Error {
  constructor(m) { super(m); this.name = "Forbidden"; this.status = 403; this.code = "FORBIDDEN"; }
}
function need(req, action) {
  if (!can(req, action)) throw new Forbidden(`Your role cannot ${WORDS[action]}.`);
}

const schoolOf = req => req.user.schoolId;
const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const ctxOf = req => ({ schoolId: schoolOf(req), centerId: req.user.centerId || "", actorUserId: actorOf(req).id });
const str = v => (typeof v === "string" ? v : undefined);

const KNOWN = new Set(["BillingError", "FeeRulesError", "RefundError", "GstReportError", "Forbidden"]);
const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    if (e && KNOWN.has(e.name)) {
      return res.status(e.status || 400).json({ success: false, error: e.message, code: e.code });
    }
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ success: false, error: "Could not complete the request. Please try again." });
  }
};

const logAudit = (req, entry) => audit.log({ schoolId: schoolOf(req), actorUserId: actorOf(req).id, ...entry })
  .catch(err => console.warn(`[fee-adjustments] audit failed: ${err.message}`));

// ── Meta & settings ──────────────────────────────────────────────────────────

router.get(`${BASE}/meta`, handle("feeAdj.meta", async (req) => ({
  success: true,
  feeTypes: rules.FEE_TYPES,
  gstFeeTypes: rules.GST_FEE_TYPES,
  gstRates: GST_RATES,
  payoutModes: refunds.PAYOUT_MODES,
  refundStatuses: refunds.STATUSES,
  abilities: abilities(req),
})));

router.get(`${BASE}/settings`, handle("feeAdj.settings", async (req) => ({
  success: true, data: await rules.getSettings({ schoolId: schoolOf(req) }),
})));

router.put(`${BASE}/settings`, handle("feeAdj.settings.put", async (req) => {
  need(req, "edit");
  const body = req.body || {};
  const { before, after } = await rules.updateSettings(
    { siblingDiscount: body.siblingDiscount, lateFee: body.lateFee, gst: body.gst },
    { schoolId: schoolOf(req), actorUserId: actorOf(req).id },
  );
  logAudit(req, {
    action: audit.ACTIONS.FEE_RULES_UPDATE, entityType: "feeRules", entityId: schoolOf(req),
    before: { siblingDiscount: before.siblingDiscount, lateFee: before.lateFee, gst: before.gst },
    after:  { siblingDiscount: after.siblingDiscount,  lateFee: after.lateFee,  gst: after.gst },
  });
  return { success: true, data: after };
}));

router.get(`${BASE}/sibling-rules`, handle("feeAdj.sibling", async (req) => ({
  success: true, data: await rules.getSiblingRules(schoolOf(req)),
})));

router.put(`${BASE}/sibling-rules`, handle("feeAdj.sibling.put", async (req) => {
  need(req, "edit");
  const before = await rules.getSiblingRules(schoolOf(req));
  const data = await rules.updateSiblingRules(req.body?.rules, { schoolId: schoolOf(req), actorUserId: actorOf(req).id });
  logAudit(req, {
    action: audit.ACTIONS.FEE_RULES_UPDATE, entityType: "siblingDiscounts", entityId: schoolOf(req),
    before: { rules: before }, after: { rules: data },
  });
  return { success: true, data };
}));

// ── Children & concessions ───────────────────────────────────────────────────

router.get(`${BASE}/students`, handle("feeAdj.students", async (req) => {
  const snap = await db.collection("students").where("schoolId", "==", schoolOf(req)).get();
  const data = snap.docs.map(d => ({ ...d.data(), _id: d.id }))
    .filter(d => String(d.status || "Active").toLowerCase() === "active")
    .map(d => ({ studentId: d.studentId || d._id, studentName: d.studentName || d.Student_Name || "", class: d.class || d.Class || "" }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
  return { success: true, data };
}));

router.get(`${BASE}/concessions`, handle("feeAdj.conc", async (req) => ({
  success: true,
  data: await rules.listConcessions({ schoolId: schoolOf(req), studentId: str(req.query.studentId) }),
})));

router.post(`${BASE}/concessions`, handle("feeAdj.conc.post", async (req) => {
  need(req, "edit");
  const c = await rules.createConcession(req.body || {}, { schoolId: schoolOf(req), actorUserId: actorOf(req).id });
  logAudit(req, {
    action: audit.ACTIONS.CONCESSION_CREATE, entityType: "feeConcession", entityId: c.concessionId,
    after: { studentId: c.studentId, label: c.label, kind: c.kind, value: c.value, feeTypes: c.feeTypes, validFrom: c.validFrom, validTo: c.validTo },
  });
  return { success: true, data: c };
}));

router.put(`${BASE}/concessions/:id`, handle("feeAdj.conc.put", async (req) => {
  need(req, "edit");
  const { before, after } = await rules.updateConcession(req.params.id, req.body || {}, { schoolId: schoolOf(req), actorUserId: actorOf(req).id });
  const pick = c => ({ label: c.label, kind: c.kind, value: c.value, feeTypes: c.feeTypes, validFrom: c.validFrom, validTo: c.validTo, active: c.active });
  logAudit(req, {
    action: audit.ACTIONS.CONCESSION_UPDATE, entityType: "feeConcession", entityId: before.concessionId,
    before: pick(before), after: pick(after),
  });
  return { success: true, data: after };
}));

// ── Invoice changes ──────────────────────────────────────────────────────────

router.post(`${BASE}/invoices/:id/discount`, handle("feeAdj.discount", async (req) => {
  need(req, "edit");
  const b = req.body || {};
  const data = await billing.addInvoiceDiscount(req.params.id,
    { kind: b.kind, value: b.value, feeType: str(b.feeType) || "", reason: b.reason }, ctxOf(req));
  return { success: true, data };
}));

router.post(`${BASE}/invoices/:id/waive-late-fee`, handle("feeAdj.waive", async (req) => {
  need(req, "edit");
  const data = await billing.waiveLateFee(req.params.id, req.body?.reason, ctxOf(req));
  return { success: true, data };
}));

// ── Late fees ────────────────────────────────────────────────────────────────

router.get(`${BASE}/late-fees`, handle("feeAdj.late", async (req) => {
  const schoolId = schoolOf(req);
  const [settings, invoices, due] = await Promise.all([
    rules.getSettings({ schoolId }),
    billing.listInvoices({ schoolId }),
    billing.applyLateFees({ schoolId, dryRun: true }),
  ]);
  const withFee = invoices
    .filter(i => !i.voided && (i.lateFee > 0 || i.lateFeeWaived))
    .map(i => ({
      invoiceId: i.invoiceId, invoiceNumber: i.invoiceNumber, studentName: i.studentName, class: i.class,
      period: i.period, dueDate: i.dueDate, lateFee: i.lateFee, balance: i.balance, status: i.status,
      lateFeeWaived: i.lateFeeWaived, lateFeeWaiveReason: i.lateFeeWaiveReason,
    }))
    .sort((a, b) => (b.dueDate || "").localeCompare(a.dueDate || ""));
  return { success: true, data: { settings: settings.lateFee, invoices: withFee, dueNow: due.charged || [] } };
}));

router.post(`${BASE}/late-fees/run`, handle("feeAdj.late.run", async (req) => {
  need(req, "edit");
  const out = await billing.applyLateFees({ schoolId: schoolOf(req), asOf: today() });
  return { success: true, data: out };
}));

// ── Refunds ──────────────────────────────────────────────────────────────────

router.get(`${BASE}/payments`, handle("feeAdj.payments", async (req) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const list = await billing.listPayments({ schoolId: schoolOf(req), includeReversed: false });
  const data = list
    .filter(p => !q || p.studentName.toLowerCase().includes(q) || p.receiptNumber.toLowerCase().includes(q) || p.invoiceNumber.toLowerCase().includes(q))
    .sort((a, b) => (b.paymentDate || "").localeCompare(a.paymentDate || ""))
    .slice(0, 50)
    .map(p => ({
      paymentId: p.paymentId, receiptNumber: p.receiptNumber, invoiceNumber: p.invoiceNumber,
      studentName: p.studentName, amount: p.amount, paymentMode: p.paymentMode, paymentDate: p.paymentDate,
    }));
  return { success: true, data };
}));

router.get(`${BASE}/payments/:id/refundable`, handle("feeAdj.refundable", async (req) => ({
  success: true, data: await refunds.refundable(req.params.id, { schoolId: schoolOf(req) }),
})));

router.get(`${BASE}/refunds`, handle("feeAdj.refunds", async (req) => {
  const month = str(req.query.month) || periodOf();
  const all = await refunds.list({ schoolId: schoolOf(req) });
  const status = str(req.query.status);
  const data = all.filter(r => !status || r.status === status);
  return { success: true, data, summary: refunds.summarise(all, month) };
}));

router.post(`${BASE}/refunds`, handle("feeAdj.refund.post", async (req) => {
  need(req, "create");
  const data = await refunds.request(req.body || {}, { schoolId: schoolOf(req), actor: actorOf(req), canApprove: can(req, "approve") });
  return { success: true, data };
}));

router.post(`${BASE}/refunds/:id/approve`, handle("feeAdj.refund.approve", async (req) => {
  need(req, "approve");
  return { success: true, data: await refunds.approve(req.params.id, { schoolId: schoolOf(req), actor: actorOf(req) }) };
}));

router.post(`${BASE}/refunds/:id/reject`, handle("feeAdj.refund.reject", async (req) => {
  need(req, "approve");
  return { success: true, data: await refunds.reject(req.params.id, req.body?.reason, { schoolId: schoolOf(req), actor: actorOf(req) }) };
}));

router.post(`${BASE}/refunds/:id/pay`, handle("feeAdj.refund.pay", async (req) => {
  need(req, "approve");
  return { success: true, data: await refunds.markPaid(req.params.id, req.body || {}, { schoolId: schoolOf(req), actor: actorOf(req) }) };
}));

// ── GST ──────────────────────────────────────────────────────────────────────

router.get(`${BASE}/gst`, handle("feeAdj.gst", async (req) => ({
  success: true, data: await gst.month(schoolOf(req), str(req.query.month) || periodOf()),
})));

router.get(`${BASE}/gst/export`, handle("feeAdj.gst.export", async (req, res) => {
  need(req, "export");
  const month = str(req.query.month) || periodOf();
  const report = await gst.month(schoolOf(req), month);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="gst-${month.replace(/[^\w-]/g, "_")}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(toCsv(report.rows, [
    ["invoiceNumber", "Invoice"],
    ["invoiceDate", "Date"],
    ["studentName", "Child"],
    ["class", "Class"],
    ["rates", "GST %"],
    ["taxable", "Taxable value"],
    ["cgst", "CGST"],
    ["sgst", "SGST"],
    ["taxTotal", "Total GST"],
    ["totalAmount", "Invoice total"],
    ["creditNotes", "Credit notes"],
  ]));
}));

module.exports = router;
