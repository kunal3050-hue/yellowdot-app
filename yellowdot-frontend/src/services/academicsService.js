/**
 * academicsService.js (frontend)
 * The school's active classes, for the class pickers on Holidays, Notices,
 * Announcements, Events, PTM and Certificates. Classes are set up on the
 * Classes page (classService.js); an empty list means none are yet.
 */

import { api } from "./authService";

const getClasses = () =>
  api.get("/api/academics/classes")
    .then(r => r.data.classes || [])
    .catch(() => []);

export default { getClasses };
