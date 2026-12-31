/**
 * vaccinationRoutes.js — Vaccination & growth · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/vaccination/meta                     — abilities, classes, schedule, today
 *   GET    /api/vaccination/overview?classId=        — each child: dose counts, overdue, last growth + flag
 *   GET    /api/vaccination/pending                  — parent reports waiting to be verified
 *   GET    /api/vaccination/children/:studentId      — one child's doses and growth chart
 *   POST   /api/vaccination/children/:studentId/doses — staff record a dose { code, givenOn, note }
 *   POST   /api/vaccination/children/:studentId/card — a whole card at once { doses: [{ code, givenOn }] }
 *   POST   /api/vaccination/children/:studentId/verify-all — confirm every report for one child
 *   POST   /api/vaccination/ask-parents             — push parents of children with no card { studentIds? }
 *   POST   /api/vaccination/records/:id/verify       — confirm a parent's report
 *   POST   /api/vaccination/records/:id/reject       — send it back { reason }
 *   DELETE /api/vaccination/records/:id              — remove a record
 *   GET    /api/vaccination/records/:id/photo        — the card photo
 *   GET    /api/vaccination/growth/sheet?classId=&date= — a class's measurements for one date
 *   POST   /api/vaccination/growth                   — save measurements { date, entries: [{ studentId, heightCm, weightKg }] }
 *   DELETE /api/vaccination/growth/:id               — remove a measurement
 *   GET    /api/vaccination/schedule                 — IAP doses with on/off, and the school's own
 *   PUT    /api/vaccination/schedule                 — { off: [code], custom: [{ code?, name, atMonths, note }] }
 *
 * Parents use /api/parent/health* in parentRoutes.js.
 *
 * Every route needs a staff account holding the "vaccination-growth" page.
 * Recording a dose or a measurement needs vaccination_growth.mark; verifying or
 * sending back a parent's report .approve (a staff-recorded dose is verified at
 * once only for those who hold it); the schedule .edit; removing .delete.
 * Every lookup is school-scoped; another school's child or record answers 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const { schoolToday } = require("../utils/schoolDate");
const svc = require("../services/vaccinationService");
const sched = require("../services/vaccineSchedule");
const lessonSvc = require("../services/lessonPlanService");
const notif = require("../services/notificationService");
const { text } = require("../services/notificationText");
const reminders = require("../services/vaccineReminders");

router.use("/api/vaccination", authenticate, blockUnknown, staffOnly, authorizeRoute("vaccination-growth"));

const MODULE = "vaccination_growth";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;

function need(req, action, what) {
  if (!can(req, action)) throw new svc.VaccinationError(`Your role cannot ${what}.`, 403, "FORBIDDEN");
}

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });

const handle = (where, fn, status = 200) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) {
    if (e && e.name === "VaccinationError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the vaccination request." });
  }
};

async function childOr404(req) {
  const student = await svc.getStudent(req.params.studentId, req.user.schoolId);
  if (!student) throw new svc.VaccinationError("Child not found.", 404, "NOT_FOUND");
  return student;
}

async function classOr404(req, classId) {
  const cls = (await lessonSvc.listClasses(req.user.schoolId)).find(c => c.id === classId);
  if (!cls) throw new svc.VaccinationError("Class not found.", 404, "NOT_FOUND");
  return cls;
}

router.get("/api/vaccination/meta", handle("GET /api/vaccination/meta", async req => ({
  today: schoolToday(),
  can: {
    mark: can(req, "mark"), approve: can(req, "approve"), edit: can(req, "edit"),
    delete: can(req, "delete"), export: can(req, "export"),
  },
  classes: await lessonSvc.listClasses(req.user.schoolId),
  schedule: await svc.scheduleFor(req.user.schoolId),
  ranges: { height: svc.HEIGHT_RANGE, weight: svc.WEIGHT_RANGE },
})));

router.get("/api/vaccination/overview", handle("GET /api/vaccination/overview", async req => {
  const classId = String(req.query.classId || "");
  const cls = classId ? await classOr404(req, classId) : null;
  return { today: schoolToday(), children: await svc.overview(req.user.schoolId, cls ? { classId: cls.id, className: cls.name } : {}) };
}));

router.get("/api/vaccination/pending", handle("GET /api/vaccination/pending", async req => ({
  records: await svc.pendingReports(req.user.schoolId),
})));

router.get("/api/vaccination/children/:studentId", handle("GET /api/vaccination/children/:studentId", async req => {
  const student = await childOr404(req);
  return svc.childHealth(student, req.user.schoolId, { staff: true });
}));

router.post("/api/vaccination/children/:studentId/doses", handle("POST /api/vaccination/children/:studentId/doses", async req => {
  need(req, "mark", "record vaccines");
  const student = await childOr404(req);
  const { code, givenOn, note } = req.body || {};
  const record = await svc.staffRecordDose(
    { student, code: String(code || ""), givenOn: String(givenOn || ""), note },
    { schoolId: req.user.schoolId, actor: actorOf(req), verify: can(req, "approve") },
  );
  return { record };
}, 201));

router.post("/api/vaccination/children/:studentId/card", handle("POST /api/vaccination/children/:studentId/card", async req => {
  need(req, "mark", "record vaccines");
  const student = await childOr404(req);
  return svc.saveCard(
    { student, doses: req.body?.doses, skipped: req.body?.skipped },
    { schoolId: req.user.schoolId, actor: actorOf(req), verify: can(req, "approve") },
  );
}, 201));

router.post("/api/vaccination/children/:studentId/verify-all", handle("POST /api/vaccination/children/:studentId/verify-all", async req => {
  need(req, "approve", "verify vaccines");
  const student = await childOr404(req);
  return svc.verifyAllOfChild(student, { schoolId: req.user.schoolId, actor: actorOf(req) });
}));

/**
 * Asks the parents of children with no card entered to add it on their phone.
 * At most once a day per child, however often the button is pressed.
 */
