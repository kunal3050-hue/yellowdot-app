/**
 * lessonPlanService.js — Lesson Plans & Curriculum API client (staff side)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Parents read shared weeks through modules/parent/services/parentService.js.
 */
import { api } from "./authService";

const BASE = "/api/lesson-plans";
const enc  = encodeURIComponent;

const lessonPlanService = {
  /** { areas, ageGroups, days, classes, current: { today, week, month, year }, maxItemsPerDay, canManage, me } */
  meta:       ()              => api.get(`${BASE}/meta`).then(r => r.data),
  /** [activity] — the school's own first, then the built-in library */
  activities: ()              => api.get(`${BASE}/activities`).then(r => r.data.activities),
  addActivity:    (data)      => api.post(`${BASE}/activities`, data).then(r => r.data.activity),
  updateActivity: (id, data)  => api.put(`${BASE}/activities/${enc(id)}`, data).then(r => r.data.activity),
  removeActivity: (id)        => api.delete(`${BASE}/activities/${enc(id)}`).then(r => r.data),
  /** { level, period, plans: [plan], canManage } — every class's plan for one period */
  list:       (level, period) => api.get(BASE, { params: { level, period } }).then(r => r.data),
  /** { plan, framing: { monthTheme, monthGoals } | null, canManage } */
  get:        (id)            => api.get(`${BASE}/${enc(id)}`).then(r => r.data),
  /** { level, classId, period, theme, goals, notes, months | areaGoals | days } → plan */
  save:       (data)          => api.put(BASE, data).then(r => r.data.plan),
  remove:     (id)            => api.delete(`${BASE}/${enc(id)}`).then(r => r.data),
  markDone:   (id, itemId, done) => api.post(`${BASE}/${enc(id)}/items/${enc(itemId)}/done`, { done }).then(r => r.data.plan),
  /** → { plan, notified } */
  share:      (id)            => api.post(`${BASE}/${enc(id)}/share`).then(r => r.data),
  unshare:    (id)            => api.post(`${BASE}/${enc(id)}/unshare`).then(r => r.data.plan),
  /** { toPeriod, toClassIds, replace } → { copied: [plan], skipped: [{ classId, reason }] } */
  copy:       (id, data)      => api.post(`${BASE}/${enc(id)}/copy`, data).then(r => r.data),
};

/** The server's reason, or a plain fallback. */
export const lessonError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default lessonPlanService;
