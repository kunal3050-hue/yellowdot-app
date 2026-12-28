/**
 * franchiseService.js — Franchise Management API client
 * `hq` is for a head office login, `mine` for a franchise owner, `orgs` for the
 * platform console. Uses the shared axios `api`, which attaches the token.
 */
import { api } from "./authService";

const HQ = "/api/franchise-hq";
const enc = encodeURIComponent;

/** Fetch a private file and hand it to the browser under its own name. */
async function saveFile(url) {
  const res = await api.get(url, { responseType: "blob", timeout: 60_000 });
  const named = /filename\*=UTF-8''([^;]+)/.exec(res.headers?.["content-disposition"] || "");
  const href = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = href;
  a.download = named ? decodeURIComponent(named[1]) : "franchise-agreement";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export const hq = {
  register:  ()          => api.get(`${HQ}/franchises`).then(r => r.data),
  add:       body        => api.post(`${HQ}/franchises`, body).then(r => r.data.franchise),
  save:      (id, body)  => api.put(`${HQ}/franchises/${enc(id)}`, body).then(r => r.data.franchise),
  uploadAgreement: (id, file) => api.post(`${HQ}/franchises/${enc(id)}/agreement`, file, {
    headers: { "Content-Type": "application/octet-stream", "X-File-Name": enc(file.name || "") }, timeout: 120_000,
  }).then(r => r.data.agreement),
  openAgreement: id      => saveFile(`${HQ}/franchises/${enc(id)}/agreement`),
  overview:  month       => api.get(`${HQ}/overview`, { params: { month }, timeout: 120_000 }).then(r => r.data),
  statements: period     => api.get(`${HQ}/statements`, { params: { period } }).then(r => r.data),
  prepare:   period      => api.post(`${HQ}/statements/prepare`, { period }, { timeout: 120_000 }).then(r => r.data),
  issue:     (id, preparedAt) => api.post(`${HQ}/statements/${enc(id)}/issue`, { preparedAt }).then(r => r.data.statement),
  markPaid:  (id, body)  => api.post(`${HQ}/statements/${enc(id)}/paid`, body).then(r => r.data.statement),
  undoPaid:  id          => api.post(`${HQ}/statements/${enc(id)}/unpaid`).then(r => r.data.statement),
};

export const mine = {
  get:           () => api.get("/api/my-franchise").then(r => r.data),
  openAgreement: () => saveFile("/api/my-franchise/agreement"),
};

export const orgs = {
  list:   ()         => api.get("/api/franchise-orgs").then(r => r.data.orgs),
  create: body       => api.post("/api/franchise-orgs", body).then(r => r.data.org),
  update: (id, body) => api.put(`/api/franchise-orgs/${enc(id)}`, body).then(r => r.data.org),
};
