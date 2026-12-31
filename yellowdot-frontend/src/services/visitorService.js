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
  /** The desk's working list: { visits (on site, booked, recently missed), pending, today }. */
  board:   ()                  => api.get(`${BASE}/board`).then(r => r.data),
  /** { hosts: [{ userId, name, role }] } */
  hosts:   ()                  => api.get(`${BASE}/hosts`).then(r => r.data.hosts),
  /** { mode: "walk_in" | "book", name, phone, visitorType, purpose, ... } → { visit, hostTold } */
  create:  (data)              => api.post(BASE, data).then(r => r.data),
  /** Who has come before with this number: [{ name, visitorType, company, vehicleNumber, lastDay, here }] */
  find:    (phone)             => api.post(`${BASE}/find`, { phone }).then(r => r.data.people),
  update:  (id, data)          => api.put(`${BASE}/${enc(id)}`, data).then(r => r.data.visit),
  /** → { visit, hostTold }: hostTold is false when there is no host, or the host signed them in. */
  signIn:  (id, data)          => api.post(`${BASE}/${enc(id)}/sign-in`, data).then(r => r.data),
  /** → { visit, isHost }: isHost when the person signing them out is the one they came to see. */
  signOut: (id)                => api.post(`${BASE}/${enc(id)}/sign-out`).then(r => r.data),
  cancel:  (id)                => api.post(`${BASE}/${enc(id)}/cancel`).then(r => r.data.visit),
  /** The signed-in person's own visitors: here now, or remarks owed. Any staff. */
  mine:    ()                  => api.get("/api/my-visitors").then(r => r.data.visits),
  addRemarks: (id, remarks)    => api.post(`/api/my-visitors/${enc(id)}/remarks`, { remarks }).then(r => r.data.visit),
};

/** The server's reason, or a plain fallback. */
export const visitorError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default visitorService;
