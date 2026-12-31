/* eslint-disable react-refresh/only-export-components -- small shared helpers for the Staff Overview */
/** overviewFormat.jsx — wording, dates and the face tile shared by the Staff Overview's parts. */

export const FIELD_LABELS = {
  centre: "Centre", role: "Role", phone: "Phone number", birthday: "Birthday",
  joiningDate: "Joining date", emergencyContact: "Emergency contact",
};
export const FIELDS = Object.keys(FIELD_LABELS);

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const firstName = name => String(name || "").trim().split(/\s+/)[0] || "";
export const errorText = (e, fallback = "Something went wrong. Please try again.") => e?.response?.data?.error || fallback;

const day = iso => new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
const fmt = (iso, options) => (iso && !Number.isNaN(day(iso).getTime()) ? new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", ...options }).format(day(iso)) : "");
export const longDate  = iso => fmt(iso, { weekday: "long", day: "numeric", month: "long" });
export const shortDate = iso => fmt(iso, { day: "numeric", month: "long" });
export const fullDate  = iso => fmt(iso, { day: "numeric", month: "long", year: "numeric" });
export const dayNumber = iso => fmt(iso, { day: "numeric" });
export const monthTag  = iso => fmt(iso, { month: "short" });
export const dateRange = (from, to) => (from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`);

/** "ydseawoods-main" → "Ydseawoods Main", as the centre switcher at the top writes it. */
export const centreName = id => String(id || "").replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase());

const COLOURS = ["#B45309", "#0E7490", "#4338CA", "#047857", "#9A3412", "#7C3AED"];
export function Face({ name, photoUrl, large = false }) {
  const cls = `so-face ${large ? "so-face--lg" : ""}`;
  if (photoUrl) return <img className={cls} src={photoUrl} alt="" />;
  const n = name || "?";
  return (
    <span className={cls} aria-hidden="true" style={{ background: COLOURS[(n.charCodeAt(0) + n.length) % COLOURS.length] }}>
      {n.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase()}
    </span>
  );
}
