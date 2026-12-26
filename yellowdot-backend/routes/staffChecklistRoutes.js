/**
 * staffChecklistRoutes.js — Staff Checklists · staff API
 * ──────────────────────────────────────────────────────────────────
 * My checklists (page "staff-checklists", every built-in staff role):
 *   GET    /api/staff-checklists/meta                          — kinds, days, roles, abilities
 *   GET    /api/staff-checklists/mine                          — my runs to do now
 *   GET    /api/staff-checklists/runs/:id                      — one run (assignee or manager)
 *   PATCH  /api/staff-checklists/runs/:id/items/:itemId        — tick / untick / note { done?, note? }
 *   PUT    /api/staff-checklists/runs/:id/items/:itemId/photo  — attach a photo (raw body, ≤5 MB)
 *   GET    /api/staff-checklists/runs/:id/items/:itemId/photo  — view it
 *
 * Managing (page "staff-checklists-manage": owner, principal, centre admin):
 *   GET    /api/staff-checklists/manage/checklists             — every checklist (?archived=1 too)
 *   POST   /api/staff-checklists/manage/checklists             — create        (create)
 *   PUT    /api/staff-checklists/manage/checklists/:id         — change it     (edit)
 *   DELETE /api/staff-checklists/manage/checklists/:id         — archive it    (delete)
 *   POST   /api/staff-checklists/manage/checklists/:id/onboarding — start for a new hire (create)
 *   GET    /api/staff-checklists/manage/options                — staff logins and classes to assign
 *   GET    /api/staff-checklists/manage/today                  — today's runs and totals
 *   GET    /api/staff-checklists/manage/compliance?from=&to=   — completion by checklist and person
 *
 * Every lookup is school-scoped; another school's checklist or run is a 404.
 * A run that is not yours is a 404 too, unless you manage checklists.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc = require("../services/staffChecklistService");
const lessons = require("../services/lessonPlanService");

const BASE = "/api/staff-checklists";
router.use(BASE, authenticate, blockUnknown, staffOnly, authorizeRoute("staff-checklists"));
router.use(`${BASE}/manage`, authorizeRoute("staff-checklists-manage"));

const MODULE = "staff_checklists_manage";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const holds = (req, key) => bypass(req) || (req.user.permissions || []).includes("*") || (req.user.permissions || []).includes(key);
const isManager = req => holds(req, "staff-checklists-manage");
const can = (req, action) => bypass(req) || (isManager(req) && req.user.roleMatrix?.[MODULE]?.[action] === true);

function need(req, ok, what) {
  if (!ok) throw new svc.ChecklistError(`Your role cannot ${what}.`, 403, "FORBIDDEN");
}

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const opts = req => ({ isManager: isManager(req) });

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    if (e && e.name === "ChecklistError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the checklist request." });
  }
};

// ── My checklists ────────────────────────────────────────────────────

router.get(`${BASE}/meta`, handle("GET checklists/meta", async req => ({
  kinds: svc.KINDS,
  days: svc.DAYS.map(id => ({ id, label: svc.DAY_LABELS[id] })),
  roles: svc.ASSIGNABLE_ROLES,
  maxItems: svc.MAX_ITEMS,
  lockAfterDays: svc.LOCK_AFTER_DAYS,
  maxRangeDays: svc.MAX_RANGE_DAYS,
  can: { manage: isManager(req), create: can(req, "create"), edit: can(req, "edit"), delete: can(req, "delete") },
})));

router.get(`${BASE}/mine`, handle("GET checklists/mine", async req => ({
  runs: await svc.myRuns(req.user.schoolId, actorOf(req).id),
})));

router.get(`${BASE}/runs/:id`, handle("GET checklists/run", async req => ({
  run: await svc.getRun(req.user.schoolId, req.params.id, actorOf(req), opts(req)),
})));

router.patch(`${BASE}/runs/:id/items/:itemId`, handle("PATCH checklists/item", async req => ({
  run: await svc.setItem(req.user.schoolId, req.params.id, req.params.itemId, req.body || {}, actorOf(req), opts(req)),
})));

const rawPhoto = express.raw({ type: () => true, limit: 5 * 1024 * 1024 });
const photoBody = (req, res, next) => rawPhoto(req, res, err => {
  if (!err) return next();
  const big = err.type === "entity.too.large";
  res.status(big ? 413 : 400).json({
    error: big ? "The photo is too large. The limit is 5 MB." : "The photo did not arrive in full. Please try again.",
  });
});

router.put(`${BASE}/runs/:id/items/:itemId/photo`, photoBody, handle("PUT checklists/photo", async req => ({
  run: await svc.savePhoto(req.user.schoolId, req.params.id, req.params.itemId,
    { buffer: req.body, contentType: req.get("content-type") }, actorOf(req), opts(req)),
})));

router.get(`${BASE}/runs/:id/items/:itemId/photo`, handle("GET checklists/photo", async (req, res) => {
  const file = await svc.readPhoto(req.user.schoolId, req.params.id, req.params.itemId, actorOf(req), opts(req));
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.send(file.buffer);
  return undefined;
}));

// ── Managing ─────────────────────────────────────────────────────────

router.get(`${BASE}/manage/checklists`, handle("GET checklists/list", async req => ({
  checklists: await svc.listChecklists(req.user.schoolId, { includeArchived: req.query.archived === "1" }),
})));

router.post(`${BASE}/manage/checklists`, handle("POST checklists", async req => {
  need(req, can(req, "create"), "create checklists");
  return { checklist: await svc.createChecklist(req.user.schoolId, req.body || {}, actorOf(req)) };
}));

router.put(`${BASE}/manage/checklists/:id`, handle("PUT checklists", async req => {
  need(req, can(req, "edit"), "change checklists");
  return { checklist: await svc.updateChecklist(req.user.schoolId, req.params.id, req.body || {}, actorOf(req)) };
}));

router.delete(`${BASE}/manage/checklists/:id`, handle("DELETE checklists", async req => {
  need(req, can(req, "delete"), "archive checklists");
  return svc.archiveChecklist(req.user.schoolId, req.params.id, actorOf(req));
}));

router.post(`${BASE}/manage/checklists/:id/onboarding`, handle("POST checklists/onboarding", async req => {
  need(req, can(req, "create"), "start onboarding checklists");
  return svc.startOnboarding(req.user.schoolId, req.params.id, req.body || {}, actorOf(req));
}));

router.get(`${BASE}/manage/options`, handle("GET checklists/options", async req => {
  const [staff, classes] = await Promise.all([svc.staffOf(req.user.schoolId), lessons.listClasses(req.user.schoolId)]);
  return { staff: staff.map(({ userId, name, role }) => ({ userId, name, role })), classes };
}));

router.get(`${BASE}/manage/today`, handle("GET checklists/today", async req => svc.today(req.user.schoolId)));

router.get(`${BASE}/manage/compliance`, handle("GET checklists/compliance", async req => svc.compliance(req.user.schoolId, {
  from: typeof req.query.from === "string" ? req.query.from : undefined,
  to: typeof req.query.to === "string" ? req.query.to : undefined,
})));

module.exports = router;
