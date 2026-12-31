/**
 * platformHealthRoutes.js — is KUE BOXS up, and what is broken
 *
 * Public:
 *   GET  /api/health                         — 200 up, 503 when the database does not answer
 *   POST /api/client-errors                  — a screen broke on someone's device
 *
 * Operators (super_admin / developer), for /platform/health:
 *   GET  /api/platform/health                — problems and outages
 *   POST /api/platform/health/:id/fixed
 *   POST /api/platform/health/test-alert     — rings the caller's own devices
 *
 * /api/client-errors has no login because a screen can break before anyone
 * signs in. It is sent as text/plain, a simple request with no preflight, so
 * the body is parsed here. Input is clipped and cleaned, each address is
 * limited, and errorMonitor.js caps how many different ones it will keep.
 */
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { authenticate, authorize } = require("../middleware/authMiddleware");
const monitor = require("../services/errorMonitor");
const downtime = require("../services/downtimeMonitor");
const staffNotif = require("../services/staffNotificationService");

const router = express.Router();

router.get("/api/health", async (req, res) => {
  const { ok, ...state } = await downtime.health();
  res.set("Cache-Control", "no-store").status(ok ? 200 : 503).json(state);
});

// Sized for a school: everyone on its wifi shares one address.
const reportLimit = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: false, legacyHeaders: false,
  handler: (req, res) => res.status(429).end(),
});

router.post("/api/client-errors", reportLimit, express.text({ type: "*/*", limit: "8kb" }), (req, res) => {
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { return res.status(400).end(); }
  }
  if (typeof body?.message !== "string" || !body.message.trim()) return res.status(400).end();
  const text = v => (typeof v === "string" ? v : "");
  monitor.record({
    source: "app", where: monitor.cleanPath(monitor.clean(text(body.page), 200)),
    message: body.message.slice(0, 1000), stack: text(body.stack).slice(0, 4000),
    device: req.get("user-agent") || "",
  });
  res.status(204).end();
});

const BASE = "/api/platform/health";
const operator = [authenticate, authorize("super_admin", "developer")];

const handle = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    console.error("[platform-health]", e.message);
    res.status(500).json({ error: "Could not complete the request. Please try again." });
  }
};

router.get(BASE, ...operator, handle(async (req, res) => {
  const [problems, outages] = await Promise.all([monitor.list(), downtime.listOutages()]);
  res.json({ problems, outages, recording: monitor.shouldRun() });
}));

router.post(`${BASE}/test-alert`, ...operator, handle(async (req, res) => {
  const told = await staffNotif.platformAlert({
    title: "Test alert", message: "Alerts from KUE BOXS reach this device.", deepLink: "/platform/health",
    only: req.user.accountId || req.user.userId,
  });
  res.json({ sent: told.length > 0 });
}));

router.post(`${BASE}/:id/fixed`, ...operator, handle(async (req, res) => {
  if (!/^[0-9a-f]{20}$/.test(req.params.id) || !(await monitor.markFixed(req.params.id))) {
    return res.status(404).json({ error: "That problem is no longer listed." });
  }
  res.json({ ok: true });
}));

module.exports = router;
