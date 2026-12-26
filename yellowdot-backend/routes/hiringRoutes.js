/**
 * hiringRoutes.js — Staff Hiring API
 * ─────────────────────────────────────────────────────────────────────
 * Public (no sign-in; the apply page at /jobs/:id):
 *   GET    /api/public/jobs/:id                    — the advert, while it takes applications
 *   POST   /api/public/jobs/:id/apply              — { name, phone, …, consent, cv: { data: base64 } }
 *
 * Staff holding the "staff-hiring" page; writes check the role's
 * "staff_hiring" actions:
 *   GET    /api/hiring/meta                        — lists for the screens, what I may do
 *   GET    /api/hiring/openings                    — with applicant counts
 *   POST   /api/hiring/openings                    (create)
 *   PUT    /api/hiring/openings/:id                (edit)
 *   DELETE /api/hiring/openings/:id                (delete; only with no applicants)
 *   GET    /api/hiring/applicants                  — ?openingId, stage=open|<id>, q
 *   POST   /api/hiring/applicants                  (create)
 *   GET    /api/hiring/applicants/:id              — with history and other applications
 *   PUT    /api/hiring/applicants/:id              (edit)
 *   DELETE /api/hiring/applicants/:id              (delete; erases details, history and CV)
 *   POST   /api/hiring/applicants/:id/stage        — { stage, reason, note } (edit; "rejected" needs approve)
 *   POST   /api/hiring/applicants/:id/hire         — { staffId } (approve)
 *   POST   /api/hiring/applicants/:id/activity     — { type: note|call, text } (edit)
 *   PUT    /api/hiring/applicants/:id/cv           — raw file (edit)
 *   GET    /api/hiring/applicants/:id/cv           — download
 *   POST   /api/hiring/applicants/:id/interviews   (edit)
 *   PUT    /api/hiring/applicants/:id/interviews/:interviewId   (edit)
 *   DELETE /api/hiring/applicants/:id/interviews/:interviewId   (edit)
 *   GET    /api/hiring/interviews                  — still to be held
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { evaluateTenant } = require("../middleware/tenantMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const { planBlockFor } = require("../platform/features/planAccess");
const svc = require("../services/hiringService");
const designationSvc = require("../services/designationService");
const staffNotif = require("../services/staffNotificationService");

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    if (e && e.name === "HiringError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the request. Please try again." });
  }
};

// ── Public apply page ────────────────────────────────────────────────

const APPLY_WINDOW_MS = 60 * 60 * 1000;
const APPLY_MAX = 8;
const applied = new Map();   // ip → { count, since }

function mayApply(ip) {
  const now = Date.now();
  const entry = applied.get(ip);
  if (!entry || now - entry.since > APPLY_WINDOW_MS) {
    if (applied.size > 5000) applied.clear();   // never grows without bound
    applied.set(ip, { count: 1, since: now });
    return true;
  }
  entry.count += 1;
  return entry.count <= APPLY_MAX;
}

/** No request user means no tenant gate has run: ask the same questions here. */
async function openJob(id) {
  const found = await svc.publicOpening(id);
  const { tenant, block } = await evaluateTenant({ schoolId: found.schoolId });
  if (block || planBlockFor(tenant, "/api/public/jobs")) {
    throw new svc.HiringError("This job is no longer taking applications.", 404, "NOT_OPEN");
  }
  return { ...found, schoolName: tenant?.schoolName || "" };
}

router.get("/api/public/jobs/:id", handle("GET public job", async req => {
  const { opening, schoolName } = await openJob(req.params.id);
  return { job: svc.advert(opening, schoolName) };
}));

router.post("/api/public/jobs/:id/apply", handle("POST public job apply", async req => {
  // A field people never see: only a bot fills it. Answer as if it worked.
  if (req.body?.website) return { ok: true };
  if (!mayApply(req.ip)) {
    throw new svc.HiringError("Too many applications from this connection. Please try again in an hour.", 429, "SLOW_DOWN");
  }
  const { schoolId, opening } = await openJob(req.params.id);
  const applicant = await svc.applyOnline(schoolId, opening, req.body || {});
  staffNotif.jobApplicationReceived({ schoolId, applicant });
  return { ok: true };
}));

// ── Staff ────────────────────────────────────────────────────────────

const BASE = "/api/hiring";
router.use(BASE, authenticate, blockUnknown, staffOnly, authorizeRoute("staff-hiring"));

const can = (req, action) => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true
  || req.user.roleMatrix?.staff_hiring?.[action] === true;
const WORDS = { create: "add to hiring", edit: "change hiring records", approve: "hire or turn down applicants", delete: "delete hiring records" };
function need(req, action) {
  if (!can(req, action)) throw new svc.HiringError(`Your role cannot ${WORDS[action]}.`, 403, "FORBIDDEN");
}
const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const school = req => req.user.schoolId;

