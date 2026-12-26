/**
 * visitorRoutes.js — Visitor Management (the front desk's gate log)
 * ──────────────────────────────────────────────────────────────────
 *   GET  /api/visitors?from=&to=        — visits on those days (default today),
 *                                         plus everyone still on site
 *   GET  /api/visitors/hosts            — staff a visitor can be here to see
 *   POST /api/visitors                  — { mode: "walk_in" | "book", ... }
 *   PUT  /api/visitors/:id              — change an open visit's details
 *   POST /api/visitors/:id/sign-in      — an expected visitor has arrived
 *   POST /api/visitors/:id/sign-out     — a visitor has left
 *   POST /api/visitors/:id/cancel       — a booked visit is off
 *
 * Staff only, and only those holding the "visitors" page (reception and the
 * centre's leaders by default). Every read and write is school-scoped; a visit
 * of another school answers 404. Nothing is ever deleted: the log is a record
 * of who was on the premises.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const svc = require("../services/visitorService");
const staffNotif = require("../services/staffNotificationService");

router.use("/api/visitors", authenticate, blockUnknown, staffOnly, authorizeRoute("visitors"));

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const ctx = req => ({ schoolId: req.user.schoolId, centerId: req.user.centerId || "", actor: actorOf(req) });

const handle = (where, status, fn) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) {
    if (e && e.name === "VisitorError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the visitor request." });
  }
};

/**
 * Fire-and-forget: an alert that fails must not fail the sign-in. Returns
 * whether the host is being told, so the desk is not told a host was alerted
 * when the host is the person signing them in (nobody is told about their
 * own action).
 */
function tellHost(req, visit) {
  if (!visit.hostUserId || [req.user.accountId, req.user.userId].includes(visit.hostUserId)) return false;
  staffNotif.visitorArrived(visit, { schoolId: req.user.schoolId, actor: req.user });
  return true;
}

router.get("/api/visitors/hosts", handle("GET visitors/hosts", 200,
  async req => ({ hosts: await svc.listHosts(req.user.schoolId) })));

router.get("/api/visitors", handle("GET visitors", 200, async req => ({
  ...(await svc.list(req.user.schoolId, { from: req.query.from, to: req.query.to })),
  types: svc.TYPES, maxRangeDays: svc.MAX_RANGE_DAYS, maxParty: svc.MAX_PARTY,
})));

router.post("/api/visitors", handle("POST visitors", 201, async req => {
  const { visit, arrived } = await svc.create(req.body || {}, ctx(req));
  return { visit, hostTold: arrived && tellHost(req, visit) };
}));

router.put("/api/visitors/:id", handle("PUT visitors", 200,
  async req => ({ visit: await svc.update(req.params.id, req.body || {}, ctx(req)) })));

router.post("/api/visitors/:id/sign-in", handle("POST visitors sign-in", 200, async req => {
  const visit = await svc.signIn(req.params.id, req.body || {}, ctx(req));
  return { visit, hostTold: tellHost(req, visit) };
}));

router.post("/api/visitors/:id/sign-out", handle("POST visitors sign-out", 200,
  async req => ({ visit: await svc.signOut(req.params.id, ctx(req)) })));

router.post("/api/visitors/:id/cancel", handle("POST visitors cancel", 200,
  async req => ({ visit: await svc.cancel(req.params.id, ctx(req)) })));

module.exports = router;
