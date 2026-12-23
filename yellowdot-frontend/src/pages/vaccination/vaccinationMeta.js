/**
 * vaccinationMeta.js — words and small helpers shared by the Vaccination &
 * growth staff screens (desktop page, child drawer, phone screen).
 */

/** Dose status → label and Badge variant. */
export const DOSE_STATUS = {
  verified: { label: "Verified",        variant: "success" },
  reported: { label: "To verify",       variant: "info" },
  declined: { label: "Skipped",         variant: "neutral" },
  due:      { label: "Due now",         variant: "warn" },
  overdue:  { label: "Overdue",         variant: "danger" },
  upcoming: { label: "Upcoming",        variant: "neutral" },
  unknown:  { label: "No date of birth", variant: "neutral" },
};

export const FLAG_LABEL = { low: "Below 3rd percentile", high: "Above 97th percentile" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-03-05" → "5 Mar 2026". */
export function fmtDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Age from date of birth, as "2 y 4 m" or "7 m". */
export function fmtAge(dob, today) {
  if (!dob || !today) return "—";
  const [y1, m1, d1] = dob.split("-").map(Number);
  const [y2, m2, d2] = today.split("-").map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  if (months < 0) return "—";
  const y = Math.floor(months / 12);
  months -= y * 12;
  return y ? `${y} y ${months} m` : `${months} m`;
}

/** Group doses by their age label, keeping order. */
export function byGroup(vaccines) {
  const out = [];
  for (const v of vaccines || []) {
    const last = out[out.length - 1];
    if (last && last.group === v.group) last.doses.push(v);
    else out.push({ group: v.group, doses: [v] });
  }
  return out;
}

export const muted    = { color: "var(--yd-text-muted)", fontSize: 12 };
export const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
export const empty    = { textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
export const panel    = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
export const field    = { height: 34, padding: "0 10px", borderRadius: 8, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", font: "inherit", fontSize: 13, color: "var(--yd-charcoal)" };
export const th       = { textAlign: "left", fontSize: 12, fontWeight: 600, color: "var(--yd-text-muted)", padding: "8px 10px", borderBottom: "1px solid var(--yd-border)", whiteSpace: "nowrap" };
export const td       = { padding: "8px 10px", borderBottom: "1px solid var(--yd-border)", fontSize: 13, verticalAlign: "middle" };
