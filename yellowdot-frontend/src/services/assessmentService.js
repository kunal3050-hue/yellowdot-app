/**
 * assessmentService.js — Assessments & Progress Reports API client (staff side)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Parents read published reports through modules/parent/services/parentService.js.
 */
import { api } from "./authService";

const BASE = "/api/assessments";
const enc  = encodeURIComponent;

const assessmentService = {
  /** { settings, terms, currentTermId, ratings, areas, ageGroups, termCounts, classes, maxHighlights, canManage } */
  meta:         ()                   => api.get(`${BASE}/meta`).then(r => r.data),
  /** { termCount?, classAgeGroups?, hiddenSkillIds? } → settings */
  saveSettings: (data)               => api.put(`${BASE}/settings`, data).then(r => r.data.settings),
  skills:       ()                   => api.get(`${BASE}/skills`).then(r => r.data.skills),
  addSkill:     (data)               => api.post(`${BASE}/skills`, data).then(r => r.data.skill),
  removeSkill:  (id)                 => api.delete(`${BASE}/skills/${enc(id)}`).then(r => r.data),
  /** { class, term, ageGroup, rows: [{ studentId, studentName, status, progress, reportId }], counts } */
  classOverview: (classId, term)     => api.get(`${BASE}/classes/${enc(classId)}`, { params: { term } }).then(r => r.data),
  publishClass: (classId, term)      => api.post(`${BASE}/classes/${enc(classId)}/publish`, { term }).then(r => r.data),
  review:       (term)               => api.get(`${BASE}/review`, { params: { term } }).then(r => r.data.reports),
  /** { report, observations, term, canManage } */
  child:        (studentId, term)    => api.get(`${BASE}/children/${enc(studentId)}`, { params: { term } }).then(r => r.data),
  /** { ratings, areaRemarks, overallRemark, highlights: [observationId] } → report */
  save:         (studentId, term, data) => api.put(`${BASE}/children/${enc(studentId)}`, data, { params: { term } }).then(r => r.data.report),
  submit:       (id)                 => api.post(`${BASE}/reports/${enc(id)}/submit`).then(r => r.data.report),
  sendBack:     (id, note)           => api.post(`${BASE}/reports/${enc(id)}/return`, { note }).then(r => r.data.report),
  publish:      (id)                 => api.post(`${BASE}/reports/${enc(id)}/publish`).then(r => r.data.report),
  withdraw:     (id)                 => api.post(`${BASE}/reports/${enc(id)}/withdraw`).then(r => r.data.report),
  /** The report as a PDF Blob (any status: a preview). */
  pdf:          (id)                 => api.get(`${BASE}/reports/${enc(id)}/pdf`, { responseType: "blob", timeout: 60_000 }).then(r => r.data),
};

/** The server's reason, or a plain fallback. A Blob error body is not readable here. */
export const assessmentError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

/** Open a PDF Blob in a new tab (or download it where pop-ups are blocked). */
export function openPdf(blob, filename) {
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener");
  if (!win) {
    const a = document.createElement("a");
    a.href = url; a.download = filename || "progress-report.pdf";
    document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default assessmentService;
