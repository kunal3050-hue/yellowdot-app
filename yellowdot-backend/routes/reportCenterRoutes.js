/**
 * reportCenterRoutes.js — Report Center · staff API (desktop only)
 * ──────────────────────────────────────────────────────────────────
 *   GET /api/report-center/sections               — which sections this person can open, and export
 *   GET /api/report-center/attendance             — student attendance  (?from, to, class)
 *   GET /api/report-center/fees                   — fees and dues       (?period=YYYY-MM)
 *   GET /api/report-center/staff                  — staff attendance and leave (?month=YYYY-MM)
 *   GET /api/report-center/admissions             — enquiry funnel and enrolment (?from, to)
 *   GET /api/report-center/checklists             — staff checklist completion (?from, to)
 *   GET /api/report-center/vaccination            — overdue vaccines, reports to verify, growth flags
 *   GET /api/report-center/gate                   — gate register log: in, out, who, cleared how (?from, to, class, studentId)
 *   GET /api/report-center/gate/pdf               — the same log as a PDF (needs report_center.export)
 *   GET /api/report-center/visitors               — visitor register: every visit in the period (?from, to, type)
 *   GET /api/report-center/visitors/pdf           — the same register as a PDF (needs report_center.export)
 *   GET /api/report-center/tally                  — accounting vouchers for Tally (?from, to, kinds)
 *   GET /api/report-center/tally/xml              — the same vouchers as a Tally import file
 *   GET /api/report-center/tally/masters          — the ledgers those vouchers name, as a Tally masters file
 *   GET /api/report-center/tally/settings         — the school's ledger names
 *   PUT /api/report-center/tally/settings         — change them
 *   GET /api/report-center/:section/export        — one table as CSV (?table=… plus the section's filters)
 *                                                   needs report_center.export
 *
 * Tally is for owners and admins only: it needs the Expense & Profit page
 * (admin, center_owner, center_admin), Billing in the plan, and
 * report_center.export, because every view of it is a download in waiting.
 *
 * Every route needs a staff account holding the "report-center" page
 * (report_center.view: owner, admin and principal by default). A section
 * also needs the module it reports on: its page, and its place in the
 * school's plan. So Report Center never shows anyone a figure they could
 * not already open, and a school without Billing sees no Fees tab.
 *
 * "Desktop only" is the frontend's call (no phone surface lists it, and
 * the page asks for a computer); the API is the same for any caller.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const { planLocks } = require("../platform/features/planAccess");
const svc = require("../services/reportCenterService");
const tally = require("../services/tallyExportService");
const gateReport = require("../services/gateRegisterReportService");
const { gateRegisterPdf, loadLogo } = require("../services/gateRegisterPdf");
const pickupAuth = require("../services/pickupAuthorizationService");
const visitorReport = require("../services/visitorReportService");
const { visitorRegisterPdf } = require("../services/visitorRegisterPdf");
const billing = require("../services/billingService");

// The registers' CSVs sit beside the other sections' tables.
const TABLES = { ...svc.TABLES, gate: { rows: gateReport.TABLE }, visitors: { rows: visitorReport.TABLE } };

const BASE = "/api/report-center";
router.use(BASE, authenticate, blockUnknown, staffOnly, authorizeRoute("report-center"));

/**
 * Each section: the pages that open it (any one is enough) and the plan
 * feature behind it. `parts` (staff only) names the page each half needs.
 */
const SECTIONS = [
  { id: "attendance", label: "Student attendance",    routeKeys: ["attendance"] },
  // The Gate Register page's own key: whoever runs the gate can read its log.
  { id: "gate",       label: "Gate register",         routeKeys: ["attendance"] },
  // The Visitors page's own key: whoever keeps the front desk book can read it.
  { id: "visitors",   label: "Visitors",              routeKeys: ["visitors"] },
  { id: "fees",       label: "Fees & billing",        routeKeys: ["billing"],    feature: "BILLING" },
  { id: "staff",      label: "Staff",                 routeKeys: ["staff-attendance-manage", "staff-leave-approve"], feature: "STAFF_TIME",
    parts: { attendance: "staff-attendance-manage", leave: "staff-leave-approve" } },
  { id: "admissions", label: "Admissions & enrolment", routeKeys: ["admissions"], feature: "ADMISSIONS" },
  { id: "checklists", label: "Staff checklists",      routeKeys: ["staff-checklists-manage"], feature: "STAFF_CHECKLISTS" },
  { id: "vaccination", label: "Vaccination & growth", routeKeys: ["vaccination-growth"], feature: "VACCINATION" },
  { id: "tally",      label: "Tally export",          routeKeys: ["expense-profit"], feature: "BILLING", needsExport: true },
];
const BY_ID = Object.fromEntries(SECTIONS.map(s => [s.id, s]));

