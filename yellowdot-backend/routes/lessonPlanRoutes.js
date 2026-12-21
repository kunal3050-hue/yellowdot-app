/**
 * lessonPlanRoutes.js — Lesson Plans & Curriculum · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/lesson-plans/meta                    — areas, age groups, classes, current periods
 *   GET    /api/lesson-plans/activities              — the activity library (built-in + school)
 *   POST   /api/lesson-plans/activities              — add an activity to the school's library
 *   PUT    /api/lesson-plans/activities/:id          — change one (its author or the admin tier)
 *   DELETE /api/lesson-plans/activities/:id          — remove one (its author or the admin tier)
 *   GET    /api/lesson-plans?level=&period=          — every class's plan for a period
 *   GET    /api/lesson-plans/:id                     — one plan (a week comes with its month theme)
 *   PUT    /api/lesson-plans                         — save the plan for { level, classId, period }
 *   DELETE /api/lesson-plans/:id                     — delete a plan (admin tier)
 *   POST   /api/lesson-plans/:id/items/:itemId/done  — tick or untick an activity { done }
 *   POST   /api/lesson-plans/:id/share               — show the week to the class's parents
 *   POST   /api/lesson-plans/:id/unshare             — hide it again
 *   POST   /api/lesson-plans/:id/copy                — copy a week { toPeriod, toClassIds, replace }
 *
 * Parents read shared weeks through /api/parent/lesson-plans in parentRoutes.js.
 *
 * Every route needs a staff account holding the "lesson-plans" page: teachers
 * plan their weeks, tick activities and share them. The year plan, deleting
 * plans and changing other people's library activities are admin-tier.
 * Every lookup is school-scoped; another school's plan answers 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const svc   = require("../services/lessonPlanService");
const notif = require("../services/notificationService");
const { isBypassRole } = require("../config/permissionsBackend");

const MANAGE_ROLES = ["admin", "center_admin", "center_owner"];
const manage = authorize(...MANAGE_ROLES);

router.use("/api/lesson-plans", authenticate, blockUnknown, staffOnly, authorizeRoute("lesson-plans"));

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const canManage = req => MANAGE_ROLES.includes(req.user.role) || isBypassRole(req.user.role);
const ctx = req => ({ schoolId: req.user.schoolId, centerId: req.user.centerId || "", actor: actorOf(req), canManage: canManage(req) });

const handle = (where, status, fn) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) {
    if (e && e.name === "LessonPlanError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the lesson plan request." });
  }
};

const fmtWeek = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Fire-and-forget: a push that fails must not fail the share. One per child. */
function tellParents(plan, children, schoolId) {
  notif.notifyAsync(async () => {
    for (const child of children) {
      const first = (child.studentName || "your child").split(" ")[0];
      await notif.fireForStudent(child.studentId, schoolId, {
        type:    notif.TYPES.LESSON_PLAN_SHARED,
        childId: child.studentId,
        title:   `📚 This week in ${plan.className}${plan.theme ? `: ${plan.theme}` : ""}`,
        message: `See what ${first} will be learning in the week of ${fmtWeek(plan.period)}.`,
        deepLink: `/parent-lessons?week=${encodeURIComponent(plan.period)}&child=${encodeURIComponent(child.studentId)}`,
      }).catch(() => {});
    }
  });
}

router.get("/api/lesson-plans/meta", handle("GET lesson-plans/meta", 200, async req => ({
  areas: svc.LEARNING_AREAS,
  ageGroups: svc.AGE_GROUPS,
  days: svc.DAYS.map(id => ({ id, label: svc.DAY_LABELS[id] })),
  classes: await svc.listClasses(req.user.schoolId),
  current: svc.currentPeriods(),
  maxItemsPerDay: svc.MAX_ITEMS_PER_DAY,
  canManage: canManage(req),
  me: actorOf(req).id,
})));

router.get("/api/lesson-plans/activities", handle("GET lesson-plans/activities", 200, async req => ({
  activities: await svc.listActivities(req.user.schoolId),
})));

router.post("/api/lesson-plans/activities", handle("POST lesson-plans/activities", 201,
  async req => ({ activity: await svc.createActivity(req.body || {}, ctx(req)) })));

router.put("/api/lesson-plans/activities/:id", handle("PUT lesson-plans/activities", 200,
  async req => ({ activity: await svc.updateActivity(req.params.id, req.body || {}, ctx(req)) })));

router.delete("/api/lesson-plans/activities/:id", handle("DELETE lesson-plans/activities", 200,
  async req => svc.removeActivity(req.params.id, ctx(req))));

router.get("/api/lesson-plans", handle("GET lesson-plans", 200, async req => ({
  ...(await svc.listPlans(req.user.schoolId, { level: req.query.level, period: req.query.period })),
  canManage: canManage(req),
})));

router.get("/api/lesson-plans/:id", handle("GET lesson-plans/:id", 200, async req => {
  const plan = await svc.getPlan(req.params.id, req.user.schoolId);
  const framing = plan.level === "week" ? await svc.framingFor(req.user.schoolId, plan.classId, plan.period) : null;
  return { plan, framing, canManage: canManage(req) };
}));

router.put("/api/lesson-plans", handle("PUT lesson-plans", 200,
  async req => ({ plan: await svc.savePlan(req.body || {}, ctx(req)) })));

router.delete("/api/lesson-plans/:id", manage, handle("DELETE lesson-plans", 200,
  async req => svc.removePlan(req.params.id, ctx(req))));

router.post("/api/lesson-plans/:id/items/:itemId/done", handle("POST lesson-plans done", 200,
  async req => ({ plan: await svc.markDone(req.params.id, req.params.itemId, { done: req.body?.done !== false }, ctx(req)) })));

router.post("/api/lesson-plans/:id/share", handle("POST lesson-plans share", 200, async req => {
  const { plan, children } = await svc.setShared(req.params.id, true, ctx(req));
  tellParents(plan, children, req.user.schoolId);
  return { plan, notified: children.length };
}));

router.post("/api/lesson-plans/:id/unshare", handle("POST lesson-plans unshare", 200,
  async req => ({ plan: (await svc.setShared(req.params.id, false, ctx(req))).plan })));

router.post("/api/lesson-plans/:id/copy", handle("POST lesson-plans copy", 200,
  async req => svc.copyWeek(req.params.id, req.body || {}, ctx(req))));

module.exports = router;
