/**
 * trainingService.js — Staff Training (records, sessions, courses)
 * ─────────────────────────────────────────────────────────────────────
 * A training (first aid, POCSO, fire safety…) says who must have it and how
 * long it lasts. A record says an employee completed it. Records come from
 *
 *   office    typed in by a training manager
 *   self      sent in by the employee; "pending" until a manager confirms it
 *   session   written when attendance is marked on a training session
 *   course    written when the employee passes the training's own course
 *
 * and only confirmed ("verified") records count. For each employee and
 * required training the state is worked out on read, never stored:
 *   valid · expiring (within EXPIRING_DAYS) · expired · waiting · missing
 *
 * People are employees (staff/{staffId}), not logins: a helper or driver
 * with no login still needs a first-aid record.
 *
 * Collections
 *   trainings/{id}
 *     schoolId, name, notes, validityMonths (0 = never expires),
 *     requiredFor { everyone, roles[], designationIds[] },
 *     certificateRequired, status (active | archived),
 *     course { published, passMark, lessons [{ id, title, text, videoUrl,
 *     file { path, name, contentType, size } | null }],
 *     questions [{ id, text, options[], answer }] } | null,
 *     createdAt/By, updatedAt/By/ByName
 *   trainingRecords/{id}      (session and course records have fixed ids)
 *     schoolId, trainingId, trainingName, staffId, staffName, completedOn,
 *     expiresOn ("" = never), provider, note, source, sessionId, score,
 *     status (verified | pending | rejected), rejectReason,
 *     certificate { path, contentType, size } | null,
 *     createdAt/By/ByName, checkedAt/ByName
 *   trainingSessions/{id}
 *     schoolId, trainingId, trainingName, date, startTime, endTime, place,
 *     trainer, notes, staffIds[], attendedIds[], status (scheduled | done |
 *     cancelled), createdAt/By, updatedAt/By
 *
 * "==" queries only. Every lookup is school-scoped. The right answers to a
 * course's questions leave the server only for training managers.
 */

const crypto = require("node:crypto");
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const staffSvc = require("./staffService");
const store = require("./privateFileStore");

const trainings = () => db.collection("trainings");
const records   = () => db.collection("trainingRecords");
const sessions  = () => db.collection("trainingSessions");
const nowISO = () => new Date().toISOString();
const newId = () => crypto.randomBytes(6).toString("hex");

const EXPIRING_DAYS = 30;
const MAX_LESSONS = 20;
const MAX_QUESTIONS = 20;
const MAX_CERT_BYTES = 5 * 1024 * 1024;
const MAX_LESSON_FILE_BYTES = 10 * 1024 * 1024;
const LEFT = new Set(["inactive", "resigned", "terminated", "retired"]);
const ROLES = [
  { id: "teacher",      label: "Teachers" },
  { id: "reception",    label: "Reception" },
  { id: "accountant",   label: "Accountants" },
  { id: "center_admin", label: "Centre admins" },
  { id: "center_owner", label: "Owners" },
  { id: "admin",        label: "Principals / admins" },
];

class TrainingError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "TrainingError";
    this.status = status;
    this.code = code;
  }
}

// ── Small helpers ────────────────────────────────────────────────────

const line = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const para = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const idList = (v, max = 300) => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === "string" && x))].slice(0, max) : []);

function isRealDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** The same day `n` months on; 31 January + 1 month is the last of February. */
function addMonths(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate()))).toISOString().slice(0, 10);
}
const expiryFor = (training, completedOn) => (training.validityMonths ? addMonths(completedOn, training.validityMonths) : "");