const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const holds = (req, key) => {
  if (bypass(req)) return true;
  const perms = req.user.permissions || [];
  return perms.includes("*") || perms.includes(key);
};
const lockedFeatures = req => (bypass(req) ? new Set() : new Set(planLocks(req.tenant).map(l => l.feature)));

const canExport = req => bypass(req) || req.user.roleMatrix?.report_center?.export === true;

/** { available, reason } for one section and this caller. */
function access(req, section, locked = lockedFeatures(req)) {
  if (section.feature && locked.has(section.feature)) return { available: false, reason: "plan" };
  if (!section.routeKeys.some(k => holds(req, k))) return { available: false, reason: "role" };
  if (section.needsExport && !canExport(req)) return { available: false, reason: "role" };
  return { available: true, reason: "" };
}

const ctx = req => ({
  schoolId: req.user.schoolId,
  centerId: typeof req.query.centerId === "string" ? req.query.centerId : (req.user.centerId || ""),
});
const str = v => (typeof v === "string" ? v : undefined);

/** Run one section's report with this request's filters. */
function runSection(req, id) {
  const { schoolId, centerId } = ctx(req);
  const q = req.query;
  switch (id) {
    case "attendance": return svc.studentAttendance(schoolId, { from: str(q.from), to: str(q.to), class: str(q.class), centerId });
    case "gate":       return gateReport.gateRegister(schoolId, { from: str(q.from), to: str(q.to), class: str(q.class), studentId: str(q.studentId), centerId });
    case "visitors":   return visitorReport.visitorRegister(schoolId, { from: str(q.from), to: str(q.to), type: str(q.type), centerId });
    case "fees":       return svc.fees(schoolId, { period: str(q.period) });
    case "staff": {
      const parts = Object.fromEntries(Object.entries(BY_ID.staff.parts).map(([part, key]) => [part, holds(req, key)]));
      return svc.staff(schoolId, { month: str(q.month), centerId, parts });
    }
    case "admissions": return svc.admissions(schoolId, { from: str(q.from), to: str(q.to) });
    case "checklists": return svc.checklists(schoolId, { from: str(q.from), to: str(q.to) });
    case "vaccination": return svc.vaccination(schoolId);
    case "tally":      return tally.report(schoolId, { from: str(q.from), to: str(q.to), kinds: str(q.kinds) });
    default:           return null;
  }
}

function sendError(res, err) {
  if (err instanceof svc.ReportError || err instanceof tally.TallyError) {
    return res.status(err.status).json({ success: false, error: err.message, code: err.code });
  }
  console.error("[report-center]", err);
  return res.status(500).json({ success: false, error: "Could not build the report." });
}

/** The section named in the path, or a 404/403 already sent. */
function sectionFor(req, res) {
  const section = BY_ID[req.params.section];
  if (!section) {
    res.status(404).json({ success: false, error: "No such report.", code: "NOT_FOUND" });
    return null;
  }
  const a = access(req, section);
  if (!a.available) {
    res.status(403).json({
      success: false,
      code: a.reason === "plan" ? "PLAN_LOCKED" : "FORBIDDEN",
      error: a.reason === "plan"
        ? `${section.label} is not included in your school's plan.`
        : `Your role cannot open ${section.label.toLowerCase()} reports.`,
    });
    return null;
  }
  return section;
}

router.get(`${BASE}/sections`, (req, res) => {
  const locked = lockedFeatures(req);
  res.json({
    success: true,
    sections: SECTIONS.map(s => ({ id: s.id, label: s.label, ...access(req, s, locked) })),
    can: { export: canExport(req) },
    maxDays: svc.MAX_DAYS,
  });
});

// ── Tally ───────────────────────────────────────────────────────────────────
// Declared before the generic /:section routes. Each one runs the section
// guard, so a role without Tally never reaches the files or the settings.

const tallyGuard = (req, res, next) => {
  req.params.section = "tally";
  if (sectionFor(req, res)) next();
};

function sendFile(res, body, name, type) {
  res.setHeader("Content-Type", `${type}; charset=utf-8`);
  res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(body);
}

router.get(`${BASE}/tally/settings`, tallyGuard, async (req, res) => {
  try {
    res.json({ success: true, settings: tally.describeSettings(await tally.getSettings(ctx(req).schoolId)) });
  } catch (err) { sendError(res, err); }
});

