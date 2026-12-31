/**
 * parentMessageTemplates.js — the wording of every WhatsApp and SMS to parents
 * ─────────────────────────────────────────────────────────────────────────────
 * WhatsApp (Meta) and Indian SMS (DLT) only deliver wording approved in
 * advance, so this list is what the owner registers, word for word: see
 * docs/whatsapp-sms/SETUP.md, which a test keeps in step with this file.
 * Changing a sentence here means registering it again.
 *
 *   whatsapp   variables are {{1}}, {{2}}…; the template name is WA_PREFIX + key
 *   sms        the same text with ##var1##, ##var2##…; its MSG91 template id
 *              comes from MSG91_SMS_TEMPLATE_IDS
 *
 * `vars(p)` builds the values in order. p holds the alert's own parameters
 * (services/notificationText.js) plus `school` and `child`.
 *
 * ALERTS says which alert types go out, in which group a school switches on,
 * and which are urgent: urgent ones also go by SMS when WhatsApp has not
 * delivered within a few minutes, and are never held back by the monthly limit.
 */

const { SCHOOL_TIMEZONE } = require("../utils/schoolDate");

const WA_PREFIX   = "kueboxs_";
const WA_LANGUAGE = "en";
const WA_VAR_MAX  = 200;
const SMS_VAR_MAX = 30;   // DLT refuses a longer value

/** "2026-12-29" → "29 Dec"; anything else is shown as given. */
function day(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return String(iso || "");
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: SCHOOL_TIMEZONE }).format(new Date());

const person = v => (String(v || "").trim() && v !== "—" ? v : "Someone");

const TEMPLATES = {
  fee_bill: {
    body: "Hello from {{1}}. The fee bill for {{2}} is {{3}}, due on {{4}}. Open the KUE BOXS Care app to see it.",
    sample: ["Little Stars Preschool", "Aarav", "Rs 5,000", "31 Dec"],
    vars: p => [p.school, p.child, p.amount, p.dueDate ? day(p.dueDate) : "the date on the bill"],
  },
  fee_due: {
    body: "Reminder from {{1}}. The fee for {{2}} of {{3}} is due on {{4}}. Please ignore this if you have already paid.",
    sample: ["Little Stars Preschool", "Aarav", "Rs 5,000", "31 Dec"],
    vars: p => [p.school, p.child, p.amount, day(p.dueDate || today())],
  },
  fee_overdue: {
    body: "Reminder from {{1}}. The fee for {{2}} of {{3}} was due on {{4}}. Please pay it or contact the school.",
    sample: ["Little Stars Preschool", "Aarav", "Rs 5,000", "31 Dec"],
    vars: p => [p.school, p.child, p.amount, day(p.dueDate)],
  },
  fee_paid: {
    body: "Hello from {{1}}. The fee payment for {{2}} of {{3}} is received. Thank you. The receipt is in the KUE BOXS Care app.",
    sample: ["Little Stars Preschool", "Aarav", "Rs 5,000"],
    vars: p => [p.school, p.child, p.amount],
  },
  holiday: {
    body: "Hello from {{1}}. The school is closed on {{2}} for {{3}}. See the KUE BOXS Care app for details.",
    sample: ["Little Stars Preschool", "26 Jan", "Republic Day"],
    vars: p => [p.school, day(p.startDate), p.title || "a holiday"],
  },
  closure: {
    body: "Urgent message from {{1}}. The school will be closed on {{2}}. Reason: {{3}}. Please check the KUE BOXS Care app.",
    sample: ["Little Stars Preschool", "29 Dec", "Heavy rain"],
    vars: p => [p.school, day(p.startDate), p.title || "emergency closure"],
  },
  notice: {
    body: "Hello from {{1}}. There is a new notice for parents: {{2}}. Open the KUE BOXS Care app to read it.",
    sample: ["Little Stars Preschool", "Winter uniform from Monday"],
    vars: p => [p.school, p.title || "please check the app"],
  },
  incident: {
    body: "Important message from {{1}}. An incident involving {{2}} was recorded on {{3}}. Please open the KUE BOXS Care app or call the school now.",
    sample: ["Little Stars Preschool", "Aarav", "28 Dec"],
    vars: p => [p.school, p.child, day(p.date || today())],
  },
  pickup: {
    body: "Important message from {{1}}. {{2}} is at the gate asking to pick up {{3}}. Please open the KUE BOXS Care app now to answer.",
    sample: ["Little Stars Preschool", "Ramesh Kumar", "Aarav"],
    vars: p => [p.school, person(p.person), p.child],
  },
  event: {
    body: "Reminder from {{1}}. The event {{2}} is on {{3}}. See the KUE BOXS Care app for details.",
    sample: ["Little Stars Preschool", "Annual Day", "29 Dec"],
    vars: p => [p.school, p.title || "at school", day(p.date)],
  },
  ptm: {
    body: "Reminder from {{1}}. Your parent-teacher meeting for {{2}} is on {{3}}. See the KUE BOXS Care app for details.",
    sample: ["Little Stars Preschool", "Aarav", "29 Dec at 10:30"],
    vars: p => [p.school, p.child, `${day(p.date)}${p.time ? ` at ${p.time}` : ""}`],
  },
  consent: {
    body: "Reminder from {{1}}. The school needs your answer for {{2}} on the form {{3}}. Open the KUE BOXS Care app to answer.",
    sample: ["Little Stars Preschool", "Aarav", "Zoo trip"],
    vars: p => [p.school, p.child, p.form || "in the app"],
  },
};

