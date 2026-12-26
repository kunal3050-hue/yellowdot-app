/**
 * admissionsMeta.js — labels, colours and small helpers for Admissions & Enquiries.
 * Stage, source and reason lists come from the server (GET /api/enquiries/meta);
 * these are the display pieces the server does not send.
 */
import { schoolToday } from "../../utils/schoolDate";

/** Board column edge and badge variant per stage. */
export const STAGE_STYLE = {
  new:         { edge: "var(--yd-info)",        badge: "info" },
  contacted:   { edge: "var(--yd-yellow-dark)", badge: "yellow" },
  tour_booked: { edge: "var(--yd-yellow-dark)", badge: "yellow" },
  toured:      { edge: "var(--yd-yellow-dark)", badge: "yellow" },
  form_given:  { edge: "var(--yd-yellow-dark)", badge: "warn" },
  admitted:    { edge: "var(--yd-success)",     badge: "success" },
  lost:        { edge: "var(--yd-border)",      badge: "neutral" },
};

export const ACTIVITY_LABEL = {
  created: "Enquiry logged", note: "Note", call: "Call", tour: "Visit",
  stage_change: "Stage", admitted: "Admitted",
};

export const labelOf = (list, id) => (list || []).find(x => x.id === id)?.label || id || "";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "22 Dec" (this year) or "22 Dec 2025". */
export function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  const thisYear = schoolToday().slice(0, 4) === String(y);
  return `${d} ${MONTHS[m - 1]}${thisYear ? "" : ` ${y}`}`;
}

export function fmtMonth(ym) {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : "";
}

/** "today", "tomorrow", "in 3 days", "2 days late". */
export function followUpText(e, today = schoolToday()) {
  if (!e.nextFollowUpAt) return "";
  const days = Math.round((Date.parse(`${e.nextFollowUpAt}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (days === 0) return "Follow up today";
  if (days === 1) return "Follow up tomorrow";
  if (days > 1) return `Follow up ${fmtDate(e.nextFollowUpAt)}`;
  return `Follow-up ${-days} day${days === -1 ? "" : "s"} late`;
}

/** Time since an ISO instant, for the board cards ("3 days in stage"). */
export function daysSince(iso, today = schoolToday()) {
  if (!iso) return 0;
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 86400000));
}

export const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The Add Student wizard's starting values from an enquiry. */
export function draftFromEnquiry(e) {
  const mother = e.relation === "Mother";
  return {
    studentName: e.childName || "",
    dob: e.childDob || "",
    gender: e.childGender || "",
    studentClass: e.classSought || "",
    joinDate: e.startMonth ? `${e.startMonth}-01` : "",
    ...(mother
      ? { motherName: e.parentName || "", motherWhatsapp: e.phone || "", motherEmail: e.email || "" }
      : { fatherName: e.parentName || "", fatherWhatsapp: e.phone || "", fatherEmail: e.email || "" }),
  };
}

/** The new-enquiry form's starting values, and the form values of an enquiry. */
const BLANK_ENQUIRY = {
  childName: "", childDob: "", childGender: "", classSought: "", startMonth: "",
  parentName: "", relation: "", phone: "", email: "", locality: "",
  source: "walk_in", referredBy: "", assignedTo: "", nextFollowUpAt: "", note: "",
};

export function blankEnquiry(meta) {
  return { ...BLANK_ENQUIRY, assignedTo: meta?.assignees?.some(a => a.id === meta.me) ? meta.me : "", nextFollowUpAt: addDays(schoolToday(), 1) };
}

export function fieldsOf(e) {
  return { ...BLANK_ENQUIRY, ...e, assignedTo: e.assignedTo?.id || "", note: "" };
}

export const card = {
  background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12,
  boxShadow: "var(--yd-shadow-xs)",
};
export const muted = { color: "var(--yd-text-muted)", fontSize: 13 };
export const errorBox = {
  background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)",
  borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13,
};
