/**
 * transportRoutes.js — Transport tracking · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/transport/meta                      — abilities, children (to assign), today
 *   PUT    /api/transport/school                    — where the school is { lat, lng } (empty clears it)
 *   GET    /api/transport/routes                    — routes with stops and riders
 *   POST   /api/transport/routes                    — add a route
 *   PUT    /api/transport/routes/:id                — change a route (not while a trip runs)
 *   DELETE /api/transport/routes/:id                — remove a route
 *   GET    /api/transport/trips?date=YYYY-MM-DD     — that day's trips, and any still running
 *   GET    /api/transport/trips/:id                 — one trip with its trail
 *   POST   /api/transport/trips                     — start a trip { routeId, direction }
 *   POST   /api/transport/trips/:id/location        — the attendant phone's position { lat, lng, accuracy }
 *   PUT    /api/transport/trips/:id/riders/:studentId — { status: waiting|boarded|dropped|absent }
 *   POST   /api/transport/trips/:id/end             — end the trip { force }
 *
 * Parents read their child's van through /api/parent/transport in parentRoutes.js.
 *
 * Every route needs a staff account holding the "transport" page. Routes are
 * set up with transport.create/edit and removed with transport.delete; trips
 * are run with transport.mark (teachers and reception hold view + mark). Every
 * lookup is school-scoped; another school's route or trip answers 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc = require("../services/transportService");

router.use("/api/transport", authenticate, blockUnknown, staffOnly, authorizeRoute("transport"));

const MODULE = "transport";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;
const canSetUp = req => can(req, "edit") || can(req, "create");

function need(req, ok, what) {
  if (!ok) throw new svc.TransportError(`Your role cannot ${what}.`, 403, "FORBIDDEN");
}

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });

const handle = (where, fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    if (e && e.name === "TransportError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the transport request." });
  }
};

router.get("/api/transport/meta", handle("GET transport/meta", async req => ({
  can: { edit: canSetUp(req), delete: can(req, "delete"), run: can(req, "mark") },
  // Only those who assign children need the whole list.
  children: canSetUp(req) ? await svc.listChildren(req.user.schoolId) : [],
  nearStopMeters: svc.NEAR_STOP_METERS,
  staleMs: svc.STALE_MS,
  school: await svc.getSchoolPoint(req.user.schoolId),
})));

router.put("/api/transport/school", handle("PUT transport/school", async req => {
  need(req, canSetUp(req), "set where the school is");
  return { school: await svc.setSchoolPoint(req.user.schoolId, req.body || {}, actorOf(req)) };
}));

router.get("/api/transport/routes", handle("GET transport/routes", async req => ({
  routes: await svc.routesWithNames(req.user.schoolId),
})));

router.post("/api/transport/routes", handle("POST transport/routes", async req => {
  need(req, canSetUp(req), "set up routes");
  return svc.createRoute(req.user.schoolId, req.body || {}, actorOf(req));
}));

router.put("/api/transport/routes/:id", handle("PUT transport/routes", async req => {
  need(req, canSetUp(req), "change routes");
  return svc.updateRoute(req.user.schoolId, req.params.id, req.body || {}, actorOf(req));
}));

router.delete("/api/transport/routes/:id", handle("DELETE transport/routes", async req => {
  need(req, can(req, "delete"), "remove routes");
  return svc.removeRoute(req.user.schoolId, req.params.id);
}));

router.get("/api/transport/trips", handle("GET transport/trips", async req =>
  svc.listTrips(req.user.schoolId, String(req.query.date || ""))));

router.get("/api/transport/trips/:id", handle("GET transport/trip", async req =>
  svc.getTrip(req.user.schoolId, req.params.id)));

router.post("/api/transport/trips", handle("POST transport/trips", async req => {
  need(req, can(req, "mark"), "run trips");
  return svc.startTrip(req.user.schoolId, req.body || {}, actorOf(req));
}));

router.post("/api/transport/trips/:id/location", handle("POST transport/location", async req => {
  need(req, can(req, "mark"), "run trips");
  return svc.recordLocation(req.user.schoolId, req.params.id, req.body || {});
}));

router.put("/api/transport/trips/:id/riders/:studentId", handle("PUT transport/rider", async req => {
  need(req, can(req, "mark"), "run trips");
  return svc.setRiderStatus(req.user.schoolId, req.params.id, req.params.studentId, req.body || {});
}));

router.post("/api/transport/trips/:id/end", handle("POST transport/end", async req => {
  need(req, can(req, "mark"), "run trips");
  return svc.endTrip(req.user.schoolId, req.params.id, req.body || {}, actorOf(req));
}));

module.exports = router;
