/**
 * enquiryService.js — Admissions & Enquiries API client (module 37, staff only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/enquiries";
const enc  = encodeURIComponent;

const enquiryService = {
  /** { stages, openStages, sources, lostReasons, genders, relations, classes, assignees, me, can } */
  meta:       ()             => api.get(`${BASE}/meta`).then(r => r.data),
  /** filters: { stage, source, assignedTo, q, due } → enquiries[] */
  list:       (filters = {}) => api.get(BASE, { params: filters }).then(r => r.data.enquiries),
  summary:    (range = {})   => api.get(`${BASE}/summary`, { params: range }).then(r => r.data),
  /** { today, overdue[], dueToday[] } */
  followUps:  (mine = false) => api.get(`${BASE}/follow-ups`, { params: mine ? { mine: 1 } : {} }).then(r => r.data),
  match:      (phone)        => api.get(`${BASE}/match`, { params: { phone } }).then(r => r.data.enquiries),
  /** { enquiry, activity[] } */
  get:        (id)           => api.get(`${BASE}/${enc(id)}`).then(r => r.data),
  create:     (data)         => api.post(BASE, data).then(r => r.data.enquiry),
  fromVisit:  (data)         => api.post(`${BASE}/from-visit`, data).then(r => r.data.enquiry),
  update:     (id, data)     => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data.enquiry),
  /** { stage, note?, lostReason?, nextFollowUpAt? } */
  move:       (id, data)     => api.post(`${BASE}/${enc(id)}/stage`, data).then(r => r.data.enquiry),
  /** { type: note|call|tour, text, nextFollowUpAt? } → { enquiry, activity } */
  log:        (id, data)     => api.post(`${BASE}/${enc(id)}/activity`, data).then(r => r.data),
  linkVisit:  (id, visitorId) => api.post(`${BASE}/${enc(id)}/visits`, { visitorId }).then(r => r.data.enquiry),
  admit:      (id, studentId) => api.post(`${BASE}/${enc(id)}/admit`, { studentId }).then(r => r.data.enquiry),
  reopen:     (id)           => api.post(`${BASE}/${enc(id)}/reopen`).then(r => r.data.enquiry),
};

/** The server's reason, or a plain fallback. */
export const enquiryError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default enquiryService;
