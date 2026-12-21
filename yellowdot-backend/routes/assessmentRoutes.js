/**
 * assessmentRoutes.js — Assessments & Progress Reports · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/assessments/meta                         — terms, ratings, areas, ages, classes, settings
 *   PUT    /api/assessments/settings                     — terms, class age groups, hidden skills (admin tier)
 *   GET    /api/assessments/skills                       — the checklist, built-in and the school's
 *   POST   /api/assessments/skills                       — add a skill (admin tier)
 *   DELETE /api/assessments/skills/:id                   — remove a school skill (admin tier)
 *   GET    /api/assessments/classes/:classId?term=       — a class's children and their report status
 *   POST   /api/assessments/classes/:classId/publish     — publish every submitted report { term } (admin tier)
 *   GET    /api/assessments/review?term=                 — reports waiting for the principal (admin tier)
 *   GET    /api/assessments/children/:studentId?term=    — a child's report (blank if not started) + observations
 *   PUT    /api/assessments/children/:studentId?term=    — save ratings, remarks, highlights
 *   GET    /api/assessments/reports/:id/pdf              — the report as a PDF (any status: a preview)
 *   POST   /api/assessments/reports/:id/submit           — teacher sends for review
 *   POST   /api/assessments/reports/:id/return           — send back with a note { note } (admin tier)
 *   POST   /api/assessments/reports/:id/publish          — release to parents (admin tier)
 *   POST   /api/assessments/reports/:id/withdraw         — take back from parents (admin tier)
 *
 * Parents read published reports through /api/parent/progress-reports* in parentRoutes.js.
 *
 * Every route needs a staff account holding the "assessments" page. Teachers
 * rate, write and submit; reviewing, publishing and the checklist and term
 * setup are admin-tier. Every lookup school-scoped; another school's report 404s.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const svc   = require("../services/assessmentService");
const { renderProgressReport } = require("../services/progressReportPdf");
const billingSvc = require("../services/billingService");
const notif = require("../services/notificationService");
const { LEARNING_AREAS, AGE_GROUPS } = require("../services/lessonPlanService");
const { getAcademicYear } = require("../utils/academicYear");
const { schoolToday } = require("../utils/schoolDate");
const { isBypassRole } = require("../config/permissionsBackend");

const MANAGE_ROLES = ["admin", "center_admin", "center_owner"];
const manage = authorize(...MANAGE_ROLES);

router.use("/api/assessments", authenticate, blockUnknown, staffOnly, authorizeRoute("assessments"));

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const canManage = req => MANAGE_ROLES.includes(req.user.role) || isBypassRole(req.user.role);
const ctx = req => ({ schoolId: req.user.schoolId, centerId: req.user.centerId || "", actor: actorOf(req), canManage: canManage(req) });

const handle = (where, status, fn) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) {
    if (e && e.name === "AssessmentError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the assessment request." });
  }
};

/** Fire-and-forget: one notification per published report. */
function tellParents(reports, schoolId) {
  if (!reports.length) return;
  notif.notifyAsync(async () => {
    for (const r of reports) {
      const first = (r.studentName || "your child").split(" ")[0];
      await notif.fireForStudent(r.studentId, schoolId, {
        type: notif.TYPES.PROGRESS_REPORT_PUBLISHED,
        childId: r.studentId,
        title: `📊 ${first}'s ${r.termLabel} progress report`,
        message: `${first}'s progress report for ${r.termLabel} (${r.academicYear}) is ready to read and download.`,
        deepLink: `/parent-reports?report=${encodeURIComponent(r.id)}&child=${encodeURIComponent(r.studentId)}`,
      }).catch(() => {});
    }
  });
}

async function sendPdf(res, report, schoolId) {
  const school = await billingSvc.getLetterhead({ schoolId });
  const pdf = await renderProgressReport(report, school);
  const name = `${(report.studentName || "child").replace(/[^\w -]/g, "").trim()} - ${report.termLabel} ${report.academicYear}.pdf`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${name}"`);
  res.send(pdf);
}

