/**
 * homeActivityRoutes.js — Home activities · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/home-activities/meta                      — classes, areas, ages, limits, what I may do
 *   GET    /api/home-activities/library                   — the built-in activities
 *   GET    /api/home-activities/overview?week=            — every class: sent, families joining in
 *   GET    /api/home-activities?classId=&week=            — a class's week, with suggestions
 *   POST   /api/home-activities                           — add a draft { classId, week, libraryId | title, steps … }
 *   POST   /api/home-activities/send                      — send the week's drafts { classId, week }
 *   PUT    /api/home-activities/:id                       — change the words
 *   DELETE /api/home-activities/:id                       — remove (whoever added it, or `delete`)
 *   POST   /api/home-activities/:id/files                 — a worksheet, the file itself as the body (X-File-Name)
 *   GET    /api/home-activities/:id/files/:fileId
 *   DELETE /api/home-activities/:id/files/:fileId
 *   GET    /api/home-activities/:id/responses             — each child in the class: done or not
 *   GET    /api/home-activities/:id/responses/:studentId/photo
 *   POST   /api/home-activities/:id/responses/:studentId  — { heart, reply }
 *
 * Parents use /api/parent/home-activities in parentRoutes.js.
 *
 * Needs the "home-activities" page. Adding, changing and sending follow the
 * role's `create` and `edit`; removing someone else's needs `delete`.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc     = require("../services/homeActivityService");
const lessons = require("../services/lessonPlanService");
const notif   = require("../services/notificationService");
const { text } = require("../services/notificationText");
const { sendFile } = require("../utils/sendFile");

router.use("/api/home-activities", authenticate, blockUnknown, staffOnly, authorizeRoute("home-activities"));

const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.home_activities?.[action] === true;
const need = (action, what) => (req, res, next) => (can(req, action)
  ? next()
  : res.status(403).json({ error: `Your role cannot ${what}.`, code: "FORBIDDEN" }));

const mayAdd  = need("create", "add home activities");
const mayEdit = need("edit", "change or send home activities");

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const ctx = req => ({ schoolId: req.user.schoolId, centerId: req.user.centerId || "", actor: actorOf(req), canDelete: can(req, "delete") });

const failed = (res, e, where) => {
  if (e && e.name === "HomeActivityError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  res.status(500).json({ error: "Could not complete the home activities request." });
};
const handle = (where, fn, status = 200) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) { failed(res, e, where); }
};

/** Fire-and-forget: a push that fails must not fail the send. One per child. */
function tellParents({ week, sent, children }, schoolId) {
  notif.notifyAsync(async () => {
    for (const child of children) {
      await notif.fireForStudent(child.studentId, schoolId, {
        type:    notif.TYPES.HOME_ACTIVITIES_SENT,
        childId: child.studentId,
        ...text("homeActivitiesSent", { name: (child.studentName || "your child").split(" ")[0], count: sent }),
        deepLink: `/parent-home-activities?week=${encodeURIComponent(week)}&child=${encodeURIComponent(child.studentId)}`,
      }).catch(() => {});
    }
  });
}

// Runs after the access check, so a stranger's upload is never read in.
const rawFile = express.raw({ type: () => true, limit: svc.MAX_FILE_BYTES });
const fileBody = (req, res, next) => rawFile(req, res, err => {
  if (!err) return next();
  const big = err.type === "entity.too.large";
  res.status(big ? 413 : 400).json({ error: big ? "The file is too large. The limit is 10 MB." : "The file did not arrive in full. Please try again." });
});
function fileNameOf(req) {
  try { return decodeURIComponent(req.get("X-File-Name") || ""); } catch { return ""; }
}

router.get("/api/home-activities/meta", handle("GET home-activities/meta", async req => ({
  classes: await lessons.listClasses(req.user.schoolId),
  areas: lessons.LEARNING_AREAS, ageGroups: lessons.AGE_GROUPS,
  week: svc.cleanWeek(""), maxFiles: svc.MAX_FILES, me: actorOf(req).id,
  can: { create: can(req, "create"), edit: can(req, "edit"), delete: can(req, "delete") },
})));

router.get("/api/home-activities/library", handle("GET home-activities/library", async () => ({ activities: svc.library() })));

router.get("/api/home-activities/overview", handle("GET home-activities/overview", req => svc.overview(req.user.schoolId, req.query.week)));

router.get("/api/home-activities", handle("GET home-activities", req =>
  svc.weekFor(req.user.schoolId, String(req.query.classId || ""), req.query.week)));

router.post("/api/home-activities", mayAdd, handle("POST home-activities", async req => ({ activity: await svc.create(req.body || {}, ctx(req)) }), 201));

router.post("/api/home-activities/send", mayEdit, handle("POST home-activities/send", async req => {
  const result = await svc.send(req.body || {}, ctx(req));
  tellParents(result, req.user.schoolId);
  return { sent: result.sent, notified: result.children.length };
}));

router.put("/api/home-activities/:id", mayEdit, handle("PUT home-activities", async req => ({ activity: await svc.update(req.params.id, req.body || {}, ctx(req)) })));

router.delete("/api/home-activities/:id", mayEdit, handle("DELETE home-activities", req => svc.remove(req.params.id, ctx(req))));

router.post("/api/home-activities/:id/files", mayEdit, fileBody, handle("POST home-activities files", async req => ({
  activity: await svc.addFile(req.params.id, { fileName: fileNameOf(req), buffer: req.body }, ctx(req)),
}), 201));

router.get("/api/home-activities/:id/files/:fileId", async (req, res) => {
  try { sendFile(res, await svc.staffFile(req.params.id, req.params.fileId, req.user.schoolId)); }
  catch (e) { failed(res, e, "GET home-activities file"); }
});

router.delete("/api/home-activities/:id/files/:fileId", mayEdit, handle("DELETE home-activities file", async req => ({
  activity: await svc.removeFile(req.params.id, req.params.fileId, ctx(req)),
})));

router.get("/api/home-activities/:id/responses", handle("GET home-activities responses", req => svc.answersOf(req.params.id, req.user.schoolId)));

router.get("/api/home-activities/:id/responses/:studentId/photo", handle("GET home-activities photo", async req => ({
  photo: await svc.photoOf(req.params.id, req.params.studentId, req.user.schoolId),
})));

router.post("/api/home-activities/:id/responses/:studentId", mayEdit, handle("POST home-activities reply", async req => ({
  response: await svc.react(req.params.id, req.params.studentId, req.body || {}, ctx(req)),
})));

module.exports = router;
