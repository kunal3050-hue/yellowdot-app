/**
 * classService.js — Classes page API client (/api/academics/classes)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Class pickers elsewhere use academicsService.getClasses (active only).
 */
import { api } from "./authService";

const BASE = "/api/academics/classes";
const enc  = encodeURIComponent;

const classService = {
  /** { classes: [{id,code,name,ageGroup,description,status,students,batches}], notSetUp: [{name,students}], canEdit } */
  load:   ()         => api.get(`${BASE}/manage`).then(r => r.data),
  /** { name, code?, ageGroup?, description?, status? } → { class, linked } */
  create: (data)     => api.post(BASE, data).then(r => r.data),
  /** → { class, renamed } */
  update: (id, data) => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data),
  remove: (id)       => api.delete(`${BASE}/${enc(id)}`).then(r => r.data),
};

/** The server's reason for a refusal, or a fallback. */
export const classError = (e, fallback = "Something went wrong. Please try again.") =>
  e?.response?.data?.error || fallback;

export default classService;
