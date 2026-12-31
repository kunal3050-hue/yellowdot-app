/**
 * mailService.js — the one place this product sends email from
 * ─────────────────────────────────────────────────────────────────────────────
 * SMTP over nodemailer, configured entirely from the environment. Nothing here
 * knows what it is sending; callers hand it a subject, a body and attachments.
 *
 * ── Why SMTP and not a provider SDK ──────────────────────────────────────────
 * SMTP is what every provider speaks, so the choice of provider stays a
 * matter of environment variables and leaves no vendor coupling in the code.
 * A provider API can replace `_transport()` later without any caller
 * changing: everything above this file speaks in subjects and bodies.
 *
 * ── One sender, many tenants ─────────────────────────────────────────────────
 * `MAIL_FROM` is the platform's own address and is the same for every school:
 * one domain to authenticate, and no school handing over mailbox credentials.
 * Replies belong elsewhere, so callers pass a per-message `replyTo` (and Cc)
 * naming the school the mail is about — `MAIL_REPLY_TO` is only the fallback
 * when a caller gives none. See billingMailService for the reasoning.
 *
 * ── Three rails that matter more than the sending ────────────────────────────
 *   1. **It never throws.** Every call returns a result object. A mail server
 *      that is down, misconfigured or slow must not fail the invoice that was
 *      just raised or the payment that was just recorded — the money record is
 *      the product, the mail is a courtesy on top of it.
 *   2. **It refuses to send against the emulator.** A developer with real SMTP
 *      credentials in `.env` running `seedEmulator` would otherwise mail real
 *      parents about fake invoices. `FIRESTORE_EMULATOR_HOST` being set is
 *      treated as proof this is not production, and sending is skipped.
 *   3. **Credentials only ever come from the environment.** This repository is
 *      public. No host, user, password or from-address is defaulted to a real
 *      value anywhere in tracked code.
 */

const CONFIG_KEYS = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"];

let _transportCache = null;
let _warnedUnconfigured = false;

/** Trimmed env var, or "" — treats whitespace-only as absent. */
function env(key) {
  return String(process.env[key] || "").trim();
}

/**
 * Whether a real send is possible. Deliberately checks the from-address too:
 * nodemailer will happily connect without one and then be rejected by the
 * server, which is a far more confusing failure than refusing up front.
 */
function isConfigured() {
  return CONFIG_KEYS.every(k => env(k) !== "");
}

/** True when this process is pointed at the Firestore emulator. */
function isEmulator() {
  return env("FIRESTORE_EMULATOR_HOST") !== "";
}

/**
 * Why a send would be skipped, or "" when it would go ahead. Exported so a
 * caller — or an admin screen — can explain the silence instead of guessing.
 */
function unavailableReason() {
  if (env("MAIL_DISABLED") === "1") return "MAIL_DISABLED=1 is set.";
  if (isEmulator()) {
    return "Pointed at the Firestore emulator, so mail is never sent from here.";
  }
  if (!isConfigured()) {
    const missing = CONFIG_KEYS.filter(k => env(k) === "");
    return `Mail is not configured — missing ${missing.join(", ")}.`;
  }
  return "";
}

function _transport() {
  if (_transportCache) return _transportCache;

  // Required lazily so a deployment that never sends mail does not pay for the
  // dependency at boot, and so this module can be required in tests that have
  // no intention of sending anything.
  const nodemailer = require("nodemailer");

  const port = Number(env("SMTP_PORT")) || 587;

  _transportCache = nodemailer.createTransport({
    host: env("SMTP_HOST"),
    port,
    // 465 is implicit TLS; 587 upgrades with STARTTLS. Taking the default from
    // the port is what every mail host documents, and SMTP_SECURE overrides it
    // for the hosts that do not follow the convention.
    secure: env("SMTP_SECURE") ? env("SMTP_SECURE") === "true" : port === 465,
    auth: { user: env("SMTP_USER"), pass: env("SMTP_PASS") },
    // A parent's invoice is not worth holding a request open for. The queue
    // above this retries, so failing fast is cheaper than hanging.
    connectionTimeout: 10000,
    greetingTimeout:   10000,
    socketTimeout:     20000,
  });

  return _transportCache;
}

/** Drop the cached transport, so the next send re-reads the environment. */
function reset() {
  _transportCache = null;
  _warnedUnconfigured = false;
}

/**
 * Send one message.
 *
 * Returns `{ sent, skipped, reason, messageId, error }` and never throws —
 * see rail 1 above. `to` may be a string or an array; empty means nothing is
 * attempted, which is not an error (a student with no parent email on file is
 * a data gap for staff to fix, not a failure of the billing run).
 */
async function sendMail({
  to, cc, replyTo, subject, text, html, attachments = [],
} = {}) {
  const clean = (v) => (Array.isArray(v) ? v : [v])
    .map(a => String(a || "").trim())
    .filter(a => a && !/\.demo$/i.test(a));     // made-up people in sample schools

  const recipients = clean(to);
  const copied     = clean(cc);

  if (recipients.length === 0) {
    return { sent: false, skipped: true, reason: "No recipient address." };
  }

  const blocked = unavailableReason();
  if (blocked) {
    // Warn once per process, not once per invoice: a monthly run would
    // otherwise print the same line five hundred times.
    if (!_warnedUnconfigured) {
      console.warn(`[mail] not sending — ${blocked}`);
      _warnedUnconfigured = true;
    }
    console.log(
      `[mail] would send "${subject}" to ${recipients.length} recipient(s)`
      + `${copied.length ? ` cc ${copied.length}` : ""}`,
    );
    return { sent: false, skipped: true, reason: blocked };
  }

  const message = {
    from: env("MAIL_FROM"),
    to: recipients.join(", "),
    subject: String(subject || "").slice(0, 200),
    text: text || "",
    ...(copied.length ? { cc: copied.join(", ") } : {}),
    ...(html ? { html } : {}),
    ...(attachments.length ? { attachments } : {}),
  };

  // Per-message first. The envelope sender is the platform's own address and
  // is the same for every tenant, but a reply belongs to the school the mail
  // is about — see billingMailService for why that matters.
  const reply = String(replyTo || "").trim() || env("MAIL_REPLY_TO");
  if (reply) message.replyTo = reply;

  try {
    const info = await _transport().sendMail(message);
    return { sent: true, skipped: false, messageId: info?.messageId || "" };
  } catch (err) {
    // Logged with the subject rather than the body: a body can carry a
    // family's name and what they owe, and this lands in container logs.
    console.error(`[mail] send failed for "${message.subject}": ${err.message}`);
    return { sent: false, skipped: false, error: err.message };
  }
}

module.exports = {
  sendMail,
  isConfigured,
  isEmulator,
  unavailableReason,
  reset,
};
