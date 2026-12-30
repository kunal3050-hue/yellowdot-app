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

// ── The live board ───────────────────────────────────────────────────────────

/** One colour per route, in the order routes are listed. */
export const ROUTE_COLORS = ["#2563EB", "#DB2777", "#059669", "#D97706", "#7C3AED", "#0891B2", "#DC2626", "#4D7C0F"];
export const routeColor = i => ROUTE_COLORS[((i % ROUTE_COLORS.length) + ROUTE_COLORS.length) % ROUTE_COLORS.length];

const hasPoint = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/** Metres between two { lat, lng }, or null. */
export function distanceMeters(a, b) {
  if (!hasPoint(a) || !hasPoint(b)) return null;
  const R = 6371000;
  const rad = d => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** "450 m", "1.2 km". */
export const fmtDistance = m => (m == null ? "" : m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(1)} km`);

/** "7:40 am" from a route's "07:40". */
export function fmtHM(hm) {
  const m = String(hm || "").match(/^(\d{1,2}):(\d{2})/);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}

/**
 * A trip's stops in the order the van reaches them (the trip home runs them
 * backwards), each with its children and where the van is:
 *   past     every child there is dealt with (on the van, dropped, not travelling)
 *   next     the first stop still to come while the trip runs
 *   upcoming the rest
 * Stops keep their route number, so they match the numbers on the map.
 */
export function tripProgress(trip) {
  const home = trip.direction === "to_home";
  const numbered = (trip.stops || []).map((s, i) => ({ stop: s, order: i + 1, riders: (trip.riders || []).filter(r => r.stopId === s.id) }));
  const ordered = home ? [...numbered].reverse() : numbered;
  const pending = r => (home ? r.status === "waiting" || r.status === "boarded" : r.status === "waiting");
  const running = trip.status === "running";
  // A stop with children is past once none of them is still to be dealt with;
  // a stop with none is past once a later stop is.
  let lastDone = -1;
  ordered.forEach((g, i) => { if (g.riders.length && !g.riders.some(pending)) lastDone = i; });
  let next = null;
  const stops = ordered.map((g, i) => {
    let state = !running || i <= lastDone || (g.riders.length && !g.riders.some(pending)) ? "past" : "upcoming";
    if (state === "upcoming" && !next && running) { state = "next"; next = g; }
    return { ...g, state };
  });
  const riders = trip.riders || [];
  return {
    stops,
    next,
    onVan: riders.filter(r => r.status === "boarded").length,
    dropped: riders.filter(r => r.status === "dropped").length,
    absent: riders.filter(r => r.status === "absent").length,
    total: riders.length,
  };
}

/** What a child's line says on the board: "On van 7:42", "Dropped 1:05". */
export function riderLine(r) {
  const at = r.at ? ` ${fmtClock(r.at)}` : "";
  if (r.status === "boarded") return { text: `On van${at}`, tone: "on" };
  if (r.status === "dropped") return { text: `Dropped${at}`, tone: "done" };
  if (r.status === "absent") return { text: "Not travelling", tone: "off" };
  return { text: "Waiting", tone: "wait" };
}
