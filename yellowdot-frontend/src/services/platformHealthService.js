/** platformHealthService.js — is KUE BOXS up, and what is broken (operators). */
import API_BASE_URL from "./api";
import { api } from "./authService";

const BASE = "/api/platform/health";

const platformHealthService = {
  /** { problems, outages, recording } */
  get:       () => api.get(BASE).then(r => r.data),
  /** { status, database }. Asked without the login, as the outside check does; a 503 is an answer too. */
  now:       () => fetch(`${API_BASE_URL}/api/health`, { cache: "no-store" }).then(r => r.json()),
  markFixed: id => api.post(`${BASE}/${encodeURIComponent(id)}/fixed`).then(r => r.data),
  /** { sent } */
  testAlert: () => api.post(`${BASE}/test-alert`).then(r => r.data),
};

export default platformHealthService;
