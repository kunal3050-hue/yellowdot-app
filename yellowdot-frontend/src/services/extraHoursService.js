/**
 * extraHoursService.js — Daycare Extra Hours API client (desktop only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const B = "/api/extra-hours";

const extraHoursService = {
  /** { settings, classes, statuses, abilities } */
  meta:         ()             => api.get(`${B}/meta`).then(r => r.data),
  saveSettings: body           => api.put(`${B}/settings`, body).then(r => r.data.settings),
  children:     ()             => api.get(`${B}/children`).then(r => r.data.children),
  setHours:     (sid, body)    => api.put(`${B}/children/${encodeURIComponent(sid)}`, body).then(r => r.data),
  /** { rows, summary } */
  charges:      params         => api.get(`${B}/charges`, { params }).then(r => r.data),
  approve:      (id, body = {}) => api.post(`${B}/charges/${encodeURIComponent(id)}/approve`, body).then(r => r.data.charge),
  waive:        (id, note)     => api.post(`${B}/charges/${encodeURIComponent(id)}/waive`, { note }).then(r => r.data.charge),
  reopen:       id             => api.post(`${B}/charges/${encodeURIComponent(id)}/reopen`).then(r => r.data.charge),
  approveMany:  ids            => api.post(`${B}/charges/approve-many`, { ids }).then(r => r.data),
  recalculate:  (from, to)     => api.post(`${B}/recalculate`, { from, to }).then(r => r.data),
  async download(params) {
    const res = await api.get(`${B}/charges/export`, { params, responseType: "blob", timeout: 60_000 });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `extra-hours-${params.from || "all"}-${params.to || ""}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

/** The server's reason, or a plain fallback (a failed download's body is a Blob). */
export async function extraHoursError(e, fallback = "Something went wrong. Try again.") {
  const d = e?.response?.data;
  if (d instanceof Blob) {
    try { return JSON.parse(await d.text()).error || fallback; } catch { return fallback; }
  }
  return d?.error || fallback;
}

/** "1 h 05 min" / "45 min" */
export function fmtMinutes(m) {
  const n = Number(m || 0);
  if (n < 60) return `${n} min`;
  return `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, "0")} min`;
}

/** "9 h" / "4 h 30 min" — the length of a day */
export function fmtHours(m) {
  const n = Number(m || 0);
  if (!(n > 0)) return "—";
  return [n >= 60 ? `${Math.floor(n / 60)} h` : "", n % 60 ? `${n % 60} min` : ""].filter(Boolean).join(" ");
}

/** Minutes from "09:00" to "18:00"; 0 when a time is missing or the order is wrong. */
export function minutesBetween(start, end) {
  const [a, b] = [start, end].map(t => { const [h, x] = String(t || "").split(":").map(Number); return h * 60 + x; });
  return b > a ? b - a : 0;
}

export default extraHoursService;