router.get(`${BASE}/meta`, handle("GET hiring/meta", async req => ({
  stages: svc.STAGES, openStages: svc.OPEN_STAGES, sources: svc.SOURCES, rejectReasons: svc.REJECT_REASONS,
  employmentTypes: svc.EMPLOYMENT_TYPES, interviewModes: svc.INTERVIEW_MODES, interviewResults: svc.INTERVIEW_RESULTS,
  designations: (await designationSvc.getAll({ schoolId: school(req), active: true })).map(d => ({ id: d.designationId, name: d.name })),
  interviewers: await svc.interviewers(school(req)),
  can: { create: can(req, "create"), edit: can(req, "edit"), approve: can(req, "approve"), delete: can(req, "delete") },
})));

router.get(`${BASE}/openings`, handle("GET hiring/openings", async req => ({ openings: await svc.listOpenings(school(req)) })));
router.post(`${BASE}/openings`, handle("POST hiring/openings", async req => {
  need(req, "create");
  return { opening: await svc.createOpening(school(req), req.body || {}, actorOf(req)) };
}));
router.put(`${BASE}/openings/:id`, handle("PUT hiring/openings", async req => {
  need(req, "edit");
  return { opening: await svc.updateOpening(school(req), req.params.id, req.body || {}, actorOf(req)) };
}));
router.delete(`${BASE}/openings/:id`, handle("DELETE hiring/openings", async req => {
  need(req, "delete");
  return svc.deleteOpening(school(req), req.params.id);
}));

const str = v => (typeof v === "string" ? v : "");
router.get(`${BASE}/applicants`, handle("GET hiring/applicants", async req => ({
  applicants: await svc.listApplicants(school(req), { openingId: str(req.query.openingId), stage: str(req.query.stage), q: str(req.query.q) }),
})));
router.post(`${BASE}/applicants`, handle("POST hiring/applicants", async req => {
  need(req, "create");
  return { applicant: await svc.createApplicant(school(req), req.body || {}, actorOf(req)) };
}));
router.get(`${BASE}/applicants/:id`, handle("GET hiring/applicant", async req => svc.getApplicant(school(req), req.params.id)));
router.put(`${BASE}/applicants/:id`, handle("PUT hiring/applicant", async req => {
  need(req, "edit");
  return { applicant: await svc.updateApplicant(school(req), req.params.id, req.body || {}, actorOf(req)) };
}));
router.delete(`${BASE}/applicants/:id`, handle("DELETE hiring/applicant", async req => {
  need(req, "delete");
  return svc.deleteApplicant(school(req), req.params.id);
}));
router.post(`${BASE}/applicants/:id/stage`, handle("POST hiring/stage", async req => {
  need(req, req.body?.stage === "rejected" ? "approve" : "edit");
  return { applicant: await svc.moveStage(school(req), req.params.id, req.body || {}, actorOf(req)) };
}));
router.post(`${BASE}/applicants/:id/hire`, handle("POST hiring/hire", async req => {
  need(req, "approve");
  return { applicant: await svc.hire(school(req), req.params.id, req.body || {}, actorOf(req)) };
}));
router.post(`${BASE}/applicants/:id/activity`, handle("POST hiring/activity", async req => {
  need(req, "edit");
  return svc.addActivity(school(req), req.params.id, req.body || {}, actorOf(req));
}));

const rawFile = express.raw({ type: () => true, limit: svc.MAX_CV_BYTES });
const fileBody = (req, res, next) => rawFile(req, res, err => {
  if (!err) return next();
  const big = err.type === "entity.too.large";
  res.status(big ? 413 : 400).json({ error: big ? "The CV is too large. The limit is 3 MB." : "The file did not arrive in full. Please try again." });
});
router.put(`${BASE}/applicants/:id/cv`, fileBody, handle("PUT hiring/cv", async req => {
  need(req, "edit");
  return { applicant: await svc.saveCv(school(req), req.params.id, req.body) };
}));
router.get(`${BASE}/applicants/:id/cv`, handle("GET hiring/cv", async (req, res) => {
  const file = await svc.readCv(school(req), req.params.id);
  // From a stranger: always a download, never opened on our own origin.
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.send(file.buffer);
  return undefined;
}));

async function saveInterview(req) {
  need(req, "edit");
  const { applicant, interview, tell } = await svc.saveInterview(school(req), req.params.id, req.params.interviewId, req.body || {}, actorOf(req));
  if (tell) staffNotif.interviewAssigned({ schoolId: school(req), applicant, interview }, { actor: req.user });
  return { applicant };
}
router.post(`${BASE}/applicants/:id/interviews`, handle("POST hiring/interview", saveInterview));
router.put(`${BASE}/applicants/:id/interviews/:interviewId`, handle("PUT hiring/interview", saveInterview));
router.delete(`${BASE}/applicants/:id/interviews/:interviewId`, handle("DELETE hiring/interview", async req => {
  need(req, "edit");
  return { applicant: await svc.removeInterview(school(req), req.params.id, req.params.interviewId, actorOf(req)) };
}));
router.get(`${BASE}/interviews`, handle("GET hiring/interviews", async req => ({ interviews: await svc.upcomingInterviews(school(req)) })));

module.exports = router;
