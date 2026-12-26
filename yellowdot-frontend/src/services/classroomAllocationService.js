/**
 * classroomAllocationService.js — Classroom Allocation API client (rooms + allocations)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const ALLOC = "/api/academics/classroom-allocations";
const ROOMS = "/api/academics/classrooms";
const enc   = encodeURIComponent;
const data  = r => r.data;

const classroomAllocationService = {
  /** { rooms, allocations, classes: [{name,students}], maxCapacity } */
  load:             ()         => api.get(ALLOC).then(data),
  /** { classroomId, className, startTime?, endTime?, effectiveDate?, notes?, status? } → { allocation } */
  createAllocation: (body)     => api.post(ALLOC, body).then(data),
  updateAllocation: (id, body) => api.put(`${ALLOC}/${enc(id)}`, body).then(data),
  removeAllocation: (id)       => api.delete(`${ALLOC}/${enc(id)}`).then(data),
  /** { name, capacity, status? } → { room } */
  createRoom:       (body)     => api.post(ROOMS, body).then(data),
  updateRoom:       (id, body) => api.put(`${ROOMS}/${enc(id)}`, body).then(data),
  removeRoom:       (id)       => api.delete(`${ROOMS}/${enc(id)}`).then(data),
};

export default classroomAllocationService;
