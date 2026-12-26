/**
 * staffNotificationRoutes.js — the signed-in staff member's own alerts
 *
 *   GET    /api/staff-notifications               newest first (?limit, max 100)
 *   GET    /api/staff-notifications/unread-count
 *   PATCH  /api/staff-notifications/read-all
 *   PATCH  /api/staff-notifications/:id/read
 *   POST   /api/staff-notifications/fcm-token     this device gets urgent alerts as pushes
 *   DELETE /api/staff-notifications/fcm-token     ...and stops, on sign-out
 *
 * No permission key: an alert is only ever written for someone allowed to see
 * it, and the inbox is taken from the login, never from the request.
 */
const express = require("express");
const router  = express.Router();
const { authenticate, staffOnly } = require("../middleware/authMiddleware");
const svc     = require("../services/staffNotificationService");
const devices = require("../services/staffDeviceService");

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

// The device is the login's, not the school's: it is stored on accountId, the
// original profile, so the Google mirror and the password login share it. A
// platform operator has no inbox, so nothing is ever pushed to them.
const device = (fn) => handle(async (req, res, me) => {
  const { token } = req.body || {};
  if (typeof token !== "string" || !token) return res.status(400).json({ error: "token is required." });
  res.json({ success: true, stored: me ? await fn({ userId: me.userId, token }) : false });
});

router.post(`${BASE}/fcm-token`, handle(async (req, res, me) => {
  const { token } = req.body || {};
  if (typeof token !== "string" || !token) return res.status(400).json({ error: "token is required." });
  // expired: FCM has cancelled this token; the app gets a new one and tries again.
  const expired = me ? await devices.dropIfExpired({ userId: me.userId, token }) : false;
  const stored = me && !expired ? await devices.storeToken({ userId: me.userId, token }) : false;
  res.json({ success: true, stored, expired });
}));
router.delete(`${BASE}/fcm-token`, device(devices.removeToken));

module.exports = router;
