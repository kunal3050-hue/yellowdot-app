/**
 * consentFormService.js — Digital Forms & Consent API client (staff side)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Parents use /api/parent/consent-forms* through modules/parent/services/parentService.js.
 */
import { api } from "./authService";

const BASE = "/api/consent-forms";
const enc  = encodeURIComponent;

const consentFormService = {
  /** { forms: [form + counts], canManage } */
  list:      ()            => api.get(BASE).then(r => r.data),
  /** { templates, classes, categories, questionTypes, maxQuestions, maxOptions, canManage } */
  meta:      ()            => api.get(`${BASE}/meta`).then(r => r.data),
  /** { form, counts, rows: [{ studentId, studentName, classId, className, status, response, former? }], canManage } */
  detail:    (id)          => api.get(`${BASE}/${enc(id)}`).then(r => r.data),
  signature: (id, studentId) => api.get(`${BASE}/${enc(id)}/signature/${enc(studentId)}`).then(r => r.data.signature),
  /** { templateId } or { copyFrom } plus any draft fields → form */
  create:    (data)        => api.post(BASE, data).then(r => r.data.form),
  update:    (id, data)    => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data.form),
  remove:    (id)          => api.delete(`${BASE}/${enc(id)}`).then(r => r.data),
  /** → { form, asked } */
  publish:   (id)          => api.post(`${BASE}/${enc(id)}/publish`).then(r => r.data),
  close:     (id)          => api.post(`${BASE}/${enc(id)}/close`).then(r => r.data.form),
  reopen:    (id, data)    => api.post(`${BASE}/${enc(id)}/reopen`, data || {}).then(r => r.data.form),
  /** → { form, reminded } */
  remind:    (id)          => api.post(`${BASE}/${enc(id)}/remind`).then(r => r.data),
  /** A paper slip: { studentId, decision, answers, signedName, slipPhoto? } → { response, corrected } */
  recordPaper: (id, data)  => api.post(`${BASE}/${enc(id)}/paper`, data).then(r => r.data),
  removePaper: (id, studentId) => api.delete(`${BASE}/${enc(id)}/paper/${enc(studentId)}`).then(r => r.data),
};

/** The server's reason, or a plain fallback. */
export const consentError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default consentFormService;
