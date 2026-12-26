/**
 * staffChecklistService.js — Staff Checklists API client
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/staff-checklists";
const enc  = encodeURIComponent;
const item = (runId, itemId) => `${BASE}/runs/${enc(runId)}/items/${enc(itemId)}`;

const staffChecklistService = {
  /** { kinds, days, roles, maxItems, lockAfterDays, maxRangeDays, can: { manage, create, edit, delete } } */
  meta:       ()                       => api.get(`${BASE}/meta`).then(r => r.data),
  /** [run] to do now */
  mine:       ()                       => api.get(`${BASE}/mine`).then(r => r.data.runs),
  run:        (id)                     => api.get(`${BASE}/runs/${enc(id)}`).then(r => r.data.run),
  /** { done?, note? } → run */
  setItem:    (runId, itemId, body)    => api.patch(item(runId, itemId), body).then(r => r.data.run),
  /** A File/Blob → run */
  uploadPhoto: (runId, itemId, file)   => api.put(`${item(runId, itemId)}/photo`, file, {
    headers: { "Content-Type": file.type || "image/jpeg" }, timeout: 60_000,
  }).then(r => r.data.run),
  /** An object URL for the photo; revoke it when done. */
  photoUrl:   (runId, itemId)          => api.get(`${item(runId, itemId)}/photo`, { responseType: "blob", timeout: 60_000 })
    .then(r => URL.createObjectURL(r.data)),

  // Managing
  checklists: (archived = false)       => api.get(`${BASE}/manage/checklists`, { params: archived ? { archived: 1 } : {} }).then(r => r.data.checklists),
  create:     (data)                   => api.post(`${BASE}/manage/checklists`, data).then(r => r.data.checklist),
  update:     (id, data)               => api.put(`${BASE}/manage/checklists/${enc(id)}`, data).then(r => r.data.checklist),
  archive:    (id)                     => api.delete(`${BASE}/manage/checklists/${enc(id)}`).then(r => r.data),
  startOnboarding: (id, data)          => api.post(`${BASE}/manage/checklists/${enc(id)}/onboarding`, data).then(r => r.data),
  /** { staff: [{ userId, name, role }], classes: [{ id, name }] } */
  options:    ()                       => api.get(`${BASE}/manage/options`).then(r => r.data),
  /** { date, totals, runs } */
  today:      ()                       => api.get(`${BASE}/manage/today`).then(r => r.data),
  /** { from, to, totals, byChecklist, byPerson, runs } */
  compliance: (from, to)               => api.get(`${BASE}/manage/compliance`, { params: { from, to } }).then(r => r.data),
};

/** The server's reason, or a plain fallback. */
export const checklistError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default staffChecklistService;
