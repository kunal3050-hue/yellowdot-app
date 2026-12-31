/**
 * visitorMeta.js — labels and formatting shared by the Visitors page and its
 * phone screen. The type keys match services/visitorService.js on the server.
 */
import { SCHOOL_TIMEZONE } from "../../utils/schoolDate";

export const VISITOR_TYPES = [
  { value: "vendor",             label: "Vendor / supplier" },
  { value: "prospective_parent", label: "Prospective parent" },
  { value: "inspector",          label: "Inspector / official" },
  { value: "service",            label: "Service / repair" },
  { value: "delivery",           label: "Delivery / courier" },
  { value: "guest",              label: "Guest" },
  { value: "other",              label: "Other" },
];
const TYPE_LABEL = Object.fromEntries(VISITOR_TYPES.map(t => [t.value, t.label]));
export const typeLabel = v => TYPE_LABEL[v] || "Other";

export const STATUS = {
  on_site:    { label: "On site",    badge: "success" },
  expected:   { label: "Expected",   badge: "info" },
  signed_out: { label: "Signed out", badge: "neutral" },
  cancelled:  { label: "Cancelled",  badge: "neutral" },
};

/** "9:40 AM" at the school, from an ISO timestamp. */
export function fmtClock(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: SCHOOL_TIMEZONE });
}

/** "3:30 PM" from "HH:mm". */
export function fmtTime(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

/** "Mon 21 Dec" from "YYYY-MM-DD". */
export function fmtDay(ymd) {
  if (!ymd) return "";
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** "1h 20m" since an ISO timestamp. */
export function fmtSince(iso, now = Date.now()) {
  if (!iso) return "";
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  return mins % 60 ? `${h}h ${mins % 60}m` : `${h}h`;
}

/** "YYYY-MM-DD" n days after another. */
export function addDays(ymd, n) {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** Signed in on an earlier day and never signed out. */
export const isStale = (v, today) => v.status === "on_site" && !!v.day && v.day < today;

/** Booked for a day that has passed, and never came. */
export const isMissed = (v, today) => v.status === "expected" && !!v.expectedDate && v.expectedDate < today;

const LOG_DAYS = 31;   // MAX_RANGE_DAYS in visitorService.js on the server

/** The log's days after changing one end: the other end follows, so they stay in order and in reach. */
export function fitRange(range, key, day) {
  if (key === "from") {
    const last = addDays(day, LOG_DAYS - 1);
    return { from: day, to: range.to < day ? day : range.to > last ? last : range.to };
  }
  const first = addDays(day, 1 - LOG_DAYS);
  return { from: range.from > day ? day : range.from < first ? first : range.from, to: day };
}

/** The one line that says where a visit stands. */
export function whenText(v, today) {
  if (v.status === "on_site") {
    const earlier = v.day && v.day < today ? ` on ${fmtDay(v.day)}` : "";
    return `In at ${fmtClock(v.signedInAt)}${earlier}`;
  }
  if (isMissed(v, today)) return `Booked for ${fmtDay(v.expectedDate)}, did not come`;
  if (v.status === "expected") {
    const day = v.expectedDate === today ? "Today" : fmtDay(v.expectedDate);
    return v.expectedTime ? `${day}, ${fmtTime(v.expectedTime)}` : `${day}, any time`;
  }
  if (v.status === "signed_out") return `${fmtClock(v.signedInAt)} to ${fmtClock(v.signedOutAt)}`;
  return `Cancelled${v.cancelledByName ? ` by ${v.cancelledByName}` : ""}`;
}

/** Search across the fields a receptionist would remember. */
export function matches(v, q) {
  if (!q) return true;
  const s = q.trim().toLowerCase();
  return [v.name, v.company, v.phone, v.purpose, v.hostName, v.badgeNumber, v.vehicleNumber, v.remarks, typeLabel(v.visitorType)]
    .some(f => (f || "").toLowerCase().includes(s));
}

/** On site: longest-staying first. Expected: soonest first. Others: newest first. */
export function sortVisits(list, status) {
  const by = {
    on_site:  (a, b) => a.signedInAt.localeCompare(b.signedInAt),
    expected: (a, b) => `${a.expectedDate}${a.expectedTime || "99"}`.localeCompare(`${b.expectedDate}${b.expectedTime || "99"}`),
  }[status] || ((a, b) => (b.signedInAt || b.createdAt).localeCompare(a.signedInAt || a.createdAt));
  return [...list].sort(by);
}
