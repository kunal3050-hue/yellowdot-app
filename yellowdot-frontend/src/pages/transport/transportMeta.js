/**
 * transportMeta.js — words, colours and small helpers shared by the staff
 * Transport page, the phone trip screen and the parent's van page.
 */

export const DIRECTIONS = [
  { id: "to_school", label: "To school", emoji: "🏫" },
  { id: "to_home",   label: "To home",   emoji: "🏠" },
];
export const DIRECTION = Object.fromEntries(DIRECTIONS.map(d => [d.id, d]));

export const RIDER = {
  waiting: { label: "Waiting", color: "var(--yd-text-muted)" },
  boarded: { label: "On the van", color: "var(--yd-info, #2563eb)" },
  dropped: { label: "Dropped", color: "var(--yd-success)" },
  absent:  { label: "Not travelling", color: "var(--yd-danger)" },
};

/** "7:42 am" in the school's time zone. */
export function fmtClock(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}

/** "12 s ago", "3 min ago" — how old a position is. */
export function ago(iso, now = Date.now()) {
  if (!iso) return "";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return fmtClock(iso);
}

/** The route's riders grouped under their stops, in stop order. */
export function ridersByStop(stops, riders) {
  const groups = stops.map((s, i) => ({ stop: s, order: i + 1, riders: riders.filter(r => r.stopId === s.id) }));
  const orphans = riders.filter(r => !stops.some(s => s.id === r.stopId));
  if (orphans.length) groups.push({ stop: { id: "", name: "No stop" }, order: "", riders: orphans });
  return groups.filter(g => g.riders.length);
}

/** "19.0365, 73.0145" → { lat, lng }, or null. */
export function parseLatLng(text) {
  const m = String(text || "").trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export const fmtLatLng = p => (p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : "");

/** A local "YYYY-MM-DD" at the school. */
export const schoolToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