const GROUPS = [
  { id: "fees",    label: "Fees",                description: "New bill, due in 3 days, due today, overdue, and payment received." },
  { id: "notices", label: "Notices and closures", description: "Announcements, circulars, holidays and emergency closures." },
  { id: "safety",  label: "Safety",              description: "Critical incidents, and someone unknown asking to pick up a child." },
  { id: "events",  label: "Events and meetings", description: "The day before an event or a booked parent meeting, and consent form reminders." },
];

/** Alert type (notificationService.TYPES) → what goes out for it. */
const ALERTS = {
  fee_invoice:        { template: "fee_bill",    group: "fees" },
  fee_reminder:       { template: "fee_due",     group: "fees" },
  fee_due_today:      { template: "fee_due",     group: "fees" },
  fee_overdue:        { template: "fee_overdue", group: "fees" },
  payment_received:   { template: "fee_paid",    group: "fees" },
  holiday_announced:  { template: "holiday",     group: "notices" },
  emergency_closure:  { template: "closure",     group: "notices", urgent: true },
  circular_published: { template: "notice",      group: "notices" },
  announcement:       { template: "notice",      group: "notices" },
  critical_incident:  { template: "incident",    group: "safety", urgent: true },
  pickup_request:     { template: "pickup",      group: "safety", urgent: true },
  event_reminder:     { template: "event",       group: "events" },
  ptm_reminder:       { template: "ptm",         group: "events" },
  consent_reminder:   { template: "consent",     group: "events" },
};

/** One line, no runs of spaces (Meta refuses both), and "Rs" for "₹" so an SMS stays cheap. */
const clean = v => String(v ?? "").replace(/₹\s*/g, "Rs ").replace(/\s+/g, " ").trim();
const clip = (v, n) => (v.length <= n ? v : `${v.slice(0, n - 2).trimEnd()}..`);

/** The values for a template, in order. Never empty: both channels refuse a blank. */
function values(key, params) {
  return TEMPLATES[key].vars(params).map(v => clip(clean(v) || "-", WA_VAR_MAX));
}

/** The sentence a parent reads, for the message list. */
const fillBody = (key, vals) => TEMPLATES[key].body.replace(/\{\{(\d+)\}\}/g, (_, n) => vals[n - 1] ?? "");

const smsBody   = key => TEMPLATES[key].body.replace(/\{\{(\d+)\}\}/g, "##var$1##");
const smsValues = vals => vals.map(v => clip(v, SMS_VAR_MAX));

module.exports = {
  TEMPLATES, GROUPS, ALERTS, WA_PREFIX, WA_LANGUAGE, SMS_VAR_MAX,
  values, fillBody, smsBody, smsValues,
};
