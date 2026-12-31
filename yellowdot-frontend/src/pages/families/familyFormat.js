/** familyFormat.js — constants and formatters shared by the Families pages. */
export { muted } from "../reportCenter/reportUtils";

export const familyName = f => f?.guardian1Name || f?.guardian2Name || f?.fatherName || f?.motherName || "Unnamed";

export const sectionCard = {
  background: "var(--yd-surface, #fff)",
  border: "1px solid var(--yd-border)",
  borderRadius: 14,
  padding: 18,
  marginBottom: 16,
};

export const sectionTitle = { margin: 0, fontSize: 15, fontWeight: 700, color: "var(--yd-charcoal)", whiteSpace: "nowrap" };

/** A date of birth as written: YYYY-MM-DD or DD/MM/YYYY (both are stored). */
export function dobLabel(dob) {
  const v = String(dob || "").trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) {
    const d = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (d) m = [v, d[3], d[2].padStart(2, "0"), d[1].padStart(2, "0")];
  }
  if (!m) return v;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export const onDate = iso => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export const ordinal = n => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** "4y" / "8m" from a date of birth in either stored format; "" when unknown. */
export function ageShort(dob) {
  const v = String(dob || "").trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) {
    const d = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (d) m = [v, d[3], d[2], d[1]];
  }
  if (!m) return "";
  const born = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  let months = (now.getFullYear() - born.getFullYear()) * 12 + now.getMonth() - born.getMonth();
  if (now.getDate() < born.getDate()) months -= 1;
  if (months < 0) return "";
  return months < 12 ? `${months}m` : `${Math.floor(months / 12)}y`;
}

/** Last ten digits, so "+91 98765 43210" and "09876543210" match. */
export const phoneKey = v => String(v || "").replace(/\D/g, "").slice(-10);

/** The family's surname-ish label: "Mehta" from "Rohit Mehta". */
export const surname = f => {
  const n = familyName(f).trim().split(/\s+/);
  const w = n.length > 1 ? n[n.length - 1] : n[0];
  return w ? w[0].toUpperCase() + w.slice(1) : "Unnamed";
};

/** YYYY-MM-DD from either stored format; "" when unknown. Sorts eldest first. */
export function isoDob(dob) {
  const v = String(dob || "").trim();
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  return d ? `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : "";
}
