/**
 * timetableService.js — Timetable API client (staff side)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Parents read their child's week through modules/parent/services/parentService.js.
 */
import { api } from "./authService";

const BASE = "/api/timetable";
const enc  = encodeURIComponent;

const timetableService = {
  /** { classes (mine first), myClassIds, kinds, areas, days, maxSlotsPerDay, can: { edit, delete } } */
  meta:         ()                => api.get(`${BASE}/meta`).then(r => r.data),
  /** { classId, className, days: { mon..sat: [slot] }, updatedAt, updatedByName } */
  template:     (classId)         => api.get(`${BASE}/classes/${enc(classId)}`).then(r => r.data),
  saveTemplate: (classId, days)   => api.put(`${BASE}/classes/${enc(classId)}`, { days }).then(r => r.data),
  /** { week, prevWeek, nextWeek, today, hasTemplate, days: [{ day, date, closed, change, slots, otherLessons }] } */
  week:         (classId, week)   => api.get(`${BASE}/classes/${enc(classId)}/week`, { params: week ? { week } : {} }).then(r => r.data),
  /** [change] from..to */
  changes:      (from, to)        => api.get(`${BASE}/changes`, { params: { from, to } }).then(r => r.data.changes),
  /** { classId|"", date, closed, reason, slots } → change */
  saveChange:   (data)            => api.put(`${BASE}/changes`, data).then(r => r.data),
  removeChange: (id)              => api.delete(`${BASE}/changes/${enc(id)}`).then(r => r.data),
};

/** The server's reason, or a plain fallback. */
export const timetableError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default timetableService;
