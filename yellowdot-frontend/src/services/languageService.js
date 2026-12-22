/**
 * languageService.js — app language API client (module 62).
 * Everyone's current language arrives with /api/auth/me; these change it.
 */
import { api } from "./authService";

const languageService = {
  /** Change my own language → { preferred, effective, school } */
  setMine:    (language) => api.put("/api/languages/me", { language }).then(r => r.data),
  /** Admin: the school's offered languages → { languages, school: { enabled, default } } */
  getSchool:  ()         => api.get("/api/languages/school").then(r => r.data),
  /** Admin: change them { enabled: [...], default } → same shape as getSchool */
  saveSchool: (data)     => api.put("/api/languages/school", data).then(r => r.data),
};

export default languageService;
