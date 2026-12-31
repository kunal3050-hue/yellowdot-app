/** parentMessageService.js — WhatsApp & SMS API client (desktop only). */
import { api } from "./authService";

const M = "/api/parent-messages";

const parentMessageService = {
  /** { settings: {enabled, groups}, groups, connection, usage, canEdit } */
  meta:       ()       => api.get(`${M}/meta`).then(r => r.data),
  list:       to       => api.get(M, { params: { to } }).then(r => r.data),
  missing:    ()       => api.get(`${M}/missing`).then(r => r.data),
  save:       settings => api.put(`${M}/settings`, settings).then(r => r.data.settings),
  test:       phone    => api.post(`${M}/test`, { phone }).then(r => r.data.message),
  stops:      ()       => api.get(`${M}/stops`).then(r => r.data.stops),
  addStop:    phone    => api.post(`${M}/stops`, { phone }).then(r => r.data),
  removeStop: phone    => api.delete(`${M}/stops/${encodeURIComponent(phone)}`).then(r => r.data),
};

export const messageError = (e, fallback = "Something went wrong. Try again.") => e?.response?.data?.error || fallback;

export default parentMessageService;
