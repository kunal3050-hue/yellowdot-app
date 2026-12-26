/**
 * accountMailService.js — account email that carries a credential
 * ─────────────────────────────────────────────────────────────────────────────
 * One job: deliver a Firebase password-setup link to the person it belongs to,
 * over mail, instead of writing it somewhere other people can read.
 *
 * ── Why this file exists ─────────────────────────────────────────────────────
 * `auth.generatePasswordResetLink()` returns a URL containing a single-use
 * `oobCode`. Anyone holding that URL can set the account's password and sign in
 * as its owner, until it is used or expires. It is a credential, not a
 * notification.
 *
 * Two call sites used to `console.log` that URL in full. On this platform the
 * backend runs as a Docker container behind Caddy, so "the log" means the
 * container log on the VPS: retained, greppable, and readable by anyone with
 * shell on that host or any future log shipper pointed at it. A reset link for
 * an admin account sitting in plaintext in `docker logs` is an account-takeover
 * path that needs no password and leaves no trace of being used.
 *
 * The mail path is what the old `// TODO: send via email service` always
 * intended. The service it needed has existed since billing started mailing
 * invoices.
 *
 * ── What this inherits from mailService ──────────────────────────────────────
 * All three of its rails, and they all matter here:
 *   - it never throws, so a dead mail server cannot fail the request that
 *     created the user;
 *   - it refuses to send while pointed at the emulator, so a developer cannot
 *     mail a real colleague a real link to a fake account;
 *   - credentials for sending come only from the environment.
 *
 * It returns mailService's own result object unchanged — `{ sent, skipped,
 * reason, messageId, error }` — so a caller can tell "we mailed it", "mail is
 * off here, and this is why" and "the send failed" apart. None of those is the
 * same answer, and an endpoint that collapses them tells an admin the link went
 * out when it did not.
 */

const mail = require("./mailService");

/**
 * Mail someone a link that lets them set their own password.
 *
 * @param {object}  args
 * @param {string}  args.to     the account's own email address
 * @param {string} [args.name]  how to greet them; omitted is fine
 * @param {string}  args.link   the generatePasswordResetLink() URL
 * @param {string} [args.schoolName] appears in the subject when known
 * @returns {Promise<{sent:boolean, skipped?:boolean, reason?:string, messageId?:string, error?:string}>}
 */
async function sendPasswordSetupLink({ to, name = "", link, schoolName = "" } = {}) {
  if (!to || !link) {
    return { sent: false, skipped: true, reason: "Missing recipient or link." };
  }

  const who   = String(name || "").trim();
  const where = String(schoolName || "").trim();
  const greeting = who ? `Hello ${who},` : "Hello,";
  const subject  = where ? `Set your password for ${where}` : "Set your password";

  const text = [
    greeting,
    "",
    "Use the link below to set a password for your staff account. "
      + "It can only be used once, and it expires.",
    "",
    link,
    "",
    "If you did not expect this, you can ignore this message — "
      + "nothing changes until the link is opened.",
  ].join("\n");

  // The link is the only thing in the body worth protecting, and it is the one
  // thing the recipient has to be able to act on. No tracking redirect in
  // between: that would hand the oobCode to a third party, which is the problem
  // this file exists to solve.
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    "<p>Use the link below to set a password for your staff account."
      + " It can only be used once, and it expires.</p>",
    `<p><a href="${escapeAttr(link)}">Set my password</a></p>`,
    "<p style=\"color:#666;font-size:13px\">If you did not expect this, you can"
      + " ignore this message — nothing changes until the link is opened.</p>",
  ].join("\n");

  return mail.sendMail({ to, subject, text, html });
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Same, plus the quote that would end the href. */
function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

module.exports = { sendPasswordSetupLink };
