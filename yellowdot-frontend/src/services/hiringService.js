/**
 * hiringService.js — Staff Hiring API client (openings, applicants, interviews)
 * and the two calls of the public apply page.
 */
import { api } from "./authService";

const BASE = "/api/hiring";
const enc  = encodeURIComponent;
const person = id => `${BASE}/applicants/${enc(id)}`;
const pick = key => r => r.data[key];

const hiringService = {
  /** { stages, openStages, sources, rejectReasons, employmentTypes, interviewModes, interviewResults, designations, interviewers, can } */
  meta:          ()          => api.get(`${BASE}/meta`).then(r => r.data),
  openings:      ()          => api.get(`${BASE}/openings`).then(pick("openings")),
  saveOpening:   (id, data)  => (id ? api.put(`${BASE}/openings/${enc(id)}`, data) : api.post(`${BASE}/openings`, data)).then(pick("opening")),
  removeOpening: (id)        => api.delete(`${BASE}/openings/${enc(id)}`).then(r => r.data),

  applicants:    (params)    => api.get(`${BASE}/applicants`, { params }).then(pick("applicants")),
  /** { applicant, activity, others } */
  applicant:     (id)        => api.get(person(id)).then(r => r.data),
  saveApplicant: (id, data)  => (id ? api.put(person(id), data) : api.post(`${BASE}/applicants`, data)).then(pick("applicant")),
  removeApplicant: (id)      => api.delete(person(id)).then(r => r.data),
  /** { stage, reason?, note? } */
  move:          (id, body)  => api.post(`${person(id)}/stage`, body).then(pick("applicant")),
  hire:          (id, staffId) => api.post(`${person(id)}/hire`, { staffId }).then(pick("applicant")),
  log:           (id, body)  => api.post(`${person(id)}/activity`, body).then(r => r.data),
  uploadCv:      (id, file)  => api.put(`${person(id)}/cv`, file, { headers: { "Content-Type": "application/octet-stream" }, timeout: 60_000 }).then(pick("applicant")),
  cvBlob:        (id)        => api.get(`${person(id)}/cv`, { responseType: "blob", timeout: 60_000 }).then(r => r.data),
  saveInterview: (id, interviewId, data) =>
    (interviewId ? api.put(`${person(id)}/interviews/${enc(interviewId)}`, data) : api.post(`${person(id)}/interviews`, data)).then(pick("applicant")),
  removeInterview: (id, interviewId) => api.delete(`${person(id)}/interviews/${enc(interviewId)}`).then(pick("applicant")),
  interviews:    ()          => api.get(`${BASE}/interviews`).then(pick("interviews")),

  // Public: no sign-in
  job:           (id)        => api.get(`/api/public/jobs/${enc(id)}`).then(pick("job")),
  apply:         (id, data)  => api.post(`/api/public/jobs/${enc(id)}/apply`, data, { timeout: 60_000 }).then(r => r.data),
};

/** The server's reason, or a plain fallback. */
export const hiringError = (e, fallback = "Something went wrong. Try again.") => e?.response?.data?.error || fallback;

export default hiringService;
