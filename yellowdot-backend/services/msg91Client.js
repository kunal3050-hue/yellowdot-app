/**
 * msg91Client.js — the only file that talks to MSG91 (WhatsApp and SMS)
 * ─────────────────────────────────────────────────────────────────────────────
 * API: https://docs.msg91.com/whatsapp/template-bulk and /sms/send-sms.
 * Both answer "accepted" with a request id; whether the message arrived comes
 * later by webhook (routes/parentMessageRoutes.js), matched by that id.
 *
 * One KUE BOXS account serves every school, so all of it is configured from
 * the environment and nothing is ever defaulted to a real value:
 *
 *   MSG91_AUTHKEY             the account's key
 *   MSG91_WHATSAPP_NUMBER     the sending number with country code, digits only
 *   MSG91_SMS_TEMPLATE_IDS    fee_bill:64af…,fee_due:64b0…  (parentMessageTemplates keys)
 *   MSG91_WEBHOOK_SECRET      sent back by MSG91 in the X-Webhook-Secret header
 *   PARENT_MESSAGES_DISABLED  1 stops all sending
 *
 * Like mailService: never throws, and never sends from the emulator, so sample
 * data cannot message real parents.
 */

const WA_URL  = "https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/";
const SMS_URL = "https://control.msg91.com/api/v5/flow";
const TIMEOUT_MS = 15000;

const env = key => String(process.env[key] || "").trim();

// Replaced by tests, which must never reach MSG91.
let http = (...args) => fetch(...args);
function setHttpForTests(fn) { http = fn || ((...args) => fetch(...args)); }

function smsTemplateIds() {
  return Object.fromEntries(env("MSG91_SMS_TEMPLATE_IDS").split(",")
    .map(pair => pair.split(":").map(s => s.trim()))
    .filter(([key, id]) => key && id));
}

/** Why nothing can be sent at all, or "". */
function unavailableReason() {
  if (env("PARENT_MESSAGES_DISABLED") === "1") return "Sending is switched off on the server.";
  if (env("FIRESTORE_EMULATOR_HOST")) return "This is a test system, so messages are never really sent.";
  if (!env("MSG91_AUTHKEY")) return "The MSG91 account is not connected yet.";
  return "";
}

/** What is connected, for the settings screen. Never includes a value. */
function status() {
  const reason = unavailableReason();
  return {
    ready:    !reason,
    reason,
    whatsapp: Boolean(env("MSG91_AUTHKEY") && env("MSG91_WHATSAPP_NUMBER")),
    smsTemplates: env("MSG91_AUTHKEY") ? Object.keys(smsTemplateIds()) : [],
    reports:  Boolean(env("MSG91_WEBHOOK_SECRET")),
  };
}

/** { ok, requestId } | { ok: false, error, retry } — retry when trying again could work. */
async function post(url, body, idOf) {
  let res, data;
  try {
    res = await http(url, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", authkey: env("MSG91_AUTHKEY") },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await res.json().catch(() => ({}));
  } catch (err) {
    return { ok: false, retry: true, error: `MSG91 could not be reached (${err.name || "error"}).` };
  }
  const requestId = res.ok ? idOf(data) : "";
  if (requestId) return { ok: true, requestId };
  const said = data?.errors ?? data?.error ?? data?.message ?? "";
  const text = (typeof said === "string" ? said : JSON.stringify(said)).slice(0, 200);
  return { ok: false, retry: res.status >= 500 || res.status === 429, error: `MSG91 refused it (${res.status})${text ? `: ${text}` : ""}` };
}

async function sendWhatsApp({ to, template, language, values }) {
  const off = unavailableReason();
  if (off) return { ok: false, off: true, error: off };
  if (!env("MSG91_WHATSAPP_NUMBER")) return { ok: false, error: "WhatsApp is not connected yet." };
  return post(WA_URL, {
    integrated_number: env("MSG91_WHATSAPP_NUMBER"),
    content_type: "template",
    payload: {
      messaging_product: "whatsapp",
      type: "template",
      template: {
        name: template,
        language: { code: language, policy: "deterministic" },
        to_and_components: [{
          to: [to],
          components: Object.fromEntries(values.map((value, i) => [`body_${i + 1}`, { type: "text", value }])),
        }],
      },
    },
  }, d => (d?.status === "success" && !d.hasError ? String(d.request_id || "") : ""));
}

async function sendSms({ to, key, values, ref }) {
  const off = unavailableReason();
  if (off) return { ok: false, off: true, error: off };
  const templateId = smsTemplateIds()[key];
  if (!templateId) return { ok: false, error: "SMS wording is not registered yet for this message." };
  return post(SMS_URL, {
    template_id: templateId,
    short_url: "0",
    recipients: [{
      mobiles: to,
      ...Object.fromEntries(values.map((value, i) => [`var${i + 1}`, value])),
      CRQID: ref,
    }],
  }, d => (d?.type === "success" ? String(d.message || "") : ""));
}

module.exports = { sendWhatsApp, sendSms, status, unavailableReason, setHttpForTests };
