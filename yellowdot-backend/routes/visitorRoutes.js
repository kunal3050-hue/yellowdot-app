/**
 * visitorRoutes.js — Visitor Management (the front desk's gate log)
 * ──────────────────────────────────────────────────────────────────
 *   GET  /api/visitors?from=&to=        — visits on those days (default today),
 *                                         plus everyone still on site
 *   GET  /api/visitors/board            — the desk's working list: on site, booked,
 *                                         recently missed, and waiting for remarks
 *   POST /api/visitors/find             — { phone }: who has come before with it
 *                                         (a POST so the number stays out of URLs and logs)
 *   GET  /api/visitors/hosts            — staff a visitor can be here to see
 *   POST /api/visitors                  — { mode: "walk_in" | "book", ... }
 *   PUT  /api/visitors/:id              — change an open visit's details
 *   POST /api/visitors/:id/sign-in      — an expected visitor has arrived
 *   POST /api/visitors/:id/sign-out     — a visitor has left
 *   POST /api/visitors/:id/cancel       — a booked visit is off
 *   GET  /api/visitors/pending          — signed out, still waiting for remarks
 *
 *   GET  /api/my-visitors               — the caller's own: here now, or remarks owed
 *   POST /api/my-visitors/:id/remarks   — { remarks }: closes the visit
 *
 * Staff only, and only those holding the "visitors" page (reception and the
 * centre's leaders by default). Every read and write is school-scoped; a visit
 * of another school answers 404. Nothing is ever deleted: the log is a record
 * of who was on the premises.
 *
 * /api/my-visitors is for any member of staff, since anyone can be a host
 * without holding the page. It answers only with the caller's own visits, and
 * svc.canRemark decides who may write remarks. Every visit sent carries
 * `canRemark` for the person asking.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const svc = require("../services/visitorService");
const staffNotif = require("../services/staffNotificationService");

router.use("/api/visitors", authenticate, blockUnknown, staffOnly, authorizeRoute("visitors"));
router.use("/api/my-visitors", authenticate, blockUnknown, staffOnly);

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "", role: req.user.role });
const ctx = req => ({ schoolId: req.user.schoolId, centerId: req.user.centerId || "", actor: actorOf(req) });

const seenBy = (req, v) => ({ ...v, canRemark: svc.canRemark(v, actorOf(req)) });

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

router.get("/api/visitors/board", handle("GET visitors/board", 200, async req => {
  const { visits, pending, today } = await svc.board(req.user.schoolId);
  return { visits: visits.map(v => seenBy(req, v)), pending: pending.map(v => seenBy(req, v)), today };
}));

router.get("/api/visitors/pending", handle("GET visitors/pending", 200,
  async req => ({ visits: (await svc.listPending(req.user.schoolId)).map(v => seenBy(req, v)) })));

router.get("/api/visitors", handle("GET visitors", 200, async req => {
  const data = await svc.list(req.user.schoolId, { from: req.query.from, to: req.query.to });
  return { ...data, visits: data.visits.map(v => seenBy(req, v)),
    types: svc.TYPES, maxRangeDays: svc.MAX_RANGE_DAYS, maxParty: svc.MAX_PARTY };
}));

router.post("/api/visitors", handle("POST visitors", 201, async req => {
  const { visit, arrived } = await svc.create(req.body || {}, ctx(req));
  return { visit: seenBy(req, visit), hostTold: arrived && tellHost(req, visit) };
}));

router.post("/api/visitors/find", handle("POST visitors find", 200,
  async req => ({ people: await svc.findByPhone(req.user.schoolId, (req.body || {}).phone) })));

router.put("/api/visitors/:id", handle("PUT visitors", 200,
  async req => ({ visit: seenBy(req, await svc.update(req.params.id, req.body || {}, ctx(req))) })));

router.post("/api/visitors/:id/sign-in", handle("POST visitors sign-in", 200, async req => {
  const visit = await svc.signIn(req.params.id, req.body || {}, ctx(req));
  return { visit: seenBy(req, visit), hostTold: tellHost(req, visit) };
}));

router.post("/api/visitors/:id/sign-out", handle("POST visitors sign-out", 200, async req => {
  const visit = await svc.signOut(req.params.id, ctx(req));
  if (visit.remarksState === "pending") staffNotif.visitorRemarksNeeded(visit, { schoolId: req.user.schoolId, actor: req.user });
  return { visit: seenBy(req, visit), isHost: visit.hostUserId === actorOf(req).id };
}));

router.post("/api/visitors/:id/cancel", handle("POST visitors cancel", 200,
  async req => ({ visit: seenBy(req, await svc.cancel(req.params.id, ctx(req))) })));

// ── The host's own ───────────────────────────────────────────────────

router.get("/api/my-visitors", handle("GET my-visitors", 200, async req => ({
  visits: (await svc.listForHost(req.user.schoolId, actorOf(req).id)).map(v => seenBy(req, v)),
  maxRemarks: svc.MAX_REMARKS,
})));

router.post("/api/my-visitors/:id/remarks", handle("POST my-visitors remarks", 200,
  async req => ({ visit: seenBy(req, await svc.addRemarks(req.params.id, req.body || {}, ctx(req))) })));

module.exports = router;
