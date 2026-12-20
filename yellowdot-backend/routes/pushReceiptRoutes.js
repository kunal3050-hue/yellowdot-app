/**
 * pushReceiptRoutes.js — devices reporting a push they could not show
 * ─────────────────────────────────────────────────────────────────────
 *   POST /api/push-receipt     { id, stage, visible?, error? }
 *
 * FCM only says it accepted a push, never whether a phone showed it. When the
 * service worker (public/firebase-messaging-sw.js) or the open app
 * (services/pushDevice.js) fails to show one, it posts a receipt with the
 * push's id (the sender logs the same id) and the error.
 *
 * Failures only: a phone sends nothing for a push it showed, and the success
 * stages below are accepted without a log line, because workers already on
 * phones from before this was trimmed still send them. Nothing is stored;
 * each failure is one log line (`docker logs yd-backend | grep push-receipt`)
 * with no personal data: a random push id, a stage name and an error.
 *
 * No auth: a service worker has no session to send. It is sent as text/plain
 * with mode "no-cors", a simple request with no preflight, so the body is
 * parsed here. Input is clipped and each address is rate limited.
 */
const express = require("express");
const router  = express.Router();

const STAGES = new Set([
  "sw-push",        // the push event reached the service worker
  "sw-shown",       // the worker showed it (app closed or in background)
  "sw-failed",      // the worker could not show it
  "page-received",  // the open app got it instead of the worker
  "page-shown",     // ...and showed it
  "page-failed",    // ...and could not
]);

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 120;
const seen = new Map();   // ip → { count, since }

function allowed(ip) {
  const now = Date.now();
  const entry = seen.get(ip);
  if (!entry || now - entry.since > WINDOW_MS) {
    if (seen.size > 5000) seen.clear();   // never grows without bound
    seen.set(ip, { count: 1, since: now });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}

const clip = (v, n) => String(v ?? "").replace(/[^\w .:/@-]/g, "").slice(0, n);

router.post("/api/push-receipt", express.text({ type: "*/*", limit: "2kb" }), (req, res) => {
  if (!allowed(req.ip)) return res.status(429).end();
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { return res.status(400).end(); }
  }
  const stage = String(body?.stage || "");
  if (!STAGES.has(stage)) return res.status(400).end();
  if (!stage.endsWith("-failed")) return res.status(204).end();   // successes: not logged
  const parts = [`id=${clip(body.id, 40) || "-"}`, `stage=${stage}`];
  if (body.visible !== undefined) parts.push(`visible=${clip(body.visible, 4)}`);
  if (body.type) parts.push(`type=${clip(body.type, 40)}`);
  if (body.error) parts.push(`error="${clip(body.error, 200)}"`);
  console.log(`[push-receipt] ${parts.join(" ")}`);
  res.status(204).end();
});

module.exports = router;
