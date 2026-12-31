/**
 * trainingRoutes.js — Staff Training API
 * ─────────────────────────────────────────────────────────────────────
 * Everyone holding "staff-training" (their own training only):
 *   GET    /api/training/meta
 *   GET    /api/training/mine                       — required, courses, records, sessions
 *   POST   /api/training/mine/records               — send in a training done elsewhere
 *   DELETE /api/training/mine/records/:id           — take back one not confirmed yet
 *   PUT    /api/training/mine/records/:id/certificate   — raw file
 *   GET    /api/training/mine/records/:id/certificate
 *   GET    /api/training/courses/:id                — lessons and questions, no answers
 *   POST   /api/training/courses/:id/submit         — { answers: { questionId: index } }
 *   GET    /api/training/courses/:id/lessons/:lessonId/file
 *
 * Holders of "staff-training-manage"; writes check the role's
 * "staff_training_manage" actions:
 *   GET    /api/training/manage/options             — employees, roles, designations
 *   GET    /api/training/manage/compliance          — who is missing what
 *   GET    /api/training/manage/trainings           — ?archived=1
 *   POST   /api/training/manage/trainings           (create)
 *   PUT    /api/training/manage/trainings/:id       (edit)
 *   POST   /api/training/manage/trainings/:id/archive   — { archived } (delete)
 *   PUT    /api/training/manage/trainings/:id/course    (edit)
 *   PUT    /api/training/manage/trainings/:id/course/lessons/:lessonId/file (edit; raw file)
 *   GET    /api/training/manage/records
 *   POST   /api/training/manage/records             (create)
 *   PUT    /api/training/manage/records/:id         (edit)
 *   POST   /api/training/manage/records/:id/check   — { ok, reason } (edit)
 *   DELETE /api/training/manage/records/:id         (delete)
 *   PUT    /api/training/manage/records/:id/certificate (edit; raw file)
 *   GET    /api/training/manage/records/:id/certificate
 *   GET    /api/training/manage/sessions
 *   POST   /api/training/manage/sessions            (create)
 *   PUT    /api/training/manage/sessions/:id        (edit)
 *   POST   /api/training/manage/sessions/:id/cancel (edit)
 *   POST   /api/training/manage/sessions/:id/attendance — { attendedIds } (edit)
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc = require("../services/trainingService");
const designationSvc = require("../services/designationService");
const staffNotif = require("../services/staffNotificationService");

const BASE = "/api/training";
router.use(BASE, authenticate, blockUnknown, staffOnly, authorizeRoute("staff-training"));
router.use(`${BASE}/manage`, authorizeRoute("staff-training-manage"));

const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const isManager = req => bypass(req) || (req.user.permissions || []).some(p => p === "*" || p === "staff-training-manage");
const can = (req, action) => bypass(req) || (isManager(req) && req.user.roleMatrix?.staff_training_manage?.[action] === true);
const WORDS = { create: "add to training", edit: "change training", delete: "remove training records" };
function need(req, action) {
  if (!can(req, action)) throw new svc.TrainingError(`Your role cannot ${WORDS[action]}.`, 403, "FORBIDDEN");
}
const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const school = req => req.user.schoolId;

async function me(req) {
  const person = await svc.personOf(req.user);
  if (!person) throw new svc.TrainingError("Your login is not linked to an employee record yet. Ask the office to link it.", 409, "NOT_LINKED");
  return person;
}

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    if (e && e.name === "TrainingError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the training request." });
  }
};

/** A raw file body of at most `max` bytes, with a readable refusal. */
const fileBody = max => {
  const raw = express.raw({ type: () => true, limit: max });
  return (req, res, next) => raw(req, res, err => {
    if (!err) return next();
    const big = err.type === "entity.too.large";
    res.status(big ? 413 : 400).json({ error: big ? `The file is too large. The limit is ${max / 1048576} MB.` : "The file did not arrive in full. Please try again." });
  });
};
const certBody = fileBody(svc.MAX_CERT_BYTES);

function sendFile(res, file) {
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.send(file.buffer);
}

// ── My training ──────────────────────────────────────────────────────

router.get(`${BASE}/meta`, handle("GET training/meta", async req => ({
  expiringDays: svc.EXPIRING_DAYS, maxLessons: svc.MAX_LESSONS, maxQuestions: svc.MAX_QUESTIONS,
  can: { manage: isManager(req), create: can(req, "create"), edit: can(req, "edit"), delete: can(req, "delete") },
})));

router.get(`${BASE}/mine`, handle("GET training/mine", async req => svc.mine(school(req), await svc.personOf(req.user))));

router.post(`${BASE}/mine/records`, handle("POST training/mine", async req => {
  const record = await svc.sendIn(school(req), await me(req), req.body || {});
  staffNotif.trainingSentIn({ schoolId: school(req), record }, { actor: req.user });
  return { record };
}));

router.delete(`${BASE}/mine/records/:id`, handle("DELETE training/mine", async req =>
  svc.deleteRecord(school(req), req.params.id, { ownerStaffId: (await me(req)).staffId })));

router.put(`${BASE}/mine/records/:id/certificate`, certBody, handle("PUT training/mine/certificate", async req => ({
  record: await svc.saveCertificate(school(req), req.params.id, req.body, { ownerStaffId: (await me(req)).staffId }),
})));

router.get(`${BASE}/mine/records/:id/certificate`, handle("GET training/mine/certificate", async (req, res) => {
  sendFile(res, await svc.readCertificate(school(req), req.params.id, { ownerStaffId: (await me(req)).staffId }));
}));

router.get(`${BASE}/courses/:id`, handle("GET training/course", async req => ({ course: await svc.takeCourse(school(req), req.params.id) })));

