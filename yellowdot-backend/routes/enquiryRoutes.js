/**
 * enquiryRoutes.js — Admissions & Enquiries (module 37) · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/enquiries/meta              — stages, sources, lost reasons, classes, who can be assigned
 *   GET    /api/enquiries                   — list (?stage=open|<id>, source, assignedTo=me|none|<id>, q, due=today)
 *   GET    /api/enquiries/summary           — funnel numbers (?from, to: YYYY-MM-DD; default this month)
 *   GET    /api/enquiries/follow-ups        — due today and overdue (?mine=1)
 *   GET    /api/enquiries/match?phone=      — enquiries for a phone (visitor sign-in prompt)
 *   POST   /api/enquiries                   — log an enquiry                         (admissions.create)
 *   POST   /api/enquiries/from-visit        — start one from a visitor-log entry     (admissions.create)
 *   GET    /api/enquiries/:id               — the enquiry and its activity
 *   PUT    /api/enquiries/:id               — edit details, assign, follow-up date   (admissions.edit)
 *   POST   /api/enquiries/:id/stage         — move stage { stage, note, lostReason } (edit; "lost" needs approve)
 *   POST   /api/enquiries/:id/activity      — log a call, note or tour               (admissions.edit)
 *   POST   /api/enquiries/:id/visits        — attach a visitor-log entry             (admissions.edit)
 *   POST   /api/enquiries/:id/admit         — link the student just added { studentId } (admissions.approve)
 *   POST   /api/enquiries/:id/reopen        — a lost enquiry back to Contacted       (admissions.approve)
 *
 * Every route needs a staff account holding the "admissions" page; each write
 * also checks the action on the role's "admissions" module. Every lookup is
 * school-scoped; another school's enquiry is a 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const { db } = require("../firebaseAdmin");
const svc = require("../services/enquiryService");
const staffNotif = require("../services/staffNotificationService");

const BASE = "/api/enquiries";
router.use(BASE, authenticate, blockUnknown, staffOnly, authorizeRoute("admissions"));

const me = req => req.user.accountId || req.user.userId || "";
const actorOf = req => ({ id: me(req) || "system", name: req.user.name || "" });

/** The role's own tick for an action on the "admissions" module. */
function can(req, action) {
  if (isBypassRole(req.user.role)) return true;
  const m = req.user.roleMatrix || {};
  return m._bypass === true || m.admissions?.[action] === true;
}

const ACTION_WORDS = { create: "log enquiries", edit: "update enquiries", approve: "admit or close enquiries" };
function need(req, action) {
  if (!can(req, action)) {
    throw new svc.EnquiryError(`Your role cannot ${ACTION_WORDS[action]}.`, 403, "FORBIDDEN");
  }
}

/** Staff of the school who hold the Admissions page, with their names. */
async function assignees(schoolId) {
  const ids = await staffNotif.staffWith({ schoolId, routeKey: "admissions" });
  const docs = await Promise.all(ids.map(id => db.collection("users").doc(id).get()));
  return docs
    .filter(d => d.exists)
    .map(d => ({ id: d.id, name: d.data().name || d.data().displayName || d.data().email || "Staff" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const ctx = async (req, { withAssignees = false } = {}) => ({
  schoolId: req.user.schoolId,
  centerId: req.user.centerId || "",
  actor: actorOf(req),
  ...(withAssignees ? { assignees: await assignees(req.user.schoolId) } : {}),
});

const handle = (where, status, fn) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) {
    if (e && e.name === "EnquiryError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the enquiry request." });
  }
};

router.get("/api/enquiries/meta", handle("GET enquiries/meta", 200, async req => ({
  stages: svc.STAGES, openStages: svc.OPEN_STAGES, sources: svc.SOURCES, lostReasons: svc.LOST_REASONS,
  genders: svc.GENDERS.filter(Boolean), relations: svc.RELATIONS.filter(Boolean),
  programmes: svc.PROGRAMMES,
  assignees: await assignees(req.user.schoolId),
  me: me(req),
  can: { create: can(req, "create"), edit: can(req, "edit"), approve: can(req, "approve") },
})));

router.get("/api/enquiries", handle("GET enquiries", 200, async req => ({
  enquiries: await svc.list(req.user.schoolId, req.query || {}, { me: me(req) }),
})));

router.get("/api/enquiries/summary", handle("GET enquiries/summary", 200,
  async req => svc.summary(req.user.schoolId, { from: req.query.from, to: req.query.to })));

router.get("/api/enquiries/follow-ups", handle("GET enquiries/follow-ups", 200,
  async req => svc.followUps(req.user.schoolId, { mine: req.query.mine ? me(req) : "" })));

router.get("/api/enquiries/match", handle("GET enquiries/match", 200,
  async req => ({ enquiries: await svc.matchPhone(req.user.schoolId, req.query.phone) })));

router.post("/api/enquiries", handle("POST enquiries", 201, async req => {
  need(req, "create");
  return { enquiry: await svc.create(req.body || {}, await ctx(req, { withAssignees: true })) };
}));

router.post("/api/enquiries/from-visit", handle("POST enquiries/from-visit", 201, async req => {
  need(req, "create");
  return { enquiry: await svc.createFromVisit(req.body || {}, await ctx(req, { withAssignees: true })) };
}));

router.get("/api/enquiries/:id", handle("GET enquiry", 200, async req => svc.get(req.params.id, req.user.schoolId)));

router.put("/api/enquiries/:id", handle("PUT enquiry", 200, async req => {
  need(req, "edit");
  return { enquiry: await svc.update(req.params.id, req.body || {}, await ctx(req, { withAssignees: true })) };
}));

router.post("/api/enquiries/:id/stage", handle("POST enquiry stage", 200, async req => {
  need(req, (req.body || {}).stage === "lost" ? "approve" : "edit");
  return { enquiry: await svc.moveStage(req.params.id, req.body || {}, await ctx(req)) };
}));

router.post("/api/enquiries/:id/activity", handle("POST enquiry activity", 201, async req => {
  need(req, "edit");
  return svc.addActivity(req.params.id, req.body || {}, await ctx(req));
}));

router.post("/api/enquiries/:id/visits", handle("POST enquiry visits", 200, async req => {
  need(req, "edit");
  return { enquiry: await svc.linkVisit(req.params.id, req.body || {}, await ctx(req)) };
}));

router.post("/api/enquiries/:id/admit", handle("POST enquiry admit", 200, async req => {
  need(req, "approve");
  return { enquiry: await svc.admit(req.params.id, req.body || {}, await ctx(req)) };
}));

router.post("/api/enquiries/:id/reopen", handle("POST enquiry reopen", 200, async req => {
  need(req, "approve");
  return { enquiry: await svc.reopen(req.params.id, await ctx(req)) };
}));

module.exports = router;
