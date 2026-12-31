/**
 * schoolSignupRoutes.js — new preschools joining through a link
 *
 * Public (the page at /join/:token; the token is the only key):
 *   GET  /api/public/school-signup/:token       — the trial on offer, and how far it has got
 *   POST /api/public/school-signup/:token       — the school's details
 *
 * Operators who may create schools (super_admin / developer):
 *   GET  /api/school-signups
 *   POST /api/school-signups                    — { schoolName, whatsapp, offer }
 *   POST /api/school-signups/:id/approve        — creates the school and the owner's login
 *   POST /api/school-signups/:id/changes        — { note } back to the school
 *   POST /api/school-signups/:id/cancel
 */
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { authenticate, authorize } = require("../middleware/authMiddleware");
const svc = require("../services/schoolSignupService");
const staffNotif = require("../services/staffNotificationService");

const router = express.Router();

const handle = (where, fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    if (e?.name === "SignupError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the request. Please try again." });
  }
};

const PUBLIC = "/api/public/school-signup/:token";
const publicLimit = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: "Too many tries. Please wait an hour and try again." }),
});

router.get(PUBLIC, publicLimit, handle("GET school-signup", req => svc.publicView(req.params.token)));
router.post(PUBLIC, publicLimit, handle("POST school-signup", async req => {
  const signup = await svc.submit(req.params.token, req.body || {});
  staffNotif.schoolSignupReceived(signup);
  return { ok: true };
}));

const BASE = "/api/school-signups";
const operator = [authenticate, authorize("super_admin", "developer")];
const actorOf = req => ({ actorUserId: req.user.accountId || req.user.userId, actorEmail: req.user.email || "", actorSchoolId: req.user.schoolId || "" });

router.get(BASE, ...operator, handle("GET school-signups", async () => ({ signups: await svc.list() })));
router.post(BASE, ...operator, handle("POST school-signups", async req => ({ signup: await svc.create(req.body || {}, actorOf(req)) })));
router.post(`${BASE}/:id/approve`, ...operator, handle("approve school-signup", async req => ({ signup: await svc.approve(req.params.id, actorOf(req)) })));
router.post(`${BASE}/:id/changes`, ...operator, handle("changes school-signup", async req => ({ signup: await svc.askForChanges(req.params.id, req.body?.note) })));
router.post(`${BASE}/:id/cancel`, ...operator, handle("cancel school-signup", async req => ({ signup: await svc.cancel(req.params.id) })));

module.exports = router;