router.post(`${BASE}/courses/:id/submit`, handle("POST training/course", async req =>
  ({ result: await svc.submitQuiz(school(req), req.params.id, req.body?.answers, await me(req)) })));

router.get(`${BASE}/courses/:id/lessons/:lessonId/file`, handle("GET training/lesson file", async (req, res) => {
  sendFile(res, await svc.readLessonFile(school(req), req.params.id, req.params.lessonId, { isManager: isManager(req) }));
}));

// ── Managing ─────────────────────────────────────────────────────────

router.get(`${BASE}/manage/options`, handle("GET training/options", async req => {
  const [staff, designations] = await Promise.all([svc.people(school(req)), designationSvc.getAll({ schoolId: school(req), active: true })]);
  return {
    staff: staff.map(({ staffId, name, designationId, designationName, role, userId }) => ({ staffId, name, designationId, designationName, role, hasLogin: !!userId })),
    roles: svc.ROLES,
    designations: designations.map(d => ({ id: d.designationId, name: d.name })),
  };
}));

router.get(`${BASE}/manage/compliance`, handle("GET training/compliance", async req => {
  const c = await svc.compliance(school(req));
  return { ...c, rows: c.rows.map(({ userId: _userId, ...r }) => r) };
}));

router.get(`${BASE}/manage/trainings`, handle("GET training/trainings", async req => ({
  trainings: await svc.listTrainings(school(req), { archived: req.query.archived === "1" }),
})));
router.post(`${BASE}/manage/trainings`, handle("POST training/trainings", async req => {
  need(req, "create");
  return { training: await svc.createTraining(school(req), req.body || {}, actorOf(req)) };
}));
router.put(`${BASE}/manage/trainings/:id`, handle("PUT training/trainings", async req => {
  need(req, "edit");
  return { training: await svc.updateTraining(school(req), req.params.id, req.body || {}, actorOf(req)) };
}));
router.post(`${BASE}/manage/trainings/:id/archive`, handle("POST training/archive", async req => {
  need(req, "delete");
  return { training: await svc.setArchived(school(req), req.params.id, req.body?.archived !== false, actorOf(req)) };
}));
router.put(`${BASE}/manage/trainings/:id/course`, handle("PUT training/course", async req => {
  need(req, "edit");
  return { training: await svc.saveCourse(school(req), req.params.id, req.body || {}, actorOf(req)) };
}));
router.put(`${BASE}/manage/trainings/:id/course/lessons/:lessonId/file`, fileBody(svc.MAX_LESSON_FILE_BYTES), handle("PUT training/lesson file", async req => {
  need(req, "edit");
  const name = typeof req.query.name === "string" ? req.query.name : "";
  return { training: await svc.saveLessonFile(school(req), req.params.id, req.params.lessonId, req.body, name, actorOf(req)) };
}));

router.get(`${BASE}/manage/records`, handle("GET training/records", async req => ({ records: await svc.allRecords(school(req)) })));
router.post(`${BASE}/manage/records`, handle("POST training/records", async req => {
  need(req, "create");
  return { record: await svc.createRecord(school(req), req.body || {}, actorOf(req)) };
}));
router.put(`${BASE}/manage/records/:id`, handle("PUT training/records", async req => {
  need(req, "edit");
  return { record: await svc.updateRecord(school(req), req.params.id, req.body || {}) };
}));
router.post(`${BASE}/manage/records/:id/check`, handle("POST training/check", async req => {
  need(req, "edit");
  const record = await svc.checkRecord(school(req), req.params.id, req.body || {}, actorOf(req));
  staffNotif.trainingChecked({ schoolId: school(req), record }, { actor: req.user });
  return { record };
}));
router.delete(`${BASE}/manage/records/:id`, handle("DELETE training/records", async req => {
  need(req, "delete");
  return svc.deleteRecord(school(req), req.params.id);
}));
router.put(`${BASE}/manage/records/:id/certificate`, certBody, handle("PUT training/certificate", async req => {
  need(req, "edit");
  return { record: await svc.saveCertificate(school(req), req.params.id, req.body) };
}));
router.get(`${BASE}/manage/records/:id/certificate`, handle("GET training/certificate", async (req, res) => {
  sendFile(res, await svc.readCertificate(school(req), req.params.id));
}));

router.get(`${BASE}/manage/sessions`, handle("GET training/sessions", async req => ({ sessions: await svc.listSessions(school(req)) })));

async function saveSession(req) {
  need(req, req.params.id ? "edit" : "create");
  const { session, tell } = await svc.saveSession(school(req), req.params.id, req.body || {}, actorOf(req));
  if (tell.length) staffNotif.trainingSession("invited", { schoolId: school(req), session, staffIds: tell }, { actor: req.user });
  return { session };
}
router.post(`${BASE}/manage/sessions`, handle("POST training/sessions", saveSession));
router.put(`${BASE}/manage/sessions/:id`, handle("PUT training/sessions", saveSession));
router.post(`${BASE}/manage/sessions/:id/cancel`, handle("POST training/cancel", async req => {
  need(req, "edit");
  const session = await svc.cancelSession(school(req), req.params.id, actorOf(req));
  staffNotif.trainingSession("cancelled", { schoolId: school(req), session, staffIds: session.staffIds }, { actor: req.user });
  return { session };
}));
router.post(`${BASE}/manage/sessions/:id/attendance`, handle("POST training/attendance", async req => {
  need(req, "edit");
  return { session: await svc.markAttendance(school(req), req.params.id, req.body?.attendedIds, actorOf(req)) };
}));

module.exports = router;
