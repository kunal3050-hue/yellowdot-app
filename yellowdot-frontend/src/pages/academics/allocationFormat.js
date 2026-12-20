// Shared by Teacher Allocation and Classroom Allocation.

export function timeToMins(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
export function timesOverlap(s1, e1, s2, e2) {
  return timeToMins(s1) < timeToMins(e2) && timeToMins(s2) < timeToMins(e1);
}
export function fmt12(t) {
  if (!t) return "—";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}
export function fmtDate(d) {
  if (!d) return "—";
  const [y, mo, day] = d.split("-");
  return `${day}/${mo}/${y}`;
}

export const PAGE_SIZE = 10;

/** Today as "YYYY-MM-DD" on this device's calendar (not UTC, which is yesterday before 05:30 IST). */
export function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
