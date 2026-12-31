/**
 * schoolSignupService.js — new preschools joining through a link.
 * `open` and `send` are the public page's; the rest need an operator login.
 */
import { api } from "./authService";

const BASE = "/api/school-signups";
const PUBLIC = "/api/public/school-signup";
const enc = encodeURIComponent;
const one = r => r.data.signup;

export const signupError = (err, fallback) => err?.response?.data?.error || fallback;
export const signupLink = id => `${window.location.origin}/join/${id}`;

const schoolSignupService = {
  /** { status: open|changes|submitted|approved|closed, schoolName, offer, note?, details?, ownerEmail? } */
  open:    token          => api.get(`${PUBLIC}/${enc(token)}`).then(r => r.data),
  send:    (token, data)  => api.post(`${PUBLIC}/${enc(token)}`, data).then(r => r.data),

  list:    ()             => api.get(BASE).then(r => r.data.signups),
  create:  data           => api.post(BASE, data).then(one),
  approve: id             => api.post(`${BASE}/${enc(id)}/approve`, null, { timeout: 60_000 }).then(one),
  changes: (id, note)     => api.post(`${BASE}/${enc(id)}/changes`, { note }).then(one),
  cancel:  id             => api.post(`${BASE}/${enc(id)}/cancel`).then(one),
};

export default schoolSignupService;