router.put(`${BASE}/tally/settings`, tallyGuard, express.json({ limit: "32kb" }), async (req, res) => {
  try {
    const actor = { id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" };
    const saved = await tally.saveSettings(ctx(req).schoolId, req.body || {}, actor);
    res.json({ success: true, settings: tally.describeSettings(saved) });
  } catch (err) { sendError(res, err); }
});

/** The Tally import files: vouchers, or the ledger masters they name. */
const tallyFile = which => async (req, res) => {
  try {
    const report = await runSection(req, "tally");
    const stamp = `${report.from}_to_${report.to}`;
    const opts = { companyName: report.companyName };
    if (which === "masters") {
      return sendFile(res, tally.toMastersXml(report.ledgers, opts), `tally-ledgers-${stamp}.xml`, "application/xml");
    }
    return sendFile(res, tally.toTallyXml(report.vouchers, opts), `tally-vouchers-${stamp}.xml`, "application/xml");
  } catch (err) { sendError(res, err); }
};
router.get(`${BASE}/tally/xml`, tallyGuard, tallyFile("xml"));
router.get(`${BASE}/tally/masters`, tallyGuard, tallyFile("masters"));

// ── Gate register PDF ───────────────────────────────────────────────────────
// A download like the CSV, so it needs report_center.export too.

router.get(`${BASE}/gate/pdf`, async (req, res) => {
  if (!canExport(req)) {
    return res.status(403).json({ success: false, error: "Your role cannot download reports.", code: "FORBIDDEN" });
  }
  req.params.section = "gate";
  if (!sectionFor(req, res)) return;
  try {
    const report = await runSection(req, "gate");
    const { schoolId } = ctx(req);
    const studentId = str(req.query.studentId);
    const school = await billing.getLetterhead({ schoolId });
    // One child: their active pickup list goes under the table. A failed
    // lookup only drops that line, never the download.
    const [logo, pickups] = await Promise.all([
      loadLogo(school?.logo),
      studentId ? pickupAuth.getAll(studentId, { schoolId }).catch(() => []) : [],
    ]);
    const pickupList = pickups
      .filter(p => (p.status || "Active") === "Active" && p.pickupName)
      .map(p => (p.relation ? `${p.pickupName} (${p.relation})` : p.pickupName));
    const childLabel = studentId ? (report.rows[0]?.studentName || "") : "";
    const pdf = await gateRegisterPdf(report, school, {
      generatedBy: req.user.name || "", generatedAt: new Date().toISOString(),
      classLabel: str(req.query.class) || "", childLabel, pickupList, logo,
    });
    const stamp = report.from === report.to ? report.from : `${report.from}_to_${report.to}`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="gate-register-${stamp}.pdf"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(pdf);
  } catch (err) { sendError(res, err); }
});

// ── Visitor register PDF ────────────────────────────────────────────────────

router.get(`${BASE}/visitors/pdf`, async (req, res) => {
  if (!canExport(req)) {
    return res.status(403).json({ success: false, error: "Your role cannot download reports.", code: "FORBIDDEN" });
  }
  req.params.section = "visitors";
  if (!sectionFor(req, res)) return;
  try {
    const report = await runSection(req, "visitors");
    const school = await billing.getLetterhead({ schoolId: ctx(req).schoolId });
    const logo = await loadLogo(school?.logo);
    const type = str(req.query.type);
    const pdf = await visitorRegisterPdf(report, school, {
      generatedBy: req.user.name || "", generatedAt: new Date().toISOString(),
      typeLabel: type ? visitorReport.TYPE_LABELS[type] || "" : "", logo,
    });
    const stamp = report.from === report.to ? report.from : `${report.from}_to_${report.to}`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="visitor-register-${stamp}.pdf"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(pdf);
  } catch (err) { sendError(res, err); }
});

router.get(`${BASE}/:section/export`, async (req, res) => {
  if (!canExport(req)) {
    return res.status(403).json({ success: false, error: "Your role cannot download reports.", code: "FORBIDDEN" });
  }
  const section = sectionFor(req, res);
  if (!section) return;
  const table = TABLES[section.id]?.[req.query.table];
  if (!table) return res.status(400).json({ success: false, error: "No such table in this report.", code: "BAD_TABLE" });
  try {
    const report = await runSection(req, section.id);
    const rows = table.pick(report);
    if (!rows) return res.status(403).json({ success: false, error: "Your role cannot open this table.", code: "FORBIDDEN" });
    const stamp = report.from && report.to ? `${report.from}_to_${report.to}` : (report.period || report.month || "");
    const name = `${section.id}-${req.query.table}${stamp ? `-${stamp}` : ""}.csv`.replace(/[^\w.-]/g, "_");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(svc.toCsv(rows, table.cols));
  } catch (err) { sendError(res, err); }
});

router.get(`${BASE}/:section`, async (req, res) => {
  const section = sectionFor(req, res);
  if (!section) return;
  try {
    res.json({ success: true, report: await runSection(req, section.id) });
  } catch (err) { sendError(res, err); }
});

module.exports = router;
module.exports.SECTIONS = SECTIONS;
