/**
 * timetableRoutes.js — Timetable · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/timetable/meta                 — classes (mine first), kinds, areas, days, abilities
 *   GET    /api/timetable/changes?from=&to=    — the school's day changes in a date range
 *   PUT    /api/timetable/changes              — save a day change { classId|"", date, closed, reason, slots }
 *   DELETE /api/timetable/changes/:id          — remove a day change
 *   GET    /api/timetable/classes/:classId     — a class's weekly template
 *   PUT    /api/timetable/classes/:classId     — save it { days: { mon..sat: [slot] } }
 *   GET    /api/timetable/classes/:classId/week?week=YYYY-MM-DD — the week as it will run
 *
 * Parents read their child's week through /api/parent/timetable in parentRoutes.js.
 *
 * Every route needs a staff account holding the "timetable" page. Changing
 * templates and day changes needs timetable.create/edit; removing a change
 * needs timetable.delete (teachers hold view only). Every lookup is
 * school-scoped; another school's class or change answers 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc = require("../services/timetableService");
const { LEARNING_AREAS } = require("../services/lessonPlanService");

router.use("/api/timetable", authenticate, blockUnknown, staffOnly, authorizeRoute("timetable"));

const MODULE = "timetable";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;
const canWrite = req => can(req, "edit") || can(req, "create");

function need(req, ok, what) {
  if (!ok) throw new svc.TimetableError(`Your role cannot ${what}.`, 403, "FORBIDDEN");
}

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });

const handle = (where, fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    if (e && e.name === "TimetableError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the timetable request." });
  }
};

router.get("/api/timetable/meta", handle("GET timetable/meta", async req => {
  const classes = await svc.listClasses(req.user.schoolId);
  const mine = await svc.classIdsOfTeacher(req.user.schoolId, actorOf(req).id, classes);
  return {
    classes: [...classes.filter(c => mine.includes(c.id)), ...classes.filter(c => !mine.includes(c.id))],
    myClassIds: mine,
    kinds: svc.KINDS,
    areas: LEARNING_AREAS,
    days: svc.DAYS.map(id => ({ id, label: svc.DAY_LABELS[id] })),
    maxSlotsPerDay: svc.MAX_SLOTS_PER_DAY,
    can: { edit: canWrite(req), delete: can(req, "delete") },
  };
}));

router.get("/api/timetable/changes", handle("GET timetable/changes", async req => ({
  changes: await svc.listChanges(req.user.schoolId, String(req.query.from || ""), String(req.query.to || "")),
})));

router.put("/api/timetable/changes", handle("PUT timetable/changes", async req => {
  need(req, canWrite(req), "change the timetable");
  return svc.saveChange(req.user.schoolId, req.body || {}, actorOf(req));
}));

router.delete("/api/timetable/changes/:id", handle("DELETE timetable/changes", async req => {
  need(req, can(req, "delete"), "remove day changes");
  return svc.removeChange(req.user.schoolId, req.params.id);
}));

router.get("/api/timetable/classes/:classId", handle("GET timetable/class", async req => {
  const cls = await svc.requireClass(req.params.classId, req.user.schoolId);
  return svc.getTemplate(req.user.schoolId, cls);
}));

router.put("/api/timetable/classes/:classId", handle("PUT timetable/class", async req => {
  need(req, canWrite(req), "change the timetable");
  const cls = await svc.requireClass(req.params.classId, req.user.schoolId);
  return svc.saveTemplate(req.user.schoolId, cls, req.body || {}, actorOf(req));
}));

router.get("/api/timetable/classes/:classId/week", handle("GET timetable/week", async req => {
  const cls = await svc.requireClass(req.params.classId, req.user.schoolId);
  return svc.weekView(req.user.schoolId, cls, String(req.query.week || ""));
}));

module.exports = router;
