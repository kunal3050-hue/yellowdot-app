/**
 * homeActivityService.js — Home activities API client (staff side)
 * Parents use modules/parent/services/parentService.js (/api/parent/home-activities).
 */
import { api } from "./authService";
import { lighten, saveBlob } from "./studentDocumentService";

const BASE = "/api/home-activities";
const enc  = encodeURIComponent;

const homeActivityService = {
  /** { classes, areas, ageGroups, week, maxFiles, me, can: { create, edit, delete } } */
  meta:     ()                  => api.get(`${BASE}/meta`).then(r => r.data),
  library:  ()                  => api.get(`${BASE}/library`).then(r => r.data.activities),
  overview: (week)              => api.get(`${BASE}/overview`, { params: week ? { week } : {} }).then(r => r.data),
  /** { week, prevWeek, nextWeek, className, childCount, hasPlan, theme, activities, suggestions } */
  week:     (classId, week)     => api.get(BASE, { params: { classId, ...(week ? { week } : {}) } }).then(r => r.data),
  create:   (data)              => api.post(BASE, data).then(r => r.data.activity),
  update:   (id, data)          => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data.activity),
  remove:   (id)                => api.delete(`${BASE}/${enc(id)}`).then(r => r.data),
  send:     (classId, week)     => api.post(`${BASE}/send`, { classId, week }).then(r => r.data),
  /** { activity, children: [{ studentId, studentName, response | null }] } */
  answers:  (id)                => api.get(`${BASE}/${enc(id)}/responses`).then(r => r.data),
  photo:    (id, studentId)     => api.get(`${BASE}/${enc(id)}/responses/${enc(studentId)}/photo`).then(r => r.data.photo),
  react:    (id, studentId, d)  => api.post(`${BASE}/${enc(id)}/responses/${enc(studentId)}`, d).then(r => r.data.response),

  async addFile(id, file) {
    const { data } = await api.post(`${BASE}/${enc(id)}/files`, await lighten(file), {
      timeout: 120_000,
      headers: { "Content-Type": "application/octet-stream", "X-File-Name": enc(file.name || "") },
    });
    return data.activity;
  },
  removeFile: (id, fileId) => api.delete(`${BASE}/${enc(id)}/files/${enc(fileId)}`).then(r => r.data.activity),
  async openFile(id, file) {
    const { data } = await api.get(`${BASE}/${enc(id)}/files/${enc(file.id)}`, { responseType: "blob", timeout: 120_000 });
    saveBlob(data, file.fileName);
  },
};

/** The server's reason, or a plain fallback. */
export const homeActivityError = (e, fallback) => e?.response?.data?.error || fallback;

export default homeActivityService;
