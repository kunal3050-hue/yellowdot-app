/**
 * transportService.js — Transport API client (staff side)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Parents read their child's van through modules/parent/services/parentService.js.
 */
import { api } from "./authService";

const BASE = "/api/transport";
const enc  = encodeURIComponent;

const transportService = {
  /** { can: { edit, delete, run }, children: [{ studentId, name, className }], nearStopMeters, staleMs, school: { lat, lng } | null } */
  meta:        ()                    => api.get(`${BASE}/meta`).then(r => r.data),
  /** Where the school is; { lat: "", lng: "" } clears it. → { lat, lng } | null */
  setSchool:   (point)               => api.put(`${BASE}/school`, point).then(r => r.data.school),
  /** [route] with riders named */
  routes:      ()                    => api.get(`${BASE}/routes`).then(r => r.data.routes),
  createRoute: (data)                => api.post(`${BASE}/routes`, data).then(r => r.data),
  updateRoute: (id, data)            => api.put(`${BASE}/routes/${enc(id)}`, data).then(r => r.data),
  removeRoute: (id)                  => api.delete(`${BASE}/routes/${enc(id)}`).then(r => r.data),
  /** { date, today, trips: [trip] } — that day's trips and any still running */
  trips:       (date)                => api.get(`${BASE}/trips`, { params: date ? { date } : {} }).then(r => r.data),
  /** trip with its trail */
  trip:        (id)                  => api.get(`${BASE}/trips/${enc(id)}`).then(r => r.data),
  startTrip:   (routeId, direction)  => api.post(`${BASE}/trips`, { routeId, direction }).then(r => r.data),
  sendLocation:(id, pos)             => api.post(`${BASE}/trips/${enc(id)}/location`, pos).then(r => r.data),
  setRider:    (id, studentId, status) => api.put(`${BASE}/trips/${enc(id)}/riders/${enc(studentId)}`, { status }).then(r => r.data),
  endTrip:     (id, force = false)   => api.post(`${BASE}/trips/${enc(id)}/end`, { force }).then(r => r.data),
};

/** The server's reason, or a plain fallback. */
export const transportError = (e, fallback = "Something went wrong. Try again.") =>
  e?.response?.data?.error || fallback;

export default transportService;
