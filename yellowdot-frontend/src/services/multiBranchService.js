/**
 * multiBranchService.js — Multi-branch Dashboard API client (owners, desktop only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/multi-branch";

const multiBranchService = {
  /** { month, from, to, isCurrent, centres: [...], totals, home, groups, can: { export } } */
  dashboard: month => api.get(BASE, { params: month ? { month } : {}, timeout: 60_000 }).then(r => r.data),

  /** The dashboard as CSV, named by the server. */
  async download(month) {
    const res = await api.get(`${BASE}/export`, { params: month ? { month } : {}, responseType: "blob", timeout: 60_000 });
    const named = /filename="([^"]+)"/.exec(res.headers?.["content-disposition"] || "");
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = named ? named[1] : `centres-${month || "this-month"}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

export default multiBranchService;
