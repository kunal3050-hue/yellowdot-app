/**
 * rateLimits.js — the ceilings that stop one caller exhausting the backend
 * ─────────────────────────────────────────────────────────────────────────────
 * Until this file existed there were none. Every route on this API is behind
 * `authenticate`, which calls `admin.auth().verifyIdToken()` — a signature
 * check against cached Google keys, and a network fetch when the cache is
 * cold. An unauthenticated flood of junk tokens therefore costs real CPU per
 * request and never reaches a single permission check. One VPS, one container,
 * no load balancer and no WAF in front of it: the backend is the only thing
 * that can say no.
 *
 * ── Keyed by IP, and why the numbers look loose ──────────────────────────────
 * A school is one building on one connection, so every member of staff shares
 * a single source address, and so does every parent on the school's wifi at
 * drop-off. A per-IP limit tuned to "one person" would lock out a whole school
 * at 8:45am — the exact moment the register, the gate and the parent feed are
 * all busiest. These limits are therefore sized for a building, not a browser,
 * and they are blunt-flood ceilings rather than per-user fairness. Per-user
 * fairness needs the key to come from the verified token, which means running
 * after `authenticate` — worth doing, but it is a different change and it
 * cannot protect the token verification itself, which is the expensive part.
 *
 * ── In-memory, deliberately ──────────────────────────────────────────────────
 * The default MemoryStore is correct here and not a shortcut: there is exactly
 * one container, so there is nothing to share counters with. If this ever runs
 * behind more than one instance, these ceilings silently multiply by the
 * instance count and a shared store becomes load bearing.
 */

const { rateLimit } = require("express-rate-limit");

/** The app's error shape, so a 429 reads like every other failure. */
function limitHandler(message) {
  return (req, res) => {
    console.warn(`[rate-limit] ${req.ip} exceeded ${req.method} ${req.originalUrl}`);
    res.status(429).json({ success: false, error: message });
  };
}

/**
 * Health and version probes. Caddy, uptime checks and the deploy recipe all
 * hit these, and a monitor that trips the limiter would be reported as the
 * backend being down.
 */
const PROBES = new Set(["/", "/api/version"]);

/**
 * Everything, as a blunt ceiling: ~6.7 requests a second sustained from one
 * address. Chosen to sit well above what a busy school generates and well
 * below what a script can.
 */
const apiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit:    2000,
  standardHeaders: true,   // RateLimit-* — tells a well-behaved client to back off
  legacyHeaders:   false,
  skip: (req) => PROBES.has(req.path),
  handler: limitHandler("Too many requests. Please slow down and try again shortly."),
});

/**
 * Endpoints that mint a credential or send mail on demand.
 *
 *   POST /api/users                         creates a Firebase Auth account
 *   POST /api/users/:userId/reset-password  mails a single-use password link
 *   POST /api/staff/:staffId/invite         creates an account and mints a link
 *
 * All three are admin-only, so this is not a brute-force guard — it is an
 * amplification guard. A stolen or careless admin session can otherwise mail an
 * unbounded number of password-setup links at a chosen address, and burn the
 * school's SMTP reputation doing it.
 *
 * 60 in fifteen minutes is enough to onboard an entire school's staff in one
 * sitting, which is the one legitimate burst these see.
 */
const credentialLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit:    60,
  standardHeaders: true,
  legacyHeaders:   false,
  handler: limitHandler("Too many account or invite requests. Try again in a few minutes."),
});

/**
 * The routes credentialLimiter covers, by method and path.
 *
 * Matched here rather than with `app.use("/api/users", …)`, which would also
 * throttle reading the user list — an admin paging through staff would be
 * spending the same budget as an admin mailing invites. Written as explicit
 * patterns so adding a fourth credential route is a visible decision and not
 * something a prefix silently picked up.
 */
const CREDENTIAL_ROUTES = [
  { method: "POST", match: (p) => p === "/api/users" },
  { method: "POST", match: (p) => /^\/api\/users\/[^/]+\/reset-password$/.test(p) },
  { method: "POST", match: (p) => /^\/api\/staff\/[^/]+\/invite$/.test(p) },
];

/** True when this request is one of the three above. Exported for its test. */
function isCredentialRoute(method, path) {
  return CREDENTIAL_ROUTES.some(r => r.method === method && r.match(path));
}

/**
 * credentialLimiter, applied only to those routes. Mounted globally so it runs
 * before `express.json()` parses a body — a flood should not buy 5 MB of
 * parsing per request on its way to being refused.
 */
function credentialGuard(req, res, next) {
  return isCredentialRoute(req.method, req.path)
    ? credentialLimiter(req, res, next)
    : next();
}

module.exports = { apiLimiter, credentialGuard, isCredentialRoute };
