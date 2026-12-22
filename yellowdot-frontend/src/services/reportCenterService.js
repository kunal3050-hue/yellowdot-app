/**
 * reportCenterService.js — Report Center API client (desktop only, read-only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/report-center";

const reportCenterService = {
  /** { sections: [{ id, label, available, reason }], can: { export }, maxDays } */
  sections: ()                => api.get(`${BASE}/sections`).then(r => r.data),
  /** section: attendance | fees | staff | admissions; params are its filters. */
  report:   (section, params) => api.get(`${BASE}/${section}`, { params }).then(r => r.data.report),

  /** Download one table as CSV, named by the server. */
  async download(section, table, params = {}) {
    const res = await api.get(`${BASE}/${section}/export`, {
      params: { ...params, table }, responseType: "blob", timeout: 60_000,
    });
    const named = /filename="([^"]+)"/.exec(res.headers?.["content-disposition"] || "");
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = named ? named[1] : `${section}-${table}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

/**
 * The server's reason, or a plain fallback. A failed CSV download comes back
 * as a Blob, so its JSON body has to be read before the reason is known.
 */
export async function reportError(e, fallback = "Something went wrong. Try again.") {
  const data = e?.response?.data;
  if (data instanceof Blob) {
    try { return JSON.parse(await data.text()).error || fallback; } catch { return fallback; }
  }
  return data?.error || fallback;
}

export default reportCenterService;
