/**
 * hiringMeta.js — labels, colours and small helpers for Staff Hiring.
 * Stage, source and reason lists come from GET /api/hiring/meta.
 */
export { labelOf, fmtDate, daysSince } from "../admissions/admissionsMeta";
export { fmtTime } from "../staffChecklists/checklistMeta";

export const STAGE_STYLE = {
  new:         { edge: "var(--yd-info)",        badge: "info" },
  shortlisted: { edge: "var(--yd-yellow-dark)", badge: "yellow" },
  interview:   { edge: "var(--yd-yellow-dark)", badge: "yellow" },
  offered:     { edge: "var(--yd-yellow-dark)", badge: "warn" },
  hired:       { edge: "var(--yd-success)",     badge: "success" },
  rejected:    { edge: "var(--yd-border)",      badge: "neutral" },
};

export const RESULT_BADGE = { pending: "neutral", yes: "success", maybe: "warn", no: "danger", no_show: "danger" };

export const applyLink = openingId => `${window.location.origin}/jobs/${openingId}`;

/** What an applicant brings to the Add Employee form. */
export function employeeFromApplicant(a, opening) {
  const [firstName, ...rest] = a.name.split(" ");
  return {
    firstName, lastName: rest.join(" "), mobile: a.phone, email: a.email, city: a.city, qualification: a.qualification,
    ...(opening ? { designationId: opening.designationId, designationName: opening.designationName, employmentType: opening.employmentType } : {}),
  };
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const muted    = { color: "var(--yd-text-muted)", fontSize: 13 };
export const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
export const empty    = { textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
export const panel    = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: "12px 14px", background: "var(--yd-surface)" };
export const toolbar  = { display: "flex", alignItems: "flex-end", gap: 12, margin: "14px 0", flexWrap: "wrap" };
export const grid2    = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 };
export const area     = { resize: "vertical", height: "auto", width: "100%" };
