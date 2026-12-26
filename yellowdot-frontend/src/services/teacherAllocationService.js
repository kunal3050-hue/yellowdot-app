/**
 * teacherAllocationService.js — Teacher Allocation API client
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/academics/teacher-allocations";
const enc  = encodeURIComponent;

const teacherAllocationService = {
  /** { allocations, teachers: [{userId,name,role}], classes: [{id,name,students,status}], batches: [{id,name,classId,startTime,endTime,status}] } */
  load:   ()             => api.get(BASE).then(r => r.data),
  /** { userId, classId, batchId?, classRole? ("lead"|"assistant"), startTime?, endTime?, effectiveDate?, notes?, status? } → { allocation } */
  create: (data)         => api.post(BASE, data).then(r => r.data),
  update: (id, data)     => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data),
  remove: (id)           => api.delete(`${BASE}/${enc(id)}`).then(r => r.data),
};

/** The server's reason for a refused request, or a generic one. */
export function allocationError(err) {
  return err?.response?.data?.error || "Could not reach the server. Please try again.";
}

export default teacherAllocationService;