router.post("/api/vaccination/ask-parents", handle("POST /api/vaccination/ask-parents", async req => {
  need(req, "approve", "ask parents for vaccination cards");
  const schoolId = req.user.schoolId;
  const wanted = Array.isArray(req.body?.studentIds) ? new Set(req.body.studentIds.map(String)) : null;
  const kids = (await svc.overview(schoolId)).filter(k => !k.cardEntered && (!wanted || wanted.has(k.studentId)));
  const today = schoolToday();
  let sent = 0, already = 0;
  for (const k of kids) {
    if (!(await reminders.claim(schoolId, k.studentId, "card", `ask_${today}`))) { already++; continue; }
    sent++;
    notif.notifyAsync(() => notif.fireForStudent(k.studentId, schoolId, {
      type: notif.TYPES.VACCINE_CARD_REQUEST,
      childId: k.studentId,
      ...text("vaccineCardAsk", { name: k.studentName }),
      deepLink: "/parent-health",
    }));
  }
  return { sent, already };
}));

router.post("/api/vaccination/records/:id/verify", handle("POST /api/vaccination/records/:id/verify", async req => {
  need(req, "approve", "verify vaccines");
  const record = await svc.verifyRecord(req.params.id, { schoolId: req.user.schoolId, actor: actorOf(req) });
  return { record };
}));

router.post("/api/vaccination/records/:id/reject", handle("POST /api/vaccination/records/:id/reject", async req => {
  need(req, "approve", "send back vaccine records");
  const record = await svc.rejectRecord(req.params.id, {
    schoolId: req.user.schoolId, actor: actorOf(req), reason: req.body?.reason,
  });
  notif.notifyAsync(() => notif.fireForStudent(record.studentId, req.user.schoolId, {
    type: notif.TYPES.VACCINE_RECORD_RETURNED,
    childId: record.studentId,
    ...text("vaccineReturned", { vaccine: record.name, name: record.studentName, reason: record.rejectReason }),
    deepLink: "/parent-health",
  }));
  return { record };
}));

router.delete("/api/vaccination/records/:id", handle("DELETE /api/vaccination/records/:id", async req => {
  need(req, "delete", "remove vaccine records");
  return svc.removeRecord(req.params.id, { schoolId: req.user.schoolId });
}));

router.get("/api/vaccination/records/:id/photo", handle("GET /api/vaccination/records/:id/photo", async req => {
  const record = await svc.getRecord(req.params.id, req.user.schoolId);
  if (!record) throw new svc.VaccinationError("Record not found.", 404, "NOT_FOUND");
  return { photo: record.hasPhoto ? await svc.getPhoto(record.id) : "" };
}));

router.get("/api/vaccination/growth/sheet", handle("GET /api/vaccination/growth/sheet", async req => {
  const cls = await classOr404(req, String(req.query.classId || ""));
  const date = String(req.query.date || schoolToday());
  return { classId: cls.id, className: cls.name, date, rows: await svc.classSheet(req.user.schoolId, cls, date) };
}));

router.post("/api/vaccination/growth", handle("POST /api/vaccination/growth", async req => {
  need(req, "mark", "record height and weight");
  const saved = await svc.saveMeasurements(req.user.schoolId, req.body || {}, actorOf(req));
  return { saved };
}, 201));

router.delete("/api/vaccination/growth/:id", handle("DELETE /api/vaccination/growth/:id", async req => {
  need(req, "delete", "remove measurements");
  return svc.removeMeasurement(req.params.id, { schoolId: req.user.schoolId });
}));

router.get("/api/vaccination/schedule", handle("GET /api/vaccination/schedule", async req => {
  const settings = await svc.getSettings(req.user.schoolId);
  const off = new Set(settings.off);
  return {
    iap: sched.IAP_DOSES.map(d => ({ ...d, on: !off.has(d.code) })),
    custom: settings.custom,
    updatedAt: settings.updatedAt, updatedByName: settings.updatedByName,
  };
}));

router.put("/api/vaccination/schedule", handle("PUT /api/vaccination/schedule", async req => {
  need(req, "edit", "change the vaccine schedule");
  return svc.saveSettings(req.user.schoolId, req.body || {}, actorOf(req));
}));

module.exports = router;
