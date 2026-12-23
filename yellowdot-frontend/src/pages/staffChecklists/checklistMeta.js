/**
 * checklistMeta.js — Staff Checklists: shared labels and date helpers
 * for the desktop page and the phone screen.
 */

/** A run's state at a glance; the server decides it (staffChecklistService.stateOf). */
export const STATE = {
  open:    { label: "To do",     variant: "neutral", color: "var(--yd-text-muted)" },
  overdue: { label: "Overdue",   variant: "warn",    color: "var(--yd-warning, #B45309)" },
  done:    { label: "Done",      variant: "success", color: "var(--yd-success)" },
  late:    { label: "Done late", variant: "info",    color: "var(--yd-info, #2563EB)" },
  missed:  { label: "Missed",    variant: "danger",  color: "var(--yd-danger)" },
};
export const STATE_ORDER = ["overdue", "open", "late", "done", "missed"];

export const KIND_EMOJI = { daily: "☀️", audit: "🧯", onboarding: "🪪", oneoff: "📌" };

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "09:00" → "9:00 AM" */
export function fmtTime(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "2027-01-04" → "Mon 4 Jan" (locale optional, for the phone). */
export function fmtDate(iso, locale = "en-IN", opts = { weekday: "short", day: "numeric", month: "short" }) {
  if (!iso) return "";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { ...opts, timeZone: "UTC" });
}

/** An ISO instant as "9:12 AM" today or "4 Jan, 9:12 AM". */
export function fmtWhen(iso, locale = "en-IN") {
  if (!iso) return "";
  const d = new Date(iso);
  const time = d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? time : `${d.toLocaleDateString(locale, { day: "numeric", month: "short" })}, ${time}`;
}

/** "Due 9:00 AM today" / "Due Fri 8 Jan, 3:00 PM" */
export function dueText(run, today = localToday()) {
  const time = run.dueTime ? fmtTime(run.dueTime) : "";
  if (run.dueDate === today) return time ? `Due ${time} today` : "Due today";
  return `Due ${fmtDate(run.dueDate)}${time ? `, ${time}` : ""}`;
}

/** Who the run is for, as one line. */
export function peopleText(run) {
  const names = run.assigneeNames.join(", ");
  const shared = run.completion === "anyone" && run.assigneeNames.length > 1 ? `Anyone of ${names}` : names;
  return run.subject ? `${shared} · for ${run.subject.name}` : shared;
}

/** How a checklist repeats, in words. */
export function scheduleText(c, days = []) {
  const s = c.schedule || {};
  const label = id => days.find(d => d.id === id)?.label || id;
  const at = s.dueTime ? ` by ${fmtTime(s.dueTime)}` : "";
  if (c.kind === "daily") {
    const set = s.days || [];
    const every = set.length === 6 ? "Mon–Sat" : set.length === 5 && !set.includes("sat") ? "Mon–Fri" : set.map(d => label(d).slice(0, 3)).join(", ");
    return `${every}${at}`;
  }
  if (c.kind === "audit") return s.frequency === "monthly" ? `Monthly on day ${s.dayOfMonth}${at}` : `Every ${label(s.weekday)}${at}`;
  if (c.kind === "oneoff") return `Once, ${fmtDate(s.dueDate)}${at}`;
  return "Started for each new joiner";
}

/** Who a checklist is assigned to, in words. */
export function assignText(c, roles = [], staff = []) {
  const a = c.assign || {};
  const parts = [
    ...(a.roles || []).map(r => roles.find(x => x.id === r)?.label || r),
    ...(a.userIds || []).map(id => staff.find(s => s.userId === id)?.name || "A staff member"),
  ];
  return `${parts.join(", ") || "Nobody"}${a.className ? ` · ${a.className}` : ""}${c.completion === "anyone" ? " · one shared list" : ""}`;
}
