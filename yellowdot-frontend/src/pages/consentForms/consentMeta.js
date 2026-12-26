/**
 * consentMeta.js — labels and small helpers shared by the staff page and the
 * phone screen for Digital Forms & Consent.
 */
import { schoolToday } from "../../utils/schoolDate";

export const CATEGORY = {
  trip:    { label: "Trip or outing",        emoji: "🚌" },
  photo:   { label: "Photos and videos",     emoji: "📸" },
  medical: { label: "Emergency medical care", emoji: "🩺" },
  general: { label: "Permission",            emoji: "📝" },
};
export const CATEGORY_OPTIONS = Object.entries(CATEGORY).map(([value, c]) => ({ value, label: c.label }));

export const QUESTION_TYPES = [
  { value: "yes_no", label: "Yes or no" },
  { value: "text",   label: "Short answer" },
  { value: "choice", label: "Pick one" },
];

export const ANSWER = {
  agreed:   { label: "Agreed",       badge: "success" },
  declined: { label: "Declined",     badge: "danger" },
  pending:  { label: "Not answered", badge: "warn" },
};

export function fmtDay(d) {
  if (!d) return "";
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function fmtWhen(isoString) {
  if (!isoString) return "";
  return new Date(isoString).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export const audienceText = f =>
  f.appliesTo === "selected" ? (f.classNames.length ? f.classNames.join(", ") : "No classes chosen") : "Whole school";

export const isOverdue = f => f.status === "published" && !!f.dueDate && f.dueDate < schoolToday();

/** "Due 24 Dec", "Overdue since 20 Dec", "No due date". */
export function dueText(f) {
  if (!f.dueDate) return "No due date";
  return isOverdue(f) ? `Overdue since ${fmtDay(f.dueDate)}` : `Due ${fmtDay(f.dueDate)}`;
}

/** The answer to one question, as words. */
export function answerText(q, value) {
  if (!value) return "—";
  if (q.type === "yes_no") return value === "yes" ? "Yes" : "No";
  return value;
}

/** A CSV of the tracker, for the school's own records. */
export function trackerCsv(form, rows) {
  const qs = form.questions;
  const head = ["Child", "Class", "Answer", "Signed by", "Signed at", "How", ...qs.map(q => q.label)];
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = rows.map(r => [
    r.studentName, r.className, ANSWER[r.status]?.label || r.status,
    r.response?.signedName || "", r.response?.signedAt ? fmtWhen(r.response.signedAt) : "",
    !r.response ? "" : r.response.signedVia === "paper" ? `Paper slip, recorded by ${r.response.recordedByName || "staff"}` : "Parent app",
    ...qs.map(q => (r.response ? answerText(q, r.response.answers[q.id]) : "")),
  ].map(esc).join(","));
  return [head.map(esc).join(","), ...lines].join("\r\n");
}
