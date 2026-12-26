/**
 * batchService.js — Batch Management API client
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/academics/batches";
const enc  = encodeURIComponent;

const batchService = {
  /** { batches, rooms, classes: [{name,students}], canEdit, maxCapacity } */
  load:   ()         => api.get(BASE).then(r => r.data),
  /** { code, name, className, startTime, endTime, capacity, classroomId?, description?, status? } → { batch } */
  create: (data)     => api.post(BASE, data).then(r => r.data),
  update: (id, data) => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data),
  remove: (id)       => api.delete(`${BASE}/${enc(id)}`).then(r => r.data),
};

export default batchService;
