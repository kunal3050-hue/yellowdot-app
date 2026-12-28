/**
 * parentMessageRoutes.js — WhatsApp & SMS to parents
 * ──────────────────────────────────────────────────────────────────
 * Staff (the "whatsapp-sms" page: admin, center_owner; center_admin views):
 *   GET    /api/parent-messages/meta          — settings, what is connected, this month's count
 *   GET    /api/parent-messages?to=           — the 7 days ending on `to`, newest first
 *   GET    /api/parent-messages/missing       — children with no usable parent number
 *   PUT    /api/parent-messages/settings      — { enabled, groups }            (edit)
 *   POST   /api/parent-messages/test          — { phone }: one real message    (edit)
 *   GET    /api/parent-messages/stops         — numbers this school does not message
 *   POST   /api/parent-messages/stops         — { phone }                      (edit)
 *   DELETE /api/parent-messages/stops/:phone                                   (edit)
 *
 * MSG91 (no login; the shared secret in X-Webhook-Secret, refused when unset):
 *   POST   /api/msg91/whatsapp   delivery reports { requestId, eventName, reason }
 *   POST   /api/msg91/sms        delivery reports { requestId, status, eventName, failureReason }
 *   POST   /api/msg91/inbound    replies          { customerNumber, text, button }
 *
 * MSG91 waits 5 seconds and never retries, so each is answered first and
 * handled after. A report can also beat our own write of the request id, so an
 * unknown one is looked up again after a moment.
 */
const crypto  = require("crypto");
const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const { schoolToday } = require("../utils/schoolDate");
const svc   = require("../services/parentMessageService");
const msg91 = require("../services/msg91Client");
const { GROUPS } = require("../services/parentMessageTemplates");

// ── MSG91 ────────────────────────────────────────────────────────────────────

const RETRY_AFTER_MS = [2000, 10000];

function fromMsg91(req, res, next) {
  const want = String(process.env.MSG91_WEBHOOK_SECRET || "").trim();
  const got  = String(req.get("x-webhook-secret") || "");
  const hash = s => crypto.createHash("sha256").update(s).digest();
  if (!want || !crypto.timingSafeEqual(hash(want), hash(got))) return res.status(401).end();
  next();
}

const str = v => (typeof v === "string" || typeof v === "number" ? String(v) : "");
const rows = body => (Array.isArray(body) ? body : [body]).filter(r => r && typeof r === "object").slice(0, 500);

async function report(handle, args) {
  if (!args.requestId) return;
  for (const wait of [0, ...RETRY_AFTER_MS]) {
    if (wait) await new Promise(r => { setTimeout(r, wait).unref?.(); });
    if (await handle(args)) return;
  }
}

/** A quick-reply button arrives as a JSON string: {"payload":"Stop","text":"Stop"}. */
function replyText(r) {
  if (str(r.text)) return str(r.text);
  try { const b = typeof r.button === "string" ? JSON.parse(r.button) : r.button; return str(b?.text); }
  catch { return ""; }
}

const hook = fn => (req, res) => {
  res.status(200).json({ ok: true });
  for (const r of rows(req.body)) {
    Promise.resolve().then(() => fn(r)).catch(err => console.error(`[msg91] ${req.path}: ${err.message}`));
  }
};

router.post("/api/msg91/whatsapp", fromMsg91, hook(r => report(svc.whatsappReport, {
  requestId: str(r.requestId), event: str(r.eventName) || str(r.status), reason: str(r.reason),
})));
router.post("/api/msg91/sms", fromMsg91, hook(r => report(svc.smsReport, {
  requestId: str(r.requestId), status: str(r.status), event: str(r.eventName) || str(r.event), reason: str(r.failureReason),
})));
router.post("/api/msg91/inbound", fromMsg91, hook(r => svc.inbound({ phone: str(r.customerNumber), text: replyText(r) })));

// ── Staff ────────────────────────────────────────────────────────────────────

router.use("/api/parent-messages", authenticate, blockUnknown, staffOnly, authorizeRoute("whatsapp-sms"));

const canEdit = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true
  || req.user.roleMatrix?.whatsapp_sms?.edit === true;
const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });

const handle = (fn, { edit = false } = {}) => async (req, res) => {
  try {
    if (edit && !canEdit(req)) throw new svc.ParentMessageError("Your role cannot change WhatsApp & SMS.", 403, "FORBIDDEN");
    res.json(await fn(req));
  } catch (e) {
    if (e?.name === "ParentMessageError") return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    console.error(`[parent-messages] ${req.method} ${req.path}: ${e?.message}`);
    res.status(500).json({ success: false, error: "Could not complete the request." });
  }
};
const EDIT = { edit: true };

router.get("/api/parent-messages/meta", handle(async req => ({
  settings:   await svc.getSettings(req.user.schoolId),
  groups:     GROUPS,
  connection: msg91.status(),
  usage:      await svc.getUsage(req.user.schoolId, schoolToday().slice(0, 7)),
  canEdit:    canEdit(req),
})));
router.get("/api/parent-messages", handle(req => svc.list(req.user.schoolId, { to: str(req.query.to) })));
router.get("/api/parent-messages/missing", handle(req => svc.missingNumbers(req.user.schoolId)));
router.put("/api/parent-messages/settings", handle(async req => ({
  settings: await svc.saveSettings(req.user.schoolId, req.body || {}, actorOf(req)),
}), EDIT));
router.post("/api/parent-messages/test", handle(async req => ({
  message: await svc.sendTest(req.user.schoolId, str(req.body?.phone), actorOf(req)),
}), EDIT));
router.get("/api/parent-messages/stops", handle(async req => ({ stops: await svc.listStops(req.user.schoolId) })));
router.post("/api/parent-messages/stops", handle(req => svc.addStop(req.user.schoolId, str(req.body?.phone), actorOf(req)), EDIT));
router.delete("/api/parent-messages/stops/:phone", handle(async req => {
  await svc.removeStop(req.user.schoolId, req.params.phone);
  return { success: true };
}, EDIT));

module.exports = router;