/** What a file really is, from its first bytes. */
function sniff(buffer) {
  const starts = (...b) => b.every((x, i) => buffer[i] === x);
  if (starts(0x25, 0x50, 0x44, 0x46)) return { ext: "pdf", contentType: "application/pdf" };
  if (starts(0xff, 0xd8, 0xff)) return { ext: "jpg", contentType: "image/jpeg" };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { ext: "png", contentType: "image/png" };
  return null;
}
async function saveFile(folder, buffer, max) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new TrainingError("The file is empty.", 400, "NO_FILE");
  if (buffer.length > max) throw new TrainingError(`The file is too large. The limit is ${max / 1048576} MB.`, 413, "TOO_LARGE");
  const kind = sniff(buffer);
  if (!kind) throw new TrainingError("Use a PDF, JPG or PNG file.", 400, "BAD_FILE");
  const path = `${folder}/${newId()}.${kind.ext}`;
  await store.save(path, buffer, kind.contentType);
  return { path, contentType: kind.contentType, size: buffer.length };
}
const dropFile = path => (path ? store.remove(path).catch(e => console.error("[training] file not removed:", e.message)) : null);

// ── People ───────────────────────────────────────────────────────────

/** Employees working here now, with the role of their login when they have one. */
async function people(schoolId) {
  const [staff, users] = await Promise.all([
    staffSvc.getAll({ schoolId }),
    db.collection("users").where("schoolId", "==", schoolId).get(),
  ]);
  const logins = new Map(users.docs.map(d => [d.id, d.data()]));
  return staff.filter(s => s.active && !LEFT.has(s.employmentStatus)).map(s => {
    const u = logins.get(s.linkedUserId) || {};
    return {
      staffId: s.staffId, name: s.displayName || "Employee", designationId: s.designationId, designationName: s.designationName,
      role: u.role || s.role || "", roleId: u.roleId || "", userId: u.role ? s.linkedUserId : "",
    };
  });
}

function mustHave(training, person) {
  const r = training.requiredFor;
  return r.everyone || r.roles.includes(person.role) || (!!person.roleId && r.roles.includes(person.roleId))
    || (!!person.designationId && r.designationIds.includes(person.designationId));
}

// ── Trainings ────────────────────────────────────────────────────────

function shapeTraining(id, d) {
  const r = d.requiredFor || {};
  return {
    id, name: d.name || "", notes: d.notes || "", validityMonths: d.validityMonths || 0,
    requiredFor: { everyone: !!r.everyone, roles: r.roles || [], designationIds: r.designationIds || [] },
    certificateRequired: !!d.certificateRequired, status: d.status || "active", course: d.course || null,
    updatedAt: d.updatedAt || "", updatedByName: d.updatedByName || "",
  };
}

const publicFile = f => (f ? { name: f.name || "", contentType: f.contentType, size: f.size } : null);

/** For a manager's screen: the course with its answers, without storage paths. */
function forManager(t) {
  if (!t.course) return t;
  return { ...t, course: { ...t.course, lessons: t.course.lessons.map(l => ({ ...l, file: publicFile(l.file) })) } };
}

