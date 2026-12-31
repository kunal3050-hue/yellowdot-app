import { api } from "./authService";

const get  = (url, params) => api.get(url, { params }).then(r => r.data);
const post = (url, body) => api.post(url, body).then(r => r.data);

const napService = {
  getStudents: () => get("/students"),

  /** Naps running now, and those of the last days that nobody ended. */
  getActiveNaps: () => get("/naps/active"),
  /** { studentIds } of the children in school now. */
  getPresent: () => get("/naps/present"),
  /** Newest first. Accepts { date, studentId, limit }. */
  getNapHistory: (params) => get("/naps/history", params),

  /** → { naps, alreadyAsleep } */
  startNaps: (studentIds, startTime) => post("/naps/start", { studentIds, startTime }),
  /** Possible for a few seconds; refused with 409 after that. */
  undo: (napIds) => post("/naps/undo", { napIds }),
  /** { napId, mood, notes, startTime?, endTime? } */
  wakeUp: (data) => post("/naps/wakeup", data),
};

export default napService;
