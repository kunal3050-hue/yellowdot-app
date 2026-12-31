/**
 * medicationService.js — Medication Log API client (staff)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const get  = (url, params) => api.get(url, { params }).then(r => r.data);
const post = (url, data)   => api.post(url, data).then(r => r.data);

const medicationService = {
  /** Doses due on `date` (default today), with what was recorded. */
  getDay:          (date) => get("/api/medication/today", date ? { date } : undefined),
  /** The school's requests; status "active" | "cancelled" | undefined (all). */
  getRequests:     (status) => get("/api/medication/requests", status ? { status } : undefined),
  getPrescription: (id) => get(`/api/medication/requests/${encodeURIComponent(id)}/prescription`),
  /** { requestId, date, time, status: "given" | "skipped", note, givenAt?: "HH:mm" } */
  recordDose:      (dose) => post("/api/medication/doses", dose),
  /** Take back a dose recorded a moment ago; refused with 409 after a few seconds. */
  undoNow:         (doseId) => post(`/api/medication/doses/${encodeURIComponent(doseId)}/undo-now`),
  cancelRequest:   (id, reason) => post(`/api/medication/requests/${encodeURIComponent(id)}/cancel`, { reason }),
  /** Withdraw today's record of a dose made by mistake; the dose is due again. */
  undoDose:        (doseId, reason) => post(`/api/medication/doses/${encodeURIComponent(doseId)}/undo`, { reason }),
};

export default medicationService;

// ── Shared display helpers (staff and parent screens) ─────────────────

/** "14:30" → "2:30 PM" */
export function fmtDoseTime(time) {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Current school time as "HH:mm" (IST, whatever the device's zone). */
export function schoolNowHHMM(d = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(d);
}

const minutes = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
export const DUE_WINDOW_MIN = 30;

/**
 * Where a dose stands: "given" | "skipped" | "overdue" | "due" | "upcoming".
 * Due from 30 minutes before its time; overdue from 30 minutes after.
 * A past day's unrecorded dose is overdue; a future day's is upcoming.
 */
export function doseState(row, { today, now }) {
  if (row.dose) return row.dose.status;
  if (row.date < today) return "overdue";
  if (row.date > today) return "upcoming";
  const diff = minutes(now) - minutes(row.time);
  if (diff > DUE_WINDOW_MIN) return "overdue";
  if (diff >= -DUE_WINDOW_MIN) return "due";
  return "upcoming";
}

/** "19 Dec" or "19 – 21 Dec" */
export function fmtDateRange(from, to) {
  const f = d => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return from === to ? f(from) : `${f(from)} – ${f(to)}`;
}

/** "2:31 PM" from an ISO timestamp, in school time. */
export function fmtClock(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
}