async function allTrainings(schoolId) {
  const snap = await trainings().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeTraining(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
}
const listTrainings = async (schoolId, { archived = false } = {}) =>
  (await allTrainings(schoolId)).filter(t => archived || t.status === "active").map(forManager);

async function requireTraining(schoolId, id) {
  const doc = await trainings().doc(String(id || "-")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new TrainingError("That training was not found.", 404, "NOT_FOUND");
  return shapeTraining(doc.id, doc.data());
}

async function cleanTraining(schoolId, input = {}) {
  const name = line(input.name, 80);
  if (!name) throw new TrainingError("Give the training a name.", 400, "NO_NAME");
  const validityMonths = Number(input.validityMonths || 0);
  if (!Number.isInteger(validityMonths) || validityMonths < 0 || validityMonths > 120) {
    throw new TrainingError("How long it lasts should be 0 to 120 months.", 400, "BAD_VALIDITY");
  }
  const want = input.requiredFor || {};
  const designationIds = idList(want.designationIds, 50);
  if (designationIds.length) {
    const docs = await Promise.all(designationIds.map(id => db.collection("designations").doc(id).get()));
    if (docs.some(d => !d.exists || d.data().schoolId !== schoolId)) throw new TrainingError("One of the designations was not found.", 404, "NOT_FOUND");
  }
  return {
    name, validityMonths, notes: para(input.notes, 1000), certificateRequired: input.certificateRequired === true,
    requiredFor: { everyone: want.everyone === true, roles: ROLES.map(r => r.id).filter(r => idList(want.roles).includes(r)), designationIds },
  };
}

const stamp = actor => ({ updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name });

async function createTraining(schoolId, input, actor) {
  const clean = await cleanTraining(schoolId, input);
  const ref = trainings().doc();
  const doc = { schoolId, ...clean, status: "active", course: null, createdAt: nowISO(), createdBy: actor.id, ...stamp(actor) };
  await ref.set(doc);
  return shapeTraining(ref.id, doc);
}

/** Records keep the expiry they were given: a new validity applies from now on. */
async function updateTraining(schoolId, id, input, actor) {
  await requireTraining(schoolId, id);
  await trainings().doc(id).update({ ...(await cleanTraining(schoolId, input)), ...stamp(actor) });
  return forManager(await requireTraining(schoolId, id));
}

async function setArchived(schoolId, id, archived, actor) {
  await requireTraining(schoolId, id);
  await trainings().doc(id).update({ status: archived ? "archived" : "active", ...stamp(actor) });
  return forManager(await requireTraining(schoolId, id));
}

// ── Courses ──────────────────────────────────────────────────────────

const keepId = (v, seen) => {
  const id = typeof v === "string" && /^[a-z0-9]{4,24}$/i.test(v) && !seen.has(v) ? v : newId();
  seen.add(id);
  return id;
};

function cleanVideo(v) {
  const s = line(v, 300);
  if (!s) return "";
  try { if (new URL(s).protocol === "https:") return s; } catch { /* reported below */ }
  throw new TrainingError("A video link should start with https://", 400, "BAD_LINK");
}

function cleanCourse(input = {}, before) {
  const rawLessons = Array.isArray(input.lessons) ? input.lessons : [];
  const rawQuestions = Array.isArray(input.questions) ? input.questions : [];
  if (rawLessons.length > MAX_LESSONS) throw new TrainingError(`A course can have at most ${MAX_LESSONS} lessons.`, 400, "TOO_MANY");
  if (rawQuestions.length > MAX_QUESTIONS) throw new TrainingError(`A course can have at most ${MAX_QUESTIONS} questions.`, 400, "TOO_MANY");
  const files = new Map((before?.lessons || []).map(l => [l.id, l.file || null]));
  const seen = new Set();
  const lessons = rawLessons.map((l, i) => {
    const title = line(l?.title, 120);
    if (!title) throw new TrainingError(`Lesson ${i + 1} needs a title.`, 400, "NO_TITLE");
    const id = keepId(l.id, seen);
    return { id, title, text: para(l.text, 8000), videoUrl: cleanVideo(l.videoUrl), file: l.removeFile === true ? null : files.get(id) || null };
  });
  const questions = rawQuestions.map((q, i) => {
    const text = line(q?.text, 300);
    const options = (Array.isArray(q?.options) ? q.options : []).map(o => line(o, 160));
    if (!text) throw new TrainingError(`Question ${i + 1} needs some text.`, 400, "NO_TITLE");
    if (options.length < 2 || options.length > 5 || options.some(o => !o)) {
      throw new TrainingError(`Question ${i + 1} needs 2 to 5 answers, none empty.`, 400, "BAD_OPTIONS");
    }
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= options.length) {
      throw new TrainingError(`Mark the right answer to question ${i + 1}.`, 400, "NO_ANSWER");
    }
    return { id: keepId(q.id, seen), text, options, answer: q.answer };
  });
  const passMark = Number(input.passMark ?? 80);
  if (!Number.isInteger(passMark) || passMark < 1 || passMark > 100) throw new TrainingError("The pass mark should be 1 to 100.", 400, "BAD_MARK");
  const published = input.published === true;
  if (published && (!lessons.length || !questions.length)) {
    throw new TrainingError("Add at least one lesson and one question before publishing.", 400, "NOT_READY");
  }
  return { published, passMark, lessons, questions };
}

async function saveCourse(schoolId, id, input, actor) {
  const before = await requireTraining(schoolId, id);
  const course = cleanCourse(input, before.course);
  await trainings().doc(id).update({ course, ...stamp(actor) });
  const kept = new Set(course.lessons.map(l => l.file?.path).filter(Boolean));
  await Promise.all((before.course?.lessons || []).filter(l => l.file && !kept.has(l.file.path)).map(l => dropFile(l.file.path)));
  return forManager(await requireTraining(schoolId, id));
}

async function saveLessonFile(schoolId, id, lessonId, buffer, name, actor) {
  const t = await requireTraining(schoolId, id);
  const lesson = t.course?.lessons.find(l => l.id === lessonId);
  if (!lesson) throw new TrainingError("Save the lesson first, then add its file.", 404, "NOT_FOUND");
  const file = { ...(await saveFile(`training-lessons/${schoolId}/${id}`, buffer, MAX_LESSON_FILE_BYTES)), name: line(name, 120) };
  const lessons = t.course.lessons.map(l => (l.id === lessonId ? { ...l, file } : l));
  await trainings().doc(id).update({ course: { ...t.course, lessons }, ...stamp(actor) });
  await dropFile(lesson.file?.path);
  return forManager(await requireTraining(schoolId, id));
}

const isOpenCourse = t => t.status === "active" && !!t.course?.published;

async function readLessonFile(schoolId, id, lessonId, { isManager }) {
  const t = await requireTraining(schoolId, id);
  const file = t.course?.lessons.find(l => l.id === lessonId)?.file;
  if (!file || (!isManager && !isOpenCourse(t))) throw new TrainingError("That file was not found.", 404, "NOT_FOUND");
  return { buffer: await store.read(file.path), contentType: file.contentType };
}

async function requireCourse(schoolId, id) {
  const t = await requireTraining(schoolId, id);
  if (!isOpenCourse(t)) throw new TrainingError("That course is not available.", 404, "NOT_FOUND");
  return t;
}

/** The course as an employee sees it: no answers. */
async function takeCourse(schoolId, id) {
  const t = await requireCourse(schoolId, id);
  return {
    trainingId: t.id, name: t.name, notes: t.notes, passMark: t.course.passMark,
    lessons: t.course.lessons.map(l => ({ ...l, file: publicFile(l.file) })),
    questions: t.course.questions.map(({ id: qid, text, options }) => ({ id: qid, text, options })),
  };
}

/** Marked here. Passing writes a verified record dated today. */
async function submitQuiz(schoolId, id, answers, person) {
  const t = await requireCourse(schoolId, id);
  const given = answers && typeof answers === "object" ? answers : {};
  const { questions, passMark } = t.course;
  if (questions.some(q => !Number.isInteger(given[q.id]))) throw new TrainingError("Answer every question first.", 400, "INCOMPLETE");
  const wrong = questions.filter(q => given[q.id] !== q.answer).map(q => q.id);
  const right = questions.length - wrong.length;
  const score = Math.round((right / questions.length) * 100);
  const passed = right * 100 >= passMark * questions.length;   // not the rounded score: 79.6% is not 80%
  let expiresOn = "";
  if (passed) {
    const completedOn = schoolToday();
    expiresOn = expiryFor(t, completedOn);
    await records().doc(`course_${t.id}_${person.staffId}_${completedOn}`).set(newRecord({
      schoolId, training: t, person, completedOn, expiresOn, source: "course", score, provider: "In-app course",
      actor: { id: person.staffId, name: person.name },
    }));
  }
  return { passed, score, passMark, right, total: questions.length, wrong, expiresOn };
}

// ── Records ──────────────────────────────────────────────────────────

function newRecord({ schoolId, training, person, completedOn, expiresOn, provider = "", note = "", source, sessionId = "", score = null, status = "verified", actor }) {
  return {
    schoolId, trainingId: training.id, trainingName: training.name, staffId: person.staffId, staffName: person.name,
    completedOn, expiresOn, provider, note, source, sessionId, score, status, rejectReason: "", certificate: null,
    createdAt: nowISO(), createdBy: actor.id, createdByName: actor.name, checkedAt: "", checkedByName: "",
  };
}

function shapeRecord(id, d) {
  return {
    id, trainingId: d.trainingId, trainingName: d.trainingName || "", staffId: d.staffId, staffName: d.staffName || "",
    completedOn: d.completedOn || "", expiresOn: d.expiresOn || "", provider: d.provider || "", note: d.note || "",
    source: d.source || "office", sessionId: d.sessionId || "", score: d.score ?? null, status: d.status || "verified",
    rejectReason: d.rejectReason || "", certificate: d.certificate ? { contentType: d.certificate.contentType, size: d.certificate.size } : null,
    createdAt: d.createdAt || "", createdByName: d.createdByName || "", checkedByName: d.checkedByName || "",
  };
}

async function allRecords(schoolId) {
  const snap = await records().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeRecord(d.id, d.data())).sort((a, b) => b.completedOn.localeCompare(a.completedOn) || b.createdAt.localeCompare(a.createdAt));
}

