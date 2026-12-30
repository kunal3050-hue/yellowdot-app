/**
 * careService.js — Care & Hygiene API client (staff)
 * Uses the shared axios `api` instance from authService so tokens
 * are injected automatically via the request interceptor.
 */

import { api } from "./authService";

const get = (url, params) => api.get(url, { params }).then(r => r.data);

/** Records newest first. Accepts { date, studentId, from, to, type, limit }. */
export const getCareHistory = (params) => get("/api/care/history", params);
export const getCareSummary = (params) => get("/api/care/summary", params);
/** { studentIds } of the children in school now, and { everyoneCanCorrect }, the school's choice in Settings. */
export const getCarePresent = () => get("/api/care/present");

/** { studentIds, type, notes, loggedAt? } → { entries } */
export const logCare = (data) => api.post("/api/care", data).then(r => r.data);
/** Possible for a few seconds; refused with 409 after that. */
export const undoCare = (logIds) => api.post("/api/care/undo", { logIds }).then(r => r.data);
/** Fields that are left out stay as they are: { type?, notes?, loggedAt? } */
export const updateCare = (logId, data) => api.patch(`/api/care/${encodeURIComponent(logId)}`, data).then(r => r.data);
export const removeCare = (logId) => api.delete(`/api/care/${encodeURIComponent(logId)}`).then(r => r.data);
