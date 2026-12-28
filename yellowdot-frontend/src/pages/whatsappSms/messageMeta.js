/** messageMeta.js — how each delivery state and alert type reads on screen. */
export const STATUS = {
  queued:        { label: "Waiting to send",        variant: "neutral", filter: "waiting" },
  sending:       { label: "Sending",                variant: "neutral", filter: "waiting" },
  sent:          { label: "Sent on WhatsApp",       variant: "info",    filter: "waiting" },
  delivered:     { label: "Delivered on WhatsApp",  variant: "success", filter: "delivered" },
  read:          { label: "Read on WhatsApp",       variant: "success", filter: "delivered" },
  sms_sent:      { label: "Sent by SMS",            variant: "info",    filter: "waiting" },
  sms_delivered: { label: "Delivered by SMS",       variant: "success", filter: "delivered" },
  failed:        { label: "Not delivered",          variant: "danger",  filter: "problem" },
  not_sent:      { label: "Not sent",               variant: "warn",    filter: "problem" },
};
export const statusOf = s => STATUS[s] || { label: s, variant: "neutral", filter: "waiting" };

export const FILTERS = [
  { id: "all",       label: "All" },
  { id: "delivered", label: "Delivered" },
  { id: "waiting",   label: "On the way" },
  { id: "problem",   label: "Problems" },
];

const TYPE_LABEL = {
  fee_invoice: "New bill", fee_reminder: "Fee due soon", fee_due_today: "Fee due today", fee_overdue: "Fee overdue",
  payment_received: "Payment received", holiday_announced: "Holiday", emergency_closure: "Emergency closure",
  circular_published: "Circular", announcement: "Announcement", critical_incident: "Critical incident",
  pickup_request: "Pickup request", event_reminder: "Event tomorrow", ptm_reminder: "Parent meeting tomorrow",
  consent_reminder: "Consent reminder", test: "Test message",
};
export const typeLabel = t => TYPE_LABEL[t] || t;

export const fmtTime = iso => new Date(iso).toLocaleString("en-IN", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});