async function requireRecord(schoolId, id) {
  const doc = await records().doc(String(id || "-")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new TrainingError("That training record was not found.", 404, "NOT_FOUND");
  return { raw: doc.data(), r: shapeRecord(doc.id, doc.data()) };
}

function cleanDates(training, input) {
  if (!isRealDate(input.completedOn)) throw new TrainingError("Pick the date it was completed.", 400, "BAD_DATE");
  if (input.completedOn > schoolToday()) throw new TrainingError("The date it was completed cannot be in the future.", 400, "BAD_DATE");
  const given = line(input.expiresOn, 10);
  if (given && !isRealDate(given)) throw new TrainingError("The expiry is not a real date.", 400, "BAD_DATE");
  if (given && given <= input.completedOn) throw new TrainingError("The expiry should be after the date it was completed.", 400, "BAD_DATE");
  return { completedOn: input.completedOn, expiresOn: given || expiryFor(training, input.completedOn) };
}

async function requireActive(schoolId, trainingId) {
  const t = await requireTraining(schoolId, trainingId);
  if (t.status !== "active") throw new TrainingError("This training is archived.", 409, "ARCHIVED");
  return t;
}

async function addRecord(schoolId, person, input, { source, status }, actor) {
  const t = await requireActive(schoolId, input?.trainingId);
  const doc = newRecord({
    schoolId, training: t, person, ...cleanDates(t, input), provider: line(input.provider, 120), note: line(input.note, 300), source, status, actor,
  });
  const ref = records().doc();
  await ref.set(doc);
  return shapeRecord(ref.id, doc);
}

async function createRecord(schoolId, input, actor) {
  const person = (await people(schoolId)).find(p => p.staffId === input?.staffId);
  if (!person) throw new TrainingError("Pick an employee who works here.", 400, "BAD_STAFF");
  return addRecord(schoolId, person, input, { source: "office", status: "verified" }, actor);
}

const sendIn = (schoolId, person, input) =>
  addRecord(schoolId, person, input, { source: "self", status: "pending" }, { id: person.staffId, name: person.name });

async function updateRecord(schoolId, id, input = {}) {
  const { r } = await requireRecord(schoolId, id);
  const t = await requireTraining(schoolId, r.trainingId);
  // A new completion date moves the expiry with it unless one is given.
  const moved = input.completedOn !== undefined && input.completedOn !== r.completedOn;
  const dates = cleanDates(t, { completedOn: input.completedOn ?? r.completedOn, expiresOn: input.expiresOn ?? (moved ? "" : r.expiresOn) });
  await records().doc(id).update({
    ...dates, provider: input.provider === undefined ? r.provider : line(input.provider, 120), note: input.note === undefined ? r.note : line(input.note, 300),
  });
  return (await requireRecord(schoolId, id)).r;
}

/** Confirm what an employee sent in, or send it back with a reason. */
async function checkRecord(schoolId, id, { ok, reason } = {}, actor) {
  const { r } = await requireRecord(schoolId, id);
  if (r.status !== "pending") throw new TrainingError("This record has already been checked.", 409, "CHECKED");
  const rejectReason = ok === true ? "" : line(reason, 200);
  if (ok !== true && !rejectReason) throw new TrainingError("Say why it is being sent back.", 400, "NO_REASON");
  await records().doc(id).update({ status: ok === true ? "verified" : "rejected", rejectReason, checkedAt: nowISO(), checkedByName: actor.name });
  return (await requireRecord(schoolId, id)).r;
}

/** `ownerStaffId` set: the employee, who may touch only what is not confirmed yet. */
async function guardOwner(schoolId, id, ownerStaffId) {
  const found = await requireRecord(schoolId, id);
  if (ownerStaffId !== undefined) {
    if (found.r.staffId !== ownerStaffId) throw new TrainingError("That training record was not found.", 404, "NOT_FOUND");
    if (found.r.status === "verified") throw new TrainingError("This record is confirmed. Ask the office to change it.", 409, "CHECKED");
  }
  return found;
}

async function deleteRecord(schoolId, id, { ownerStaffId } = {}) {
  const { raw } = await guardOwner(schoolId, id, ownerStaffId);
  await records().doc(id).delete();
  await dropFile(raw.certificate?.path);
  return { ok: true, id };
}

async function saveCertificate(schoolId, id, buffer, { ownerStaffId } = {}) {
  const { raw } = await guardOwner(schoolId, id, ownerStaffId);
  const certificate = await saveFile(`training-certificates/${schoolId}/${id}`, buffer, MAX_CERT_BYTES);
  await records().doc(id).update({ certificate });
  await dropFile(raw.certificate?.path);
  return (await requireRecord(schoolId, id)).r;
}

async function readCertificate(schoolId, id, { ownerStaffId } = {}) {
  const { raw, r } = await requireRecord(schoolId, id);
  if (!raw.certificate || (ownerStaffId !== undefined && r.staffId !== ownerStaffId)) {
    throw new TrainingError("There is no certificate for this record.", 404, "NOT_FOUND");
  }
  return { buffer: await store.read(raw.certificate.path), contentType: raw.certificate.contentType };
}

// ── Who is missing what ──────────────────────────────────────────────

const lasts = r => r.expiresOn || "9999-12-31";

/** One employee's state for one training, from their records for it. */
function stateOf(list, today = schoolToday()) {
  const best = list.filter(r => r.status === "verified").sort((a, b) => lasts(b).localeCompare(lasts(a)))[0];
  const waiting = list.some(r => r.status === "pending");
  const base = { recordId: best?.id || "", completedOn: best?.completedOn || "", expiresOn: best?.expiresOn || "", waiting };
  if (best && lasts(best) >= today) {
    return { ...base, state: best.expiresOn && best.expiresOn <= addDays(today, EXPIRING_DAYS) ? "expiring" : "valid" };
  }
  return { ...base, state: waiting ? "waiting" : best ? "expired" : "missing" };
}

function groupRecords(list) {
  const map = new Map();
  list.forEach(r => {
    const key = `${r.staffId}|${r.trainingId}`;
    map.set(key, [...(map.get(key) || []), r]);
  });
  return (staffId, trainingId) => map.get(`${staffId}|${trainingId}`) || [];
}

async function compliance(schoolId, today = schoolToday()) {
  const [team, all, recs] = await Promise.all([people(schoolId), allTrainings(schoolId), allRecords(schoolId)]);
  const required = all.filter(t => t.status === "active" && (t.requiredFor.everyone || t.requiredFor.roles.length || t.requiredFor.designationIds.length));
  const of = groupRecords(recs);
  const rows = [];
  for (const p of team) {
    for (const t of required) {
      if (mustHave(t, p)) rows.push({ staffId: p.staffId, staffName: p.name, designationName: p.designationName, userId: p.userId, trainingId: t.id, trainingName: t.name, ...stateOf(of(p.staffId, t.id), today) });
    }
  }
  const totals = { valid: 0, expiring: 0, expired: 0, waiting: 0, missing: 0 };
  rows.forEach(r => { totals[r.state] += 1; });
  return {
    trainings: required.map(t => ({ id: t.id, name: t.name })),
    rows: rows.sort((a, b) => a.staffName.localeCompare(b.staffName) || a.trainingName.localeCompare(b.trainingName)),
    totals: { ...totals, total: rows.length, toCheck: recs.filter(r => r.status === "pending").length },
  };
}

// ── Sessions ─────────────────────────────────────────────────────────

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function shapeSession(id, d) {
  return {
    id, trainingId: d.trainingId, trainingName: d.trainingName || "", date: d.date || "", startTime: d.startTime || "", endTime: d.endTime || "",
    place: d.place || "", trainer: d.trainer || "", notes: d.notes || "", staffIds: d.staffIds || [], attendedIds: d.attendedIds || [],
    status: d.status || "scheduled",
  };
}

async function listSessions(schoolId) {
  const snap = await sessions().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeSession(d.id, d.data())).sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));
}

