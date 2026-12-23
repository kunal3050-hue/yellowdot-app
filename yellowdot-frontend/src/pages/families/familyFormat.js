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
