/**
 * studentAllocationService.js — Student Enrollment API client
 * Which class and batch each child is in. Uses the shared axios `api`
 * instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/academics/student-allocation";
const enc  = encodeURIComponent;

const studentAllocationService = {
  /** { children: [{id,name,photo,classId,className,batchId,batchName}], classes, batches (with children), canEdit, maxMove } */
  load:    ()          => api.get(BASE).then(r => r.data),
  /** { studentIds[], classId, batchId?, reason? } → { moved } */
  move:    (data)      => api.post(`${BASE}/move`, data).then(r => r.data),
  /** → { moves: [{from, to, reason, movedByName, movedAt}] } newest first */
  history: (studentId) => api.get(`${BASE}/history/${enc(studentId)}`).then(r => r.data),
  /** The signed-in teacher's classes → [{id, className, batchName, classRole, startTime, endTime, roomName, children}] */
  myClasses: ()        => api.get("/api/academics/my-classes").then(r => r.data.classes || []),
};

/** The server's reason for a refusal, or a fallback. */
export const enrolError = (e, fallback = "Something went wrong. Please try again.") =>
  e?.response?.data?.error || fallback;

export default studentAllocationService;
