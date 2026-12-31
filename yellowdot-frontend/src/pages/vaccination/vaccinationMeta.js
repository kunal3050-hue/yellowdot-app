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

/** The doses a card would show: due by today, nothing recorded (a sent-back report counts as nothing). */
export function cardDoses(vaccines) {
  return (vaccines || []).filter(v => (v.status === "due" || v.status === "overdue") && v.dueDate);
}

/** Whole days from a to b ("YYYY-MM-DD"). */
export function daysFrom(a, b) {
  if (!a || !b) return 0;
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** "by 5 weeks", "by 3 months" — how long ago a due date passed. */
export function lateBy(dueDate, today) {
  const d = daysFrom(dueDate, today);
  if (d < 14) return `by ${d} day${d === 1 ? "" : "s"}`;
  if (d < 63) return `by ${Math.round(d / 7)} weeks`;
  const m = Math.round(d / 30.4);
  return m < 24 ? `by ${m} months` : `by ${Math.round(m / 12)} years`;
}

/** "2 weeks ago", "today". */
export function agoText(date, today) {
  const d = daysFrom(date, today);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  const m = Math.round(d / 30.4);
  return m < 24 ? `${m} months ago` : `${Math.round(m / 12)} years ago`;
}

/**
 * Which list a child belongs to, most pressing first:
 * verify → overdue → due → nocard → ok (or nodob when due dates cannot be worked out).
 */
export function childState(k) {
  if (k.toVerify?.length) return "verify";
  if (!k.dob) return "nodob";
  if (k.overdue.length) return "overdue";
  if (k.dueNow.length) return "due";
  if (!k.cardEntered) return "nocard";
  return "ok";
}

/** The one-line vaccine status of a row: { text, sub, tone }. */
export function statusLine(k, today) {
  const more = (list, first) => (list.length > 1 ? ` · and ${list.length === 2 ? list[1].name : `${list.length - 1} more`}` : "") || first;
  switch (childState(k)) {
    case "verify": {
      const v = k.toVerify;
      return v.length === 1
        ? { text: `Parent says ${v[0].name} given`, sub: `on ${fmtDate(v[0].givenOn)}${v[0].hasPhoto ? " · card photo" : ""}`, tone: "info" }
        : { text: `Parent added ${v.length} doses`, sub: v.some(x => x.hasPhoto) ? "with a card photo" : "from the card", tone: "info" };
    }
    case "overdue": return { text: `${k.overdue[0].name} overdue`, sub: `${lateBy(k.overdue[0].dueDate, today)}${more(k.overdue, "")}`, tone: "late" };
    case "due":     return { text: `${k.dueNow[0].name} due`, sub: `on ${fmtDate(k.dueNow[0].dueDate)}${more(k.dueNow, "")}`, tone: "warn" };
    case "nocard":  return { text: "Card not entered", sub: "", tone: "" };
    case "nodob":   return { text: "No date of birth", sub: "Add it on the child's profile to work out due dates", tone: "" };
    default:        return { text: "Up to date", sub: k.next ? `next: ${k.next.name}, ${fmtDate(k.next.dueDate)}` : "", tone: "ok" };
  }
}

export const muted    = { color: "var(--yd-text-muted)", fontSize: 12 };
export const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
export const empty    = { textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
export const panel    = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
export const field    = { height: 34, padding: "0 10px", borderRadius: 8, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", font: "inherit", fontSize: 13, color: "var(--yd-charcoal)" };
export const th       = { textAlign: "left", fontSize: 12, fontWeight: 600, color: "var(--yd-text-muted)", padding: "8px 10px", borderBottom: "1px solid var(--yd-border)", whiteSpace: "nowrap" };
export const td       = { padding: "8px 10px", borderBottom: "1px solid var(--yd-border)", fontSize: 13, verticalAlign: "middle" };
