/**
 * visitorService.js — Visitor Management API client
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const BASE = "/api/visitors";
const enc  = encodeURIComponent;

const visitorService = {
  /** { visits, from, to, today, types, maxRangeDays, maxParty }. No dates means today. */
  list:    ({ from, to } = {}) => api.get(BASE, { params: { from, to } }).then(r => r.data),
  /** { hosts: [{ userId, name, role }] } */
  hosts:   ()                  => api.get(`${BASE}/hosts`).then(r => r.data.hosts),
  /** { mode: "walk_in" | "book", name, phone, visitorType, purpose, ... } → { visit, hostTold } */
  create:  (data)              => api.post(BASE, data).then(r => r.data),
  update:  (id, data)          => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data.visit),
  /** → { visit, hostTold }: hostTold is false when there is no host, or the host signed them in. */
  signIn:  (id, data)          => api.post(`${BASE}/${enc(id)}/sign-in`, data).then(r => r.data),
  signOut: (id)                => api.post(`${BASE}/${enc(id)}/sign-out`).then(r => r.data.visit),
  cancel:  (id)                => api.post(`${BASE}/${enc(id)}/cancel`).then(r => r.data.visit),
};

/** The server's reason, or a plain fallback. */
export const visitorError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default visitorService;