router.get("/api/assessments/meta", handle("GET assessments/meta", 200, async req => {
  const settings = await svc.getSettings(req.user.schoolId);
  const year = getAcademicYear(schoolToday());
  const prevYear = `${Number(year.slice(0, 4)) - 1}-${year.slice(2, 4)}`;
  return {
    settings,
    terms: [...svc.termsOf(prevYear, settings.termCount), ...svc.termsOf(year, settings.termCount)],
    currentTermId: svc.currentTerm(settings.termCount)?.id || "",
    ratings: svc.RATINGS, areas: LEARNING_AREAS, ageGroups: AGE_GROUPS, termCounts: svc.TERM_COUNTS,
    classes: await svc.listClasses(req.user.schoolId),
    maxHighlights: svc.MAX_HIGHLIGHTS,
    canManage: canManage(req),
  };
}));

router.put("/api/assessments/settings", manage, handle("PUT assessments/settings", 200,
  async req => ({ settings: await svc.saveSettings(req.body || {}, ctx(req)) })));

router.get("/api/assessments/skills", handle("GET assessments/skills", 200,
  async req => ({ skills: await svc.listSkills(req.user.schoolId) })));

router.post("/api/assessments/skills", manage, handle("POST assessments/skills", 201,
  async req => ({ skill: await svc.addSkill(req.body || {}, ctx(req)) })));

router.delete("/api/assessments/skills/:id", manage, handle("DELETE assessments/skills", 200,
  async req => svc.removeSkill(req.params.id, ctx(req))));

router.get("/api/assessments/classes/:classId", handle("GET assessments/classes", 200,
  async req => svc.classOverview(req.params.classId, req.query.term, ctx(req))));

router.post("/api/assessments/classes/:classId/publish", manage, handle("POST assessments/classes publish", 200, async req => {
  const published = await svc.publishClass(req.params.classId, req.body?.term, ctx(req));
  tellParents(published, req.user.schoolId);
  return { published: published.length };
}));

router.get("/api/assessments/review", manage, handle("GET assessments/review", 200,
  async req => ({ reports: await svc.awaitingReview(req.query.term, ctx(req)) })));

router.get("/api/assessments/children/:studentId", handle("GET assessments/children", 200,
  async req => ({ ...(await svc.getForChild(req.params.studentId, req.query.term, ctx(req))), canManage: canManage(req) })));

router.put("/api/assessments/children/:studentId", handle("PUT assessments/children", 200,
  async req => ({ report: await svc.saveReport(req.params.studentId, req.query.term, req.body || {}, ctx(req)) })));

router.get("/api/assessments/reports/:id/pdf", async (req, res) => {
  try { await sendPdf(res, await svc.getReport(req.params.id, ctx(req)), req.user.schoolId); }
  catch (e) {
    if (e && e.name === "AssessmentError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error("[GET assessments pdf]", e?.message);
    res.status(500).json({ error: "Could not make the PDF." });
  }
});

router.post("/api/assessments/reports/:id/submit", handle("POST assessments submit", 200,
  async req => ({ report: await svc.submit(req.params.id, ctx(req)) })));

router.post("/api/assessments/reports/:id/return", manage, handle("POST assessments return", 200,
  async req => ({ report: await svc.sendBack(req.params.id, req.body?.note, ctx(req)) })));

router.post("/api/assessments/reports/:id/publish", manage, handle("POST assessments publish", 200, async req => {
  const report = await svc.publish(req.params.id, ctx(req));
  tellParents([report], req.user.schoolId);
  return { report };
}));

router.post("/api/assessments/reports/:id/withdraw", manage, handle("POST assessments withdraw", 200,
  async req => ({ report: await svc.withdraw(req.params.id, ctx(req)) })));

router.sendPdf = sendPdf;
module.exports = router;
