/**
 * derive.js — pure calculations behind the Live Dashboard.
 *
 * Kept out of the component so every number on the page comes from one
 * definition. "Attended" means Present OR Late: the summary endpoint counts
 * the two separately, and the old page read only `present`, which reported
 * every late child as absent.
 */
import { SCHOOL_TIMEZONE } from "../../utils/schoolDate";

const ATTENDED = new Set(["Present", "Late"]);
const MINUTE = 60_000;

const attended = (entry) => ATTENDED.has(entry.status);

/**
 * Epoch ms for an attendance time, or null. Prefers the full timestamp
 * (checkInAt); the bare time of day is UTC (attendanceService.timeStr), so it
 * needs the entry's date and a "Z". It can also already be a full timestamp.
 */
function toMs(at, time, date) {
  for (const candidate of [at, time, time && `${date}T${time}Z`]) {
    if (!candidate || !String(candidate).includes("T")) continue;
    const ms = new Date(candidate).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}
export const arrivedAt = (e) => toMs(e.checkInAt, e.checkIn, e.date);
export const leftAt    = (e) => toMs(e.checkOutAt, e.checkOut, e.date);

export const clock = (ms) =>
  new Date(ms).toLocaleTimeString("en-IN", {
    timeZone: SCHOOL_TIMEZONE, hour: "numeric", minute: "2-digit", hour12: true,
  });

/** "In 9:05 am · Out 3:45 pm" in school time; whichever half is known. */
export function inOutLabel(e) {
  const inAt = arrivedAt(e), outAt = leftAt(e);
  return [inAt && `In ${clock(inAt)}`, outAt && `Out ${clock(outAt)}`].filter(Boolean).join(" · ");
}

/** Average arrival as a school-time clock label, or "—" with no arrivals. */
export function averageArrival(entries) {
  const mins = entries.map(arrivedAt).filter(Boolean).map((ms) => {
    const [h, m] = new Date(ms).toLocaleTimeString("en-GB", {
      timeZone: SCHOOL_TIMEZONE, hour: "2-digit", minute: "2-digit",
    }).split(":").map(Number);
    return h * 60 + m;
  });
  if (!mins.length) return "—";
  const avg = Math.round(mins.reduce((a, b) => a + b, 0) / mins.length);
  // avg is already a school-time time of day, so it is formatted as-is.
  return new Date(avg * MINUTE).toLocaleTimeString("en-IN", {
    timeZone: "UTC", hour: "numeric", minute: "2-digit", hour12: true,
  });
}

/** Headline counts for today. Null until attendance has loaded. */
export function todayCounts(students, entries) {
  if (!entries) return null;
  const inToday = entries.filter(attended);
  const enrolled = students?.length ?? null;
  return {
    enrolled,
    attended: inToday.length,
    late:     inToday.filter((e) => e.status === "Late").length,
    inside:   inToday.filter((e) => !e.checkOut).length,
    left:     inToday.filter((e) => e.checkOut).length,
    notIn:    enrolled == null ? null : Math.max(0, enrolled - inToday.length),
    pct:      enrolled ? Math.min(100, Math.round((inToday.length / enrolled) * 100)) : null,
  };
}

/** Children on site over the day: one point per arrival or departure, up to `now`. */
export function occupancy(entries, now) {
  const events = [];
  (entries || []).filter(attended).forEach((e) => {
    const inMs = arrivedAt(e);
    if (inMs == null) return;
    events.push([inMs, 1]);
    const outMs = leftAt(e);
    if (outMs != null) events.push([outMs, -1]);
  });
  if (!events.length) return { points: [], peak: null };

  events.sort((a, b) => a[0] - b[0]);
  const points = [{ t: events[0][0] - 10 * MINUTE, count: 0 }];
  let count = 0;
  let peak = { t: events[0][0], count: 0 };
  for (const [t, step] of events) {
    count += step;
    const last = points[points.length - 1];
    if (last.t === t) last.count = count;
    else points.push({ t, count });
    if (count > peak.count) peak = { t, count };
  }
  if (now > points[points.length - 1].t) points.push({ t: now, count });
  return { points, peak };
}

/** Attendance per class, biggest class first. */
export function classrooms(students, entries) {
  if (!students || !entries) return null;
  const here = new Map(entries.filter(attended).map((e) => [e.studentId, e]));
  const rooms = new Map();
  for (const s of students) {
    const name = s.Class || s.class || "No class";
    const room = rooms.get(name) || { name, enrolled: 0, attended: 0, inside: 0 };
    const entry = here.get(s.studentId || s.Student_ID || s.id);
    room.enrolled += 1;
    if (entry) {
      room.attended += 1;
      if (!entry.checkOut) room.inside += 1;
    }
    rooms.set(name, room);
  }
  return [...rooms.values()].sort((a, b) => b.enrolled - a.enrolled || a.name.localeCompare(b.name));
}

const mealServed = (f) => {
  const st = (f.status || "").toLowerCase();
  return !st || st === "served" || st === "completed" || st === "yes" || Number(f.quantity) > 0;
};

/** Distinct children with a meal logged today. */
export const childrenFed = (food) =>
  food ? new Set(food.filter(mealServed).map((f) => f.studentId).filter(Boolean)).size : null;

/** Newest first: arrivals, departures and meals. Entries without a usable time are left out. */
export function activity(entries, food, limit = 12) {
  const items = [];
  (entries || []).filter(attended).forEach((e) => {
    const name = e.studentName || "A child";
    const inMs = arrivedAt(e);
    const outMs = leftAt(e);
    if (inMs != null) {
      items.push({ id: `in-${e.entryId}`, kind: e.status === "Late" ? "late" : "in", name, t: inMs, note: e.class });
    }
    if (outMs != null) items.push({ id: `out-${e.entryId}`, kind: "out", name, t: outMs, note: e.class });
  });
  (food || []).filter(mealServed).forEach((f, i) => {
    const t = new Date(f.lastUpdated || f.updatedAt || f.createdAt || NaN).getTime();
    if (!Number.isFinite(t)) return;
    items.push({ id: `meal-${f.entryId || i}`, kind: "meal", name: f.studentName || "A child", t, note: f.mealType });
  });
  return items.sort((a, b) => b.t - a.t).slice(0, limit);
}

/** First names of children whose birthday is today (DOB is dd/mm/yyyy or ISO). */
export function birthdaysToday(students, today) {
  const [, month, day] = today.split("-");
  return (students || [])
    .filter((s) => {
      const dob = s.DOB || s.dob || "";
      const [d, m] = dob.includes("/") ? dob.split("/") : dob.slice(0, 10).split("-").reverse();
      return d?.padStart(2, "0") === day && m?.padStart(2, "0") === month;
    })
    .map((s) => (s.Student_Name || s.studentName || "").trim().split(/\s+/)[0])
    .filter(Boolean);
}
