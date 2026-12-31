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

// ── Redesign helpers (the list rows, the family panel's Next box) ──────

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const OPEN_FLOW = ["new", "contacted", "tour_booked", "toured", "form_given"];

/** "today", "tomorrow", "Sat 2 Jan" (within a week ahead), else "2 Jan". */
export function dayText(iso, today = schoolToday()) {
  if (!iso) return "";
  const days = daysBetween(today, iso);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  // Within about six months the year goes without saying, even across New Year.
  const short = Math.abs(days) < 180 ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : fmtDate(iso);
  return days > 1 && days < 7 ? `${DAY_NAMES[d.getUTCDay()]} ${short}` : short;
}

export function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`)) / 86400000);
}

/** "18 mths", "3 yrs"; "" without a date of birth. */
export function ageText(dob, today = schoolToday()) {
  if (!dob) return "";
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  const months = (ty - y) * 12 + (tm - m) - (td < d ? 1 : 0);
  if (months < 0) return "";
  if (months < 24) return `${months} mth${months === 1 ? "" : "s"}`;
  return `${Math.floor(months / 12)} yrs`;
}

/** Initials and a steady colour for a name (the round faces in the list). */
const FACE = ["#B45309", "#0E7490", "#4338CA", "#047857", "#9A3412", "#7C3AED"];
export function faceOf(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] || "?").slice(0, 2)).toUpperCase();
  const sum = [...name].reduce((n, c) => n + c.charCodeAt(0), 0);
  return { initials, color: FACE[sum % FACE.length] };
}

/** wa.me link for an Indian mobile, or "" when the number is too short. */
export function whatsappLink(phone = "") {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

/**
 * What to do next with a family, for the list row and the Next box.
 * tone: late (red) · due (amber) · calm (grey).
 * action.kind: call (open the family to log it) · tour (ask the tour date) ·
 * move (straight to action.stage, call back in 2 days) · admit.
 */
export function nextStep(e, today = schoolToday()) {
  const f = e.nextFollowUpAt;
  const late = f && f < today;
  const dueToday = f === today;
  const tone = late ? "late" : dueToday ? "due" : "calm";
  const callBack = !f ? "No call-back date set"
    : late ? `Call was due ${dayText(f, today)}`
    : dueToday ? "Call back today" : `Call back ${dayText(f, today)}`;
  switch (e.stage) {
    case "new":
      return { title: "First call", sub: f ? callBack : `Enquired ${dayText(e.createdAt, today)}`, tone: f ? tone : "due", action: { kind: "call", label: "Call" } };
    case "contacted":
      return { title: "Book a school tour", sub: callBack, tone, action: { kind: "tour", label: "Book tour" } };
    case "tour_booked":
      return {
        title: f ? (late ? `Tour was ${dayText(f, today)}` : `Tour ${dayText(f, today)}`) : "Tour booked",
        sub: late ? "Did they come? Mark it toured" : f ? "Mark toured once they visit" : "No tour date set",
        tone, action: { kind: "move", stage: "toured", label: "Toured" },
      };
    case "toured":
      return { title: "Give the admission form", sub: callBack, tone, action: { kind: "move", stage: "form_given", label: "Form given" } };
    case "form_given":
      return { title: "Ready to admit", sub: callBack, tone, action: { kind: "admit", label: "Admit" } };
    case "admitted":
      return { title: e.studentId ? `Student ${e.studentId}` : "Admitted", sub: `Admitted ${dayText(e.admittedAt, today)}`, tone: "calm", action: null };
    default:
      return { title: "Lost", sub: e.lostAt ? `Closed ${dayText(e.lostAt, today)}` : "", tone: "calm", action: null };
  }
}

/** Most urgent first: late, due today, then by call-back date; none last. */
export function byUrgency(a, b) {
  const rank = e => (e.followUp === "overdue" ? 0 : e.followUp === "today" || (e.stage === "new" && !e.nextFollowUpAt) ? 1 : e.nextFollowUpAt ? 2 : 3);
  return rank(a) - rank(b) || (a.nextFollowUpAt || "9").localeCompare(b.nextFollowUpAt || "9") || (b.createdAt || "").localeCompare(a.createdAt || "");
}
