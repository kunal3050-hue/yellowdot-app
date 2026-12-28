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

const photoOf = url => api.get(url, { responseType: "blob", timeout: 60_000 }).then(r => r.data);
const sendPhoto = (url, blob) => api.post(url, blob, { headers: { "Content-Type": "application/octet-stream" }, timeout: 120_000 }).then(r => r.data.photoId);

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

/** Head office's brand audits. A photo is a Blob; the page makes the picture. */
export const audits = {
  template:     ()          => api.get(`${HQ}/audit-template`).then(r => r.data),
  saveTemplate: sections    => api.put(`${HQ}/audit-template`, { sections }).then(r => r.data),
  list:         ()          => api.get(`${HQ}/audits`).then(r => r.data),
  get:          id          => api.get(`${HQ}/audits/${enc(id)}`).then(r => r.data.audit),
  start:        body        => api.post(`${HQ}/audits`, body).then(r => r.data.audit),
  remove:       id          => api.delete(`${HQ}/audits/${enc(id)}`),
  savePoint:    (id, pointId, body) => api.put(`${HQ}/audits/${enc(id)}/points/${enc(pointId)}`, body),
  saveSummary:  (id, summary) => api.put(`${HQ}/audits/${enc(id)}/summary`, { summary }),
  addPhoto:     (id, pointId, blob) => sendPhoto(`${HQ}/audits/${enc(id)}/points/${enc(pointId)}/photos`, blob),
  removePhoto:  (id, photoId) => api.delete(`${HQ}/audits/${enc(id)}/photos/${enc(photoId)}`),
  photo:        (id, photoId) => photoOf(`${HQ}/audits/${enc(id)}/photos/${enc(photoId)}`),
  publish:      id          => api.post(`${HQ}/audits/${enc(id)}/publish`).then(r => r.data),
  fixes:        ()          => api.get(`${HQ}/fixes`).then(r => r.data.fixes),
  fixPhoto:     (id, photoId) => photoOf(`${HQ}/fixes/${enc(id)}/photos/${enc(photoId)}`),
  acceptFix:    id          => api.post(`${HQ}/fixes/${enc(id)}/accept`),
  returnFix:    (id, body)  => api.post(`${HQ}/fixes/${enc(id)}/return`, body),
};

/** People who want a franchise, and opening their centre. Every change answers with the enquiry as it now is. */
const ENQ = `${HQ}/enquiries`;
const one = r => r.data.enquiry;
export const enquiries = {
  template:     ()          => api.get(`${HQ}/opening-template`).then(r => r.data),
  saveTemplate: sections    => api.put(`${HQ}/opening-template`, { sections }).then(r => r.data),
  list:       ()            => api.get(ENQ).then(r => r.data.enquiries),
  get:        id            => api.get(`${ENQ}/${enc(id)}`).then(r => r.data),
  add:        body          => api.post(ENQ, body).then(one),
  save:       (id, body)    => api.put(`${ENQ}/${enc(id)}`, body).then(one),
  remove:     id            => api.delete(`${ENQ}/${enc(id)}`),
  addNote:    (id, text)    => api.post(`${ENQ}/${enc(id)}/notes`, { text }).then(one),
  setNext:    (id, date, note) => api.put(`${ENQ}/${enc(id)}/next`, { date, note }).then(one),
  setStage:   (id, stage)   => api.post(`${ENQ}/${enc(id)}/stage`, { stage }).then(one),
  setOpening: (id, date)    => api.post(`${ENQ}/${enc(id)}/opening`, { date }).then(one),
  addTask:    (id, body)    => api.post(`${ENQ}/${enc(id)}/tasks`, body).then(one),
  saveTask:   (id, taskId, body) => api.put(`${ENQ}/${enc(id)}/tasks/${enc(taskId)}`, body).then(one),
  removeTask: (id, taskId)  => api.delete(`${ENQ}/${enc(id)}/tasks/${enc(taskId)}`).then(one),
  /** An empty schoolId undoes it. */
  goLive:     (id, schoolId) => api.post(`${ENQ}/${enc(id)}/live`, { schoolId }).then(one),
  close:      (id, reason, note) => api.post(`${ENQ}/${enc(id)}/close`, { reason, note }).then(one),
  reopen:     id            => api.post(`${ENQ}/${enc(id)}/reopen`).then(one),
};

/** Head office's own plans: the same calls as lessonPlanService, so the Lesson Plans page can edit them. */
const CUR = `${HQ}/curriculum`;
export const curriculum = {
  meta:           ()          => api.get(`${CUR}/meta`).then(r => r.data),
  activities:     ()          => api.get(`${CUR}/activities`).then(r => r.data.activities),
  addActivity:    data        => api.post(`${CUR}/activities`, data).then(r => r.data.activity),
  updateActivity: (id, data)  => api.put(`${CUR}/activities/${enc(id)}`, data).then(r => r.data.activity),
  removeActivity: id          => api.delete(`${CUR}/activities/${enc(id)}`).then(r => r.data),
  list:           (level, period) => api.get(`${CUR}/plans`, { params: { level, period } }).then(r => r.data),
  save:           data        => api.put(`${CUR}/plans`, data).then(r => r.data.plan),
  remove:         id          => api.delete(`${CUR}/plans/${enc(id)}`).then(r => r.data),
  copy:           (id, data)  => api.post(`${CUR}/plans/${enc(id)}/copy`, data).then(r => r.data),
  /** { sent: { [planId]: [{ schoolId, sentAt, usedAt }] }, schools } */
  sent:           ()          => api.get(`${CUR}/sent`).then(r => r.data),
  send:           (kind, id, schoolIds) => api.post(`${CUR}/send`, { kind, id, schoolIds }).then(r => r.data),
};

/** What head office sent to this school, on the Lesson Plans page. */
export const fromOffice = {
  list: ()         => api.get("/api/franchise-curriculum").then(r => r.data),
  use:  (id, body) => api.post(`/api/franchise-curriculum/${enc(id)}/use`, body).then(r => r.data),
};

export const mine = {
  get:           () => api.get("/api/my-franchise").then(r => r.data),
  openAgreement: () => saveFile("/api/my-franchise/agreement"),
  audits:        () => api.get("/api/my-franchise/audits").then(r => r.data),
  auditPhoto:    (id, photoId) => photoOf(`/api/my-franchise/audits/${enc(id)}/photos/${enc(photoId)}`),
  fixPhoto:      (id, photoId) => photoOf(`/api/my-franchise/fixes/${enc(id)}/photos/${enc(photoId)}`),
  addProof:      (id, blob)    => sendPhoto(`/api/my-franchise/fixes/${enc(id)}/photos`, blob),
  removeProof:   (id, photoId) => api.delete(`/api/my-franchise/fixes/${enc(id)}/photos/${enc(photoId)}`),
  submitProof:   (id, note)    => api.post(`/api/my-franchise/fixes/${enc(id)}/submit`, { note }),
};

export const orgs = {
  list:   ()         => api.get("/api/franchise-orgs").then(r => r.data.orgs),
  create: body       => api.post("/api/franchise-orgs", body).then(r => r.data.org),
  update: (id, body) => api.put(`/api/franchise-orgs/${enc(id)}`, body).then(r => r.data.org),
};
