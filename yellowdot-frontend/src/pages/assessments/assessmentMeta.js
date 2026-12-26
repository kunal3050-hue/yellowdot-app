/**
 * assessmentMeta.js — shared by the staff page, the phone screen and the parent page.
 * Learning areas and age groups come from Lesson Plans (one list for the app).
 */
export { AREAS, AREA, AGE_GROUPS, AGE, fmtWhen } from "../lessonPlans/lessonMeta";

export const RATINGS = [
  { id: "beginning",    label: "Beginning",        short: "B", color: "#B45309", soft: "#FEF3C7" },
  { id: "developing",   label: "Developing",       short: "D", color: "#2563EB", soft: "#DBEAFE" },
  { id: "achieved",     label: "Achieved",         short: "A", color: "#15803D", soft: "#DCFCE7" },
  { id: "exceeding",    label: "Exceeding",        short: "E", color: "#7C3AED", soft: "#EDE9FE" },
  { id: "not_observed", label: "Not observed yet", short: "–", color: "#6B7280", soft: "#F3F4F6" },
];
export const RATING = Object.fromEntries(RATINGS.map(r => [r.id, r]));

export const STATUS = {
  not_started: { label: "Not started",    badge: "neutral" },
  draft:       { label: "Draft",          badge: "neutral" },
  submitted:   { label: "Waiting review", badge: "warn" },
  returned:    { label: "Sent back",      badge: "danger" },
  published:   { label: "Published",      badge: "success" },
};

export const DOMAIN_LABEL = {
  social: "Social", emotional: "Emotional", communication: "Communication", creativity: "Creativity",
  leadership: "Leadership", confidence: "Confidence", fine_motor: "Fine motor", gross_motor: "Gross motor",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-10-01" → "1 Oct 2026" */
export function fmtDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso || "")) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
/** A term as staff read it: "Term 2 · 2026-27 (Oct – Mar)" */
export const termLabel = t => (t ? `${t.label} · ${t.academicYear} (${t.months})` : "");

/** Ratings counted per rating id, for the report summary bar. */
export function ratingCounts(report) {
  const out = Object.fromEntries(RATINGS.map(r => [r.id, 0]));
  for (const s of report?.skills || []) { const r = report.ratings?.[s.id]; if (r) out[r] += 1; }
  return out;
}

export const pdfName = r => `${r.studentName || "child"} - ${r.termLabel} ${r.academicYear}.pdf`;
