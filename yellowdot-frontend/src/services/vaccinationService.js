/**
 * vaccinationService.js — Vaccination & growth API client (staff side)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Parents use modules/parent/services/parentService.js (/api/parent/health).
 */
import { api } from "./authService";

const BASE = "/api/vaccination";
const enc  = encodeURIComponent;

const vaccinationService = {
  /** { today, can: { mark, approve, edit, delete, export }, classes, schedule, ranges } */
  meta:         ()                     => api.get(`${BASE}/meta`).then(r => r.data),
  /** { today, children: [{ studentId, studentName, className, counts, overdue, dueNow, lastGrowth }] } */
  overview:     (classId)              => api.get(`${BASE}/overview`, { params: classId ? { classId } : {} }).then(r => r.data),
  pending:      ()                     => api.get(`${BASE}/pending`).then(r => r.data.records),
  /** { today, child, vaccines, counts, growth: { points, bands, sex, ageMonths } } */
  child:        (studentId)            => api.get(`${BASE}/children/${enc(studentId)}`).then(r => r.data),
  recordDose:   (studentId, data)      => api.post(`${BASE}/children/${enc(studentId)}/doses`, data).then(r => r.data.record),
  /** A whole card: [{ code, givenOn }] → { saved, skipped } */
  saveCard:     (studentId, doses, skipped = []) => api.post(`${BASE}/children/${enc(studentId)}/card`, { doses, skipped }).then(r => r.data),
  verifyAll:    (studentId)            => api.post(`${BASE}/children/${enc(studentId)}/verify-all`).then(r => r.data),
  /** Push parents of children with no card; { sent, already } */
  askParents:   (studentIds)           => api.post(`${BASE}/ask-parents`, studentIds ? { studentIds } : {}).then(r => r.data),
  verify:       (id)                   => api.post(`${BASE}/records/${enc(id)}/verify`).then(r => r.data.record),
  reject:       (id, reason)           => api.post(`${BASE}/records/${enc(id)}/reject`, { reason }).then(r => r.data.record),
  removeRecord: (id)                   => api.delete(`${BASE}/records/${enc(id)}`).then(r => r.data),
  photo:        (id)                   => api.get(`${BASE}/records/${enc(id)}/photo`).then(r => r.data.photo),
  /** { classId, className, date, rows: [{ studentId, studentName, current, previous }] } */
  sheet:        (classId, date)        => api.get(`${BASE}/growth/sheet`, { params: { classId, date } }).then(r => r.data),
  saveGrowth:   (date, entries)        => api.post(`${BASE}/growth`, { date, entries }).then(r => r.data.saved),
  removeGrowth: (id)                   => api.delete(`${BASE}/growth/${enc(id)}`).then(r => r.data),
  schedule:     ()                     => api.get(`${BASE}/schedule`).then(r => r.data),
  saveSchedule: (data)                 => api.put(`${BASE}/schedule`, data).then(r => r.data),
};

/** The server's reason, or a plain fallback. */
export const vaccinationError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default vaccinationService;
