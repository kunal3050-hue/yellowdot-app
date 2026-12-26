/**
 * trainingService.js — Staff Training API client (my training, and managing it)
 */
import { api } from "./authService";

const BASE = "/api/training";
const MANAGE = `${BASE}/manage`;
const enc  = encodeURIComponent;
const pick = key => r => r.data[key];
const RAW  = { headers: { "Content-Type": "application/octet-stream" }, timeout: 120_000 };
const BLOB = { responseType: "blob", timeout: 120_000 };

const trainingService = {
  /** { expiringDays, maxLessons, maxQuestions, can: { manage, create, edit, delete } } */
  meta:        ()           => api.get(`${BASE}/meta`).then(r => r.data),
  /** { linked, today, required, courses, trainings, records, sessions } */
  mine:        ()           => api.get(`${BASE}/mine`).then(r => r.data),
  sendIn:      (data)       => api.post(`${BASE}/mine/records`, data).then(pick("record")),
  takeBack:    (id)         => api.delete(`${BASE}/mine/records/${enc(id)}`).then(r => r.data),
  course:      (id)         => api.get(`${BASE}/courses/${enc(id)}`).then(pick("course")),
  /** { passed, score, passMark, right, total, wrong, expiresOn } */
  submitQuiz:  (id, answers) => api.post(`${BASE}/courses/${enc(id)}/submit`, { answers }).then(pick("result")),
  lessonFile:  (id, lessonId) => api.get(`${BASE}/courses/${enc(id)}/lessons/${enc(lessonId)}/file`, BLOB).then(r => r.data),

  // Certificates: mine, or anyone's for a manager
  uploadCertificate: (id, file, { manage } = {}) =>
    api.put(`${manage ? MANAGE : `${BASE}/mine`}/records/${enc(id)}/certificate`, file, RAW).then(pick("record")),
  certificate: (id, { manage } = {}) => api.get(`${manage ? MANAGE : `${BASE}/mine`}/records/${enc(id)}/certificate`, BLOB).then(r => r.data),

  // Managing
  options:     ()           => api.get(`${MANAGE}/options`).then(r => r.data),
  compliance:  ()           => api.get(`${MANAGE}/compliance`).then(r => r.data),
  trainings:   (archived)   => api.get(`${MANAGE}/trainings`, { params: archived ? { archived: 1 } : {} }).then(pick("trainings")),
  saveTraining: (id, data)  => (id ? api.put(`${MANAGE}/trainings/${enc(id)}`, data) : api.post(`${MANAGE}/trainings`, data)).then(pick("training")),
  archive:     (id, archived) => api.post(`${MANAGE}/trainings/${enc(id)}/archive`, { archived }).then(pick("training")),
  saveCourse:  (id, data)   => api.put(`${MANAGE}/trainings/${enc(id)}/course`, data).then(pick("training")),
  uploadLessonFile: (id, lessonId, file) =>
    api.put(`${MANAGE}/trainings/${enc(id)}/course/lessons/${enc(lessonId)}/file`, file, { ...RAW, params: { name: file.name } }).then(pick("training")),
  records:     ()           => api.get(`${MANAGE}/records`).then(pick("records")),
  saveRecord:  (id, data)   => (id ? api.put(`${MANAGE}/records/${enc(id)}`, data) : api.post(`${MANAGE}/records`, data)).then(pick("record")),
  /** { ok, reason? } */
  check:       (id, body)   => api.post(`${MANAGE}/records/${enc(id)}/check`, body).then(pick("record")),
  removeRecord: (id)        => api.delete(`${MANAGE}/records/${enc(id)}`).then(r => r.data),
  sessions:    ()           => api.get(`${MANAGE}/sessions`).then(pick("sessions")),
  saveSession: (id, data)   => (id ? api.put(`${MANAGE}/sessions/${enc(id)}`, data) : api.post(`${MANAGE}/sessions`, data)).then(pick("session")),
  cancelSession: (id)       => api.post(`${MANAGE}/sessions/${enc(id)}/cancel`).then(pick("session")),
  attendance:  (id, attendedIds) => api.post(`${MANAGE}/sessions/${enc(id)}/attendance`, { attendedIds }).then(pick("session")),
};

/** The server's reason, or a plain fallback. */
export const trainingError = (e, fallback = "Something went wrong. Try again.") => e?.response?.data?.error || fallback;

export default trainingService;
