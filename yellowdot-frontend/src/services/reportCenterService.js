/**
 * reportCenterService.js — Report Center API client (desktop only, read-only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/report-center";

/** GET a file and hand it to the browser, named by the server. */
async function saveFile(url, params, fallbackName) {
  const res = await api.get(url, { params, responseType: "blob", timeout: 120_000 });
  const named = /filename="([^"]+)"/.exec(res.headers?.["content-disposition"] || "");
  const href = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = href;
  a.download = named ? named[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

const reportCenterService = {
  /** { sections: [{ id, label, available, reason }], can: { export }, maxDays } */
  sections: ()                => api.get(`${BASE}/sections`).then(r => r.data),
  /** section: attendance | gate | fees | staff | admissions | checklists | vaccination | tally; params are its filters. */
  report:   (section, params) => api.get(`${BASE}/${section}`, { params }).then(r => r.data.report),

  /** Download one table as CSV, named by the server. */
  download(section, table, params = {}) {
    return saveFile(`${BASE}/${section}/export`, { ...params, table }, `${section}-${table}.csv`);
  },

  /** The gate register log as a PDF; params: { from, to, class, studentId } */
  downloadGatePdf: (params = {}) => saveFile(`${BASE}/gate/pdf`, params, "gate-register.pdf"),

  /** The visitor register as a PDF; params: { from, to, type } */
  downloadVisitorPdf: (params = {}) => saveFile(`${BASE}/visitors/pdf`, params, "visitor-register.pdf"),

  // ── Tally (owners/admins) ──
  /** which: "xml" (vouchers) | "masters" (ledgers); params: { from, to, kinds } */
  downloadTally: (which, params = {}) => saveFile(`${BASE}/tally/${which}`, params, `tally-${which}.xml`),
  /** { companyName, partyMode, ledgers: [{ key, section, label, group, defaultName, name }] } */
  tallySettings:     ()   => api.get(`${BASE}/tally/settings`).then(r => r.data.settings),
  saveTallySettings: body => api.put(`${BASE}/tally/settings`, body).then(r => r.data.settings),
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
