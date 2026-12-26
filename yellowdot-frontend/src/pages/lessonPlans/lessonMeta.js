/**
 * lessonMeta.js — Lesson Plans & Curriculum: shared labels and date helpers
 * for the staff page and its phone screen. The server sends the areas, age
 * groups and days too (meta); these mirror them so lists render before it
 * answers and so the phone screen needs no extra request.
 */

export const AREAS = [
  { id: "language",        label: "Language & literacy",   emoji: "🗣️", color: "#2563EB" },
  { id: "numeracy",        label: "Early maths",           emoji: "🔢", color: "#7C3AED" },
  { id: "evs",             label: "World around us (EVS)", emoji: "🌱", color: "#16A34A" },
  { id: "physical",        label: "Physical & motor",      emoji: "🤸", color: "#EA580C" },
  { id: "socio_emotional", label: "Social & emotional",    emoji: "🤝", color: "#DB2777" },
  { id: "creative",        label: "Art & craft",           emoji: "🎨", color: "#CA8A04" },
  { id: "music",           label: "Music & movement",      emoji: "🎵", color: "#0891B2" },
  { id: "sensory",         label: "Sensory play",          emoji: "🖐️", color: "#9333EA" },
];
export const AREA = Object.fromEntries(AREAS.map(a => [a.id, a]));

export const AGE_GROUPS = [
  { id: "playgroup", label: "Playgroup (2–3)", short: "PG" },
  { id: "nursery",   label: "Nursery (3–4)",   short: "Nur" },
  { id: "junior_kg", label: "Junior KG (4–5)", short: "JKG" },
  { id: "senior_kg", label: "Senior KG (5–6)", short: "SKG" },
];
export const AGE = Object.fromEntries(AGE_GROUPS.map(a => [a.id, a]));

export const DAYS = [
  { id: "mon", label: "Monday",    short: "Mon" },
  { id: "tue", label: "Tuesday",   short: "Tue" },
  { id: "wed", label: "Wednesday", short: "Wed" },
  { id: "thu", label: "Thursday",  short: "Thu" },
  { id: "fri", label: "Friday",    short: "Fri" },
  { id: "sat", label: "Saturday",  short: "Sat" },
];

const utc = iso => new Date(`${iso}T00:00:00Z`);

export function addDays(iso, n) {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The Monday of the week holding this date. */
export function weekStart(iso) {
  return addDays(iso, -((utc(iso).getUTCDay() + 6) % 7));
}

/** "mon".."sat" for a date, "" for Sunday. */
export function dayKeyOf(iso) {
  return DAYS[(utc(iso).getUTCDay() + 6) % 7]?.id || "";
}

/** The date of a weekday in the week starting `week`. */
export const dateOfDay = (week, dayId) => addDays(week, DAYS.findIndex(d => d.id === dayId));

export const fmtShort = iso => utc(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** "21 – 26 Dec 2026" */
export function weekLabel(week) {
  const end = addDays(week, 5);
  const sameMonth = week.slice(0, 7) === end.slice(0, 7);
  const a = utc(week).toLocaleDateString("en-IN", sameMonth ? { day: "numeric", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
  const b = utc(end).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${a} – ${b}`;
}

/** "2026-12" → "December 2026" */
export const monthLabel = m => utc(`${m}-01`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const monthShort = m => utc(`${m}-01`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });

export function addMonths(m, n) {
  const d = utc(`${m}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

/** "2026" → "2026–27" */
export const yearLabel = y => `${y}–${String(Number(y) + 1).slice(2)}`;

export function fmtWhen(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** The id the server gives a plan, so a page can open one that may not exist yet. */
export const planId = (schoolId, level, classId, period) => `${schoolId}__${level}__${classId || "all"}__${period}`;

/** A blank week, every day empty. */
export const emptyDays = () => Object.fromEntries(DAYS.map(d => [d.id, []]));

/** A planned row from a library activity. */
export const itemFromActivity = a => ({
  id: "", activityId: a.id, title: a.title, learningArea: a.learningArea, durationMins: a.durationMins || 0, note: "",
});

/** How many minutes a day's activities add up to. */
export const dayMinutes = list => list.reduce((n, i) => n + (Number(i.durationMins) || 0), 0);

/** The academic year (April start) holding a date or month: "2026" for Apr 2026–Mar 2027. */
export function academicYearOf(isoOrMonth) {
  const y = Number(isoOrMonth.slice(0, 4));
  return String(Number(isoOrMonth.slice(5, 7)) >= 4 ? y : y - 1);
}

/** The month (and, failing that, year) theme that frames a class's week. */
export function themeFor(classId, monthPlans = [], yearPlans = [], month) {
  const pick = list => list.find(p => p.classId === classId) || list.find(p => !p.classId);
  const m = pick(monthPlans);
  if (m?.theme) return { theme: m.theme, goals: m.goals, from: m.classId ? "class" : "school" };
  const y = pick(yearPlans)?.months?.find(r => r.month === month);
  return y?.theme ? { theme: y.theme, goals: y.focus, from: "year" } : null;
}