async function requireSession(schoolId, id) {
  const doc = await sessions().doc(String(id || "-")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new TrainingError("That session was not found.", 404, "NOT_FOUND");
  return shapeSession(doc.id, doc.data());
}

/**
 * Create, or change one not held yet. Returns the session and who needs to
 * hear: everyone when it is new or its date or time moved, else those added.
 */
async function saveSession(schoolId, id, input = {}, actor) {
  const before = id ? await requireSession(schoolId, id) : null;
  if (before && before.status !== "scheduled") throw new TrainingError("This session can no longer be changed.", 409, "CLOSED");
  const t = before && before.trainingId === input.trainingId ? await requireTraining(schoolId, input.trainingId) : await requireActive(schoolId, input.trainingId);
  if (!isRealDate(input.date)) throw new TrainingError("Pick the date of the session.", 400, "BAD_DATE");
  const startTime = line(input.startTime, 5), endTime = line(input.endTime, 5);
  if (!TIME_RE.test(startTime)) throw new TrainingError("Set the start time.", 400, "BAD_TIME");
  if (endTime && (!TIME_RE.test(endTime) || endTime <= startTime)) throw new TrainingError("The end time should be after the start.", 400, "BAD_TIME");
  const staffIds = idList(input.staffIds);
  if (!staffIds.length) throw new TrainingError("Pick who should come.", 400, "NO_STAFF");
  const known = new Set([...(await people(schoolId)).map(p => p.staffId), ...(before?.staffIds || [])]);
  if (staffIds.some(s => !known.has(s))) throw new TrainingError("One of the people picked does not work here.", 400, "BAD_STAFF");
  const clean = {
    trainingId: t.id, trainingName: t.name, date: input.date, startTime, endTime, place: line(input.place, 120),
    trainer: line(input.trainer, 120), notes: para(input.notes, 1000), staffIds, ...stamp(actor),
  };
  const ref = id ? sessions().doc(id) : sessions().doc();
  if (before) await ref.update(clean);
  else await ref.set({ schoolId, ...clean, attendedIds: [], status: "scheduled", createdAt: nowISO(), createdBy: actor.id });
  const moved = !before || before.date !== clean.date || before.startTime !== startTime;
  return { session: await requireSession(schoolId, ref.id), tell: moved ? staffIds : staffIds.filter(s => !before.staffIds.includes(s)) };
}

async function cancelSession(schoolId, id, actor) {
  const s = await requireSession(schoolId, id);
  if (s.status !== "scheduled") throw new TrainingError("Only a session not held yet can be cancelled.", 409, "CLOSED");
  await sessions().doc(id).update({ status: "cancelled", ...stamp(actor) });
  return requireSession(schoolId, id);
}

/**
 * Who came. Each attendee gets a record with a fixed id, so marking again
 * corrects: records appear for those added and go for those removed. A
 * record already there is left alone, with any certificate added since.
 */
async function markAttendance(schoolId, id, attendedIds, actor) {
  const s = await requireSession(schoolId, id);
  if (s.status === "cancelled") throw new TrainingError("This session was cancelled.", 409, "CLOSED");
  if (s.date > schoolToday()) throw new TrainingError("Mark who came on the day or after.", 400, "TOO_EARLY");
  const came = idList(attendedIds).filter(x => s.staffIds.includes(x));
  const t = await requireTraining(schoolId, s.trainingId);
  const everyone = await staffSvc.getAll({ schoolId, includeDeleted: true });
  const nameOf = staffId => everyone.find(p => p.staffId === staffId)?.displayName || "Employee";
  for (const staffId of s.staffIds) {
    const recordId = `session_${id}_${staffId}`;
    const exists = (await records().doc(recordId).get()).exists;
    if (came.includes(staffId) && !exists) {
      await records().doc(recordId).set(newRecord({
        schoolId, training: t, person: { staffId, name: nameOf(staffId) }, completedOn: s.date, expiresOn: expiryFor(t, s.date),
        provider: s.trainer, source: "session", sessionId: id, actor,
      }));
    } else if (!came.includes(staffId) && exists) {
      await deleteRecord(schoolId, recordId);
    }
  }
  await sessions().doc(id).update({ attendedIds: came, status: "done", ...stamp(actor) });
  return requireSession(schoolId, id);
}

// ── My training ──────────────────────────────────────────────────────

/** The caller as an employee, or null when no employee record is linked. */
async function personOf(user) {
  const s = await staffSvc.getForUser(user, user.schoolId);
  if (!s || s.deletedAt) return null;
  return { staffId: s.staffId, name: s.displayName || user.name || "Employee", designationId: s.designationId, role: user.role, roleId: user.roleId || "" };
}

async function mine(schoolId, person) {
  const today = schoolToday();
  const [all, recs, sess] = await Promise.all([allTrainings(schoolId), allRecords(schoolId), listSessions(schoolId)]);
  const active = all.filter(t => t.status === "active");
  const own = person ? recs.filter(r => r.staffId === person.staffId) : [];
  const stateFor = t => stateOf(own.filter(r => r.trainingId === t.id), today);
  return {
    linked: !!person,
    today,
    required: person ? active.filter(t => mustHave(t, person)).map(t => ({
      trainingId: t.id, name: t.name, notes: t.notes, certificateRequired: t.certificateRequired, hasCourse: isOpenCourse(t), ...stateFor(t),
    })) : [],
    courses: active.filter(isOpenCourse).map(t => ({
      trainingId: t.id, name: t.name, lessons: t.course.lessons.length, questions: t.course.questions.length, state: stateFor(t).state,
    })),
    trainings: active.map(t => ({ id: t.id, name: t.name, certificateRequired: t.certificateRequired })),
    records: own,
    sessions: person ? sess.filter(s => s.status === "scheduled" && s.date >= today && s.staffIds.includes(person.staffId)).reverse()
      .map(({ id, trainingName, date, startTime, endTime, place, trainer, notes }) => ({ id, trainingName, date, startTime, endTime, place, trainer, notes })) : [],
  };
}

module.exports = {
  ROLES, EXPIRING_DAYS, MAX_LESSONS, MAX_QUESTIONS, MAX_CERT_BYTES, MAX_LESSON_FILE_BYTES, TrainingError,
  addDays, addMonths, stateOf, people,
  listTrainings, createTraining, updateTraining, setArchived,
  saveCourse, saveLessonFile, readLessonFile, takeCourse, submitQuiz,
  allRecords, createRecord, sendIn, updateRecord, checkRecord, deleteRecord, saveCertificate, readCertificate,
  compliance, listSessions, saveSession, cancelSession, markAttendance, personOf, mine,
};
