/**
 * staffNotificationRoutes.js — the signed-in staff member's own alerts
 *
 *   GET    /api/staff-notifications               newest first (?limit, max 100)
 *   GET    /api/staff-notifications/unread-count
 *   PATCH  /api/staff-notifications/read-all
 *   PATCH  /api/staff-notifications/:id/read
 *
 * No permission key: an alert is only ever written for someone allowed to see
 * it, and the inbox is taken from the login, never from the request.
 */
const express = require("express");
const router  = express.Router();
const { authenticate, staffOnly } = require("../middleware/authMiddleware");
const svc     = require("../services/staffNotificationService");

const BASE = "/api/staff-notifications";
router.use(BASE, authenticate, staffOnly);

/** null for a platform operator, who belongs to no school and has no inbox. */
const inbox = req => req.user.schoolId
  ? { schoolId: req.user.schoolId, userId: req.user.accountId || req.user.userId }
  : null;

const handle = (fn) => async (req, res) => {
  try { await fn(req, res, inbox(req)); }
  catch (e) {
    console.error(`[${req.method} ${req.path}]`, e.message);
    res.status(500).json({ error: "Could not load notifications." });
  }
};

router.get(BASE, handle(async (req, res, me) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  res.json({ notifications: me ? await svc.list({ ...me, limit }) : [] });
}));

router.get(`${BASE}/unread-count`, handle(async (req, res, me) => {
  res.json({ count: me ? await svc.unreadCount(me) : 0 });
}));

router.patch(`${BASE}/read-all`, handle(async (req, res, me) => {
  res.json({ updated: me ? await svc.markAllRead(me) : 0 });
}));

router.patch(`${BASE}/:id/read`, handle(async (req, res, me) => {
  if (!me || !(await svc.markRead({ ...me, id: req.params.id }))) {
    return res.status(404).json({ error: "Notification not found." });
  }
  res.json({ id: req.params.id, read: true });
}));

module.exports = router;
