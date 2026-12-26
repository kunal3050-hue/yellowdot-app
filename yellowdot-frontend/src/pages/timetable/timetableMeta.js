/**
 * timetableMeta.js — Timetable: slot kinds and small helpers shared by the
 * staff page, its phone screen and the parent page. The server sends the
 * kinds too (meta); these mirror them so the phone and parent screens need
 * no extra request. Learning areas and dates come from Lesson Plans.
 */
export { AREAS, AREA, DAYS, addDays, weekStart, dayKeyOf, dateOfDay, weekLabel, fmtShort, fmtWhen } from "../lessonPlans/lessonMeta";

export const KINDS = [
  { id: "activity", label: "Activity", emoji: "⭐", color: "#2563EB" },
  { id: "routine",  label: "Routine",  emoji: "🧼", color: "#0891B2" },
  { id: "meal",     label: "Meal",     emoji: "🍎", color: "#16A34A" },
  { id: "nap",      label: "Nap",      emoji: "😴", color: "#7C3AED" },
  { id: "play",     label: "Play",     emoji: "🧸", color: "#EA580C" },
  { id: "other",    label: "Other",    emoji: "📌", color: "#64748B" },
];
export const KIND = Object.fromEntries(KINDS.map(k => [k.id, k]));

/** "09:30" → minutes after midnight. */
export const toMins = hhmm => (/^\d{2}:\d{2}$/.test(hhmm || "") ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) : NaN);
/** Minutes after midnight → "09:30". */
export const fromMins = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** "09:30" → "9:30 am" (the school reads 12-hour times). */
export function fmtTime(hhmm) {
  const m = toMins(hhmm);
  if (Number.isNaN(m)) return hhmm || "";
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** The slot running at `nowMins` in a day's list, if any. */
export const currentSlot = (slots, nowMins) => slots.find(s => toMins(s.start) <= nowMins && nowMins < toMins(s.end)) || null;

/** A new blank slot that starts where the day's last one ends. */
export function nextSlot(list) {
  const last = list[list.length - 1];
  const start = last ? toMins(last.end) : 9 * 60;
  const s = Number.isNaN(start) ? 9 * 60 : Math.min(start, 23 * 60);
  return { id: "", start: fromMins(s), end: fromMins(Math.min(s + 30, 23 * 60 + 59)), title: "", kind: "activity", learningArea: "", note: "" };
}

/** Indexes of slots in a day that overlap the one before (by start time). */
export function overlapping(list) {
  const sorted = list.map((s, i) => ({ s, i })).sort((a, b) => (a.s.start || "").localeCompare(b.s.start || ""));
  const bad = new Set();
  for (let k = 1; k < sorted.length; k += 1) {
    if (toMins(sorted[k].s.start) < toMins(sorted[k - 1].s.end)) { bad.add(sorted[k].i); bad.add(sorted[k - 1].i); }
  }
  return bad;
}

/** Copy slots without their ids, so the server gives fresh ones. */
export const copySlots = list => list.map(s => ({ ...s, id: "" }));

/** The school's "now" in minutes, by the device clock (staff and parents are in the school's timezone). */
export const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

/** Today as YYYY-MM-DD by the device clock. */
export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
