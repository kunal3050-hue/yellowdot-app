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

export const STATUS_LABELS = { pending: "Waiting for review", approved: "Approved", waived: "Waived", billed: "On invoice" };
export const STATUS_BADGE  = { pending: "warn", approved: "info", waived: "neutral", billed: "success" };

/** "1 h 05 min" / "45 min" */
export function fmtMinutes(m) {
  const n = Number(m || 0);
  if (n < 60) return `${n} min`;
  return `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, "0")} min`;
}

export default extraHoursService;
