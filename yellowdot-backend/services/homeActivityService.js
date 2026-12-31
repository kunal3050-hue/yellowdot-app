/**
 * homeActivityService.js — Home activities (module 57)
 * ─────────────────────────────────────────────────────────────────────
 * Each week a teacher sends a class a few simple things to try at home. The
 * app suggests ones that follow the class's lesson plan for the week; the
 * teacher adds them, changes the words, writes their own and attaches
 * worksheets. Nothing reaches a parent until the teacher taps Send.
 *
 * Parents mark an activity done, with an optional photo and note. Staff see
 * who has done it and can answer with a heart or a short reply.
 *
 * Collections
 *   homeActivities/{id}
 *     schoolId, centerId, classId, className, week (its Monday),
 *     title, learningArea, durationMins, materials, steps, libraryId,
 *     files: [{ id, fileName, contentType, size, path }]  (at most MAX_FILES),
 *     status "draft" | "sent", sentAt/By/ByName,
 *     createdAt/By/ByName, updatedAt/By/ByName
 *   homeActivityResponses/{activityId}__{studentId}     one per child
 *     schoolId, activityId, studentId, week, note, hasPhoto,
 *     doneAt, doneBy, doneByName, heart, reply, repliedAt, repliedByName
 *   homeActivityPhotos/{activityId}__{studentId}
 *     photo (inline base64, same size rule as gate photos), schoolId, studentId
 *   homeActivityReminders/{schoolId}__{studentId}__{week}   see homeActivityReminders.js
 *
 * Worksheets live in privateFileStore, so the only way to one is a route that
 * has checked who is asking. Only "==" queries: no composite index is needed.
 * Every lookup is school-scoped; another school's id answers 404.
 */

const { randomUUID } = require("node:crypto");
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { photoTooLarge } = require("../utils/photo");
const lessons = require("./lessonPlanService");
const timetable = require("./timetableService");
const store = require("./privateFileStore");
const { sniff, cleanName } = require("./studentDocumentService");
const { HOME_LIBRARY } = require("./homeActivityLibrary");

const activities = () => db.collection("homeActivities");
const responses  = () => db.collection("homeActivityResponses");
const photos     = () => db.collection("homeActivityPhotos");
const nowISO = () => new Date().toISOString();

const MAX_FILES       = 3;
const MAX_FILE_BYTES  = 10 * 1024 * 1024;
const MAX_PER_WEEK    = 10;
const SUGGESTIONS     = 6;
const RECENT_WEEKS    = 8;   // something sent this recently is not suggested again
const AREA_IDS        = lessons.LEARNING_AREAS.map(a => a.id);
const FILE_TYPES      = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

class HomeActivityError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "HomeActivityError";
    this.status = status;
    this.code = code;
  }
}

const line = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const longText = (v, max) => (typeof v === "string"
  ? v.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)
  : "");
const minutes = v => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 240) : 0;
};

function cleanWeek(v) {
  if (!v) return lessons.weekStart(schoolToday());
  try { return lessons.cleanPeriod("week", String(v)); }
  catch { throw new HomeActivityError("That is not a valid week.", 400, "BAD_WEEK"); }
}

async function classOf(classId, schoolId) {
  const cls = (await lessons.listClasses(schoolId)).find(c => c.id === classId);
  if (!cls) throw new HomeActivityError("Class not found.", 404, "BAD_CLASS");
  return cls;
}

// ── Shapes ───────────────────────────────────────────────────────────

const publicFile = f => ({ id: f.id, fileName: f.fileName, contentType: f.contentType, size: f.size });

function toActivity(id, d) {
  return {
    id, classId: d.classId, className: d.className || "", week: d.week,
    title: d.title, learningArea: d.learningArea || "", durationMins: d.durationMins || 0,
    materials: d.materials || "", steps: d.steps || "", libraryId: d.libraryId || "",
    files: (d.files || []).map(publicFile),
    status: d.status, sentAt: d.sentAt || "", sentByName: d.sentByName || "",
    createdAt: d.createdAt, createdBy: d.createdBy, createdByName: d.createdByName || "",
  };
}

const toResponse = d => (d ? {
  note: d.note || "", hasPhoto: !!d.hasPhoto, doneAt: d.doneAt, doneByName: d.doneByName || "",
  heart: !!d.heart, reply: d.reply || "", repliedByName: d.repliedByName || "",
} : null);

const byCreated = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt));

// ── Suggestions ──────────────────────────────────────────────────────

/** The age group a class name points to, or "" when it does not say. */
function ageOfClass(name) {
  const n = String(name || "").toLowerCase();
  if (/play\s*group|toddler|\bpg\b/.test(n)) return "playgroup";
  if (/\b(jr|junior|lkg|l\.k\.g|kg\s*-?\s*(1|i))\b/.test(n)) return "junior_kg";
  if (/\b(sr|senior|ukg|u\.k\.g|kg\s*-?\s*(2|ii))\b/.test(n)) return "senior_kg";
  if (/nursery|\bnur\b/.test(n)) return "nursery";
  return "";
}

const wordsOf = s => new Set(String(s || "").toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean));

/**
 * Library activities for a class and week, best fit first. Each says why it
 * was picked: it continues an activity in the plan, matches the theme, or
 * practises a learning area the plan covers. With no plan, a mix of areas.
 */
function suggest({ plan, framing, className, skip = new Set(), limit = SUGGESTIONS }) {
  const age = ageOfClass(className);
  const items = plan ? lessons.DAYS.flatMap(d => plan.days?.[d] || []) : [];
  const planned = new Map(items.filter(i => i.activityId).map(i => [i.activityId, i.title]));
  const areas = new Map();
  for (const i of items) if (i.learningArea) areas.set(i.learningArea, (areas.get(i.learningArea) || 0) + 1);
  const theme = plan?.theme || framing?.monthTheme || "";
  const themeWords = wordsOf(`${theme} ${plan?.goals || ""}`);
  const titles = items.map(i => ({ title: i.title, words: wordsOf(i.title) }));

  const scored = HOME_LIBRARY
    .filter(a => !skip.has(a.id) && (!age || a.ageGroups.includes(age)))
    .map((a, order) => {
      let score = 0, because = null;
      const followed = a.follows.find(f => planned.has(f));
      if (followed) { score += 6; because = { kind: "activity", text: planned.get(followed) }; }
      if (a.words.some(w => themeWords.has(w))) { score += 4; because ||= { kind: "theme", text: theme || plan?.theme || "" }; }
      const like = titles.find(t => a.words.some(w => t.words.has(w)));
      if (like) { score += 3; because ||= { kind: "activity", text: like.title }; }
      const n = areas.get(a.learningArea) || 0;
      if (n) { score += Math.min(n, 3); because ||= { kind: "area", text: a.learningArea }; }
      if (because && !because.text) because = { kind: "area", text: a.learningArea };
      return { a, score, because, order };
    })
    .sort((x, y) => y.score - x.score || x.order - y.order);

  // At most two of one learning area, so a week is not all craft.
  const out = [], perArea = {};
  for (const s of scored) {
    if (out.length >= limit) break;
    const cap = items.length ? 2 : 1;
    if ((perArea[s.a.learningArea] || 0) >= cap) continue;
    perArea[s.a.learningArea] = (perArea[s.a.learningArea] || 0) + 1;
    out.push({ ...forStaff(s.a), because: s.because });
  }
  return out;
}

const forStaff = ({ id, title, learningArea, ageGroups, durationMins, materials, steps }) =>
  ({ id, title, learningArea, ageGroups, durationMins, materials, steps });

const library = () => HOME_LIBRARY.map(forStaff);

// ── Reading (staff) ──────────────────────────────────────────────────

async function docsOfClass(schoolId, classId) {
  const snap = await activities().where("schoolId", "==", schoolId).where("classId", "==", classId).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function responsesOfWeek(schoolId, week) {
  const snap = await responses().where("schoolId", "==", schoolId).where("week", "==", week).get();
  return snap.docs.map(d => d.data());
}

/** One class's week: its activities with how many families did each, and suggestions. */
async function weekFor(schoolId, classId, weekInput) {
  const week = cleanWeek(weekInput);
  const cls = await classOf(classId, schoolId);
  const planDoc = lessons.getPlan(lessons.planId(schoolId, "week", classId, week), schoolId).catch(e => {
    if (e.status === 404) return null;
    throw e;
  });
  const [all, plan, framing, children, answers] = await Promise.all([
    docsOfClass(schoolId, classId), planDoc, lessons.framingFor(schoolId, classId, week),
    lessons.childrenOfClass(cls, schoolId), responsesOfWeek(schoolId, week),
  ]);
  const ids = new Set(children.map(c => c.studentId));
  const list = all.filter(a => a.week === week).sort(byCreated).map(a => {
    const mine = answers.filter(r => r.activityId === a.id && ids.has(r.studentId));
    return { ...toActivity(a.id, a), counts: { done: mine.length, photos: mine.filter(r => r.hasPhoto).length } };
  });
  const oldest = lessons.addDays(week, -7 * RECENT_WEEKS);
  const skip = new Set(all.filter(a => a.libraryId && a.week >= oldest && a.week <= week).map(a => a.libraryId));
  return {
    today: schoolToday(), week, prevWeek: lessons.addDays(week, -7), nextWeek: lessons.addDays(week, 7),
    classId, className: cls.name, childCount: children.length,
    hasPlan: !!plan, theme: plan?.theme || framing.monthTheme || "",
    activities: list,
    suggestions: suggest({ plan, framing, className: cls.name, skip }),
  };
}

/** Every class for a week: what was sent and how many families joined in. */
async function overview(schoolId, weekInput) {
  const week = cleanWeek(weekInput);
  const [classes, snap, answers, kids] = await Promise.all([
    lessons.listClasses(schoolId),
    activities().where("schoolId", "==", schoolId).where("week", "==", week).get(),
    responsesOfWeek(schoolId, week),
    db.collection("students").where("schoolId", "==", schoolId).get(),
  ]);
  const acts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  const students = kids.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => (s.status || "Active") === "Active");
  return {
    today: schoolToday(), week,
    classes: classes.map(c => {
      const mine = acts.filter(a => a.classId === c.id);
      const sent = new Set(mine.filter(a => a.status === "sent").map(a => a.id));
      const inClass = new Set(students.filter(s => (s.classId ? s.classId === c.id : (s.class || "") === c.name)).map(s => s.studentId || s.id));
      const done = answers.filter(r => sent.has(r.activityId) && inClass.has(r.studentId));
      return {
        classId: c.id, className: c.name, children: inClass.size,
        drafts: mine.length - sent.size, sent: sent.size,
        families: new Set(done.map(r => r.studentId)).size, done: done.length,
      };
    }),
  };
}

async function getDoc(id, schoolId) {
  const snap = await activities().doc(String(id)).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new HomeActivityError("Activity not found.", 404, "NOT_FOUND");
  return snap;
}

// ── Writing (staff) ──────────────────────────────────────────────────

function cleanActivity(input) {
  const out = {
    title: line(input.title, 120),
    learningArea: AREA_IDS.includes(input.learningArea) ? input.learningArea : "",
    durationMins: minutes(input.durationMins),
    materials: longText(input.materials, 500),
    steps: longText(input.steps, 3000),
  };
  if (!out.title) throw new HomeActivityError("Give the activity a name.", 400, "NEEDS_TITLE");
  if (!out.steps) throw new HomeActivityError("Write what the family should do.", 400, "NEEDS_STEPS");
  return out;
}

/** Add a draft to a class's week: from the library as it is, or as written. */
async function create(input, { schoolId, centerId, actor }) {
  const week = cleanWeek(input.week);
  const cls = await classOf(String(input.classId || ""), schoolId);
  const from = input.libraryId ? HOME_LIBRARY.find(a => a.id === input.libraryId) : null;
  if (input.libraryId && !from) throw new HomeActivityError("That library activity no longer exists.", 404, "BAD_LIBRARY");
  const fields = cleanActivity({ ...(from || {}), ...input });
  if ((await docsOfClass(schoolId, cls.id)).filter(a => a.week === week).length >= MAX_PER_WEEK) {
    throw new HomeActivityError(`A week can hold ${MAX_PER_WEEK} activities at most.`, 400, "WEEK_FULL");
  }
  const now = nowISO();
  const data = {
    ...fields, schoolId, centerId: centerId || "", classId: cls.id, className: cls.name, week,
    libraryId: from?.id || "", files: [], status: "draft", sentAt: "", sentBy: "", sentByName: "",
    createdAt: now, createdBy: actor.id, createdByName: actor.name,
    updatedAt: now, updatedBy: actor.id, updatedByName: actor.name,
  };
  const ref = activities().doc();
  await ref.set(data);
  return toActivity(ref.id, data);
}

/** Teachers can still fix the words after sending; parents see the new text. */
async function update(id, input, { schoolId, actor }) {
  const snap = await getDoc(id, schoolId);
  const data = { ...cleanActivity({ ...snap.data(), ...input }), updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name };
  await activities().doc(snap.id).update(data);
  return toActivity(snap.id, { ...snap.data(), ...data });
}

/** Remove an activity and all that came with it: worksheets, answers, photos. */
async function remove(id, { schoolId, actor, canDelete }) {
  const snap = await getDoc(id, schoolId);
  const d = snap.data();
  if (!canDelete && d.createdBy !== actor.id) {
    throw new HomeActivityError("Only the person who added this, or an admin, can remove it.", 403, "NOT_OWNER");
  }
  for (const f of d.files || []) await store.remove(f.path);
  const answers = await responses().where("activityId", "==", snap.id).get();
  await deleteAnswers(answers.docs);
  await activities().doc(snap.id).delete();
  return { deleted: true, id: snap.id };
}

async function deleteAnswers(docs) {
  for (const d of docs) {
    await photos().doc(d.id).delete();
    await responses().doc(d.id).delete();
  }
}

// ── Worksheets ───────────────────────────────────────────────────────

async function addFile(id, { fileName, buffer }, { schoolId, actor }) {
  const snap = await getDoc(id, schoolId);
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new HomeActivityError("The file is empty.");
  if (buffer.length > MAX_FILE_BYTES) throw new HomeActivityError("The file is too large. The limit is 10 MB.", 413, "TOO_LARGE");
  const kind = sniff(buffer);
  if (!kind || !FILE_TYPES.has(kind.contentType)) {
    throw new HomeActivityError("Worksheets can be a PDF or a JPG, PNG or WebP picture.", 415, "BAD_TYPE");
  }
  const full = () => new HomeActivityError(`An activity can have ${MAX_FILES} files at most.`, 409, "TOO_MANY_FILES");
  if ((snap.data().files || []).length >= MAX_FILES) throw full();

  const fileId = randomUUID();
  const file = {
    id: fileId, fileName: cleanName(fileName, "Worksheet", kind.ext), contentType: kind.contentType,
    size: buffer.length, path: `home-activities/${schoolId}/${snap.id}/${fileId}.${kind.ext}`,
  };
  await store.save(file.path, buffer, kind.contentType);
  try {
    // In a transaction, so two uploads at once cannot drop one or pass the limit.
    const data = await db.runTransaction(async tx => {
      const cur = await tx.get(activities().doc(snap.id));
      if (!cur.exists) throw new HomeActivityError("Activity not found.", 404, "NOT_FOUND");
      const files = cur.data().files || [];
      if (files.length >= MAX_FILES) throw full();
      const change = { files: [...files, file], updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name };
      tx.update(activities().doc(snap.id), change);
      return { ...cur.data(), ...change };
    });
    return toActivity(snap.id, data);
  } catch (e) {
    await store.remove(file.path).catch(() => {});   // never leave a file nobody can see
    throw e;
  }
}

async function removeFile(id, fileId, { schoolId }) {
  const snap = await getDoc(id, schoolId);
  const file = (snap.data().files || []).find(f => f.id === fileId);
  if (!file) throw new HomeActivityError("File not found.", 404, "NOT_FOUND");
  await store.remove(file.path);
  const data = await db.runTransaction(async tx => {
    const cur = await tx.get(activities().doc(snap.id));
    const files = (cur.data()?.files || []).filter(f => f.id !== fileId);
    tx.update(activities().doc(snap.id), { files });
    return { ...cur.data(), files };
  });
  return toActivity(snap.id, data);
}

async function openFile(d, fileId) {
  const file = (d.files || []).find(f => f.id === fileId);
  if (!file) throw new HomeActivityError("File not found.", 404, "NOT_FOUND");
  return { fileName: file.fileName, contentType: file.contentType, buffer: await store.read(file.path) };
}

const staffFile = async (id, fileId, schoolId) => openFile((await getDoc(id, schoolId)).data(), fileId);

// ── Sending ──────────────────────────────────────────────────────────

/** Send every draft of a class's week. Returns what went out and to whom. */
async function send({ classId, week: weekInput }, { schoolId, actor }) {
  const week = cleanWeek(weekInput);
  const cls = await classOf(String(classId || ""), schoolId);
  const drafts = (await docsOfClass(schoolId, cls.id)).filter(a => a.week === week && a.status === "draft");
  const now = nowISO();
  // Re-read inside the transaction: two people tapping Send tell parents once.
  const sent = await db.runTransaction(async tx => {
    const snaps = [];
    for (const d of drafts) snaps.push(await tx.get(activities().doc(d.id)));
    const live = snaps.filter(s => s.exists && s.data().status === "draft");
    live.forEach(s => tx.update(activities().doc(s.id), { status: "sent", sentAt: now, sentBy: actor.id, sentByName: actor.name }));
    return live.map(s => s.id);
  });
  if (!sent.length) throw new HomeActivityError("There is nothing new to send for this week.", 409, "NOTHING_TO_SEND");
  return { week, className: cls.name, sent: sent.length, children: await lessons.childrenOfClass(cls, schoolId) };
}

// ── Answers (staff) ──────────────────────────────────────────────────

/** Every child in the class: done with their note, or not yet. */
async function answersOf(id, schoolId) {
  const snap = await getDoc(id, schoolId);
  const d = snap.data();
  const [children, found] = await Promise.all([
    lessons.childrenOfClass({ id: d.classId, name: d.className }, schoolId),
    responses().where("activityId", "==", snap.id).get(),
  ]);
  const by = new Map(found.docs.map(r => [r.data().studentId, r.data()]));
  return {
    activity: toActivity(snap.id, d),
    children: children
      .map(c => ({ ...c, response: toResponse(by.get(c.studentId)) }))
      .sort((a, b) => !!b.response - !!a.response || a.studentName.localeCompare(b.studentName)),
  };
}

const answerId = (activityId, studentId) => `${activityId}__${studentId}`;

async function answerDoc(id, studentId, schoolId) {
  const snap = await responses().doc(answerId(id, studentId)).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new HomeActivityError("This family has not marked it done.", 404, "NOT_FOUND");
  return snap;
}

async function photoOf(id, studentId, schoolId) {
  const snap = await answerDoc(id, studentId, schoolId);
  if (!snap.data().hasPhoto) return "";
  const p = await photos().doc(snap.id).get();
  return p.exists ? p.data().photo || "" : "";
}

/** A heart, a short reply, or both. Only the fields sent are changed. */
async function react(id, studentId, input, { schoolId, actor }) {
  const snap = await answerDoc(id, studentId, schoolId);
  const change = {};
  if (typeof input.heart === "boolean") change.heart = input.heart;
  if (typeof input.reply === "string") change.reply = line(input.reply, 300);
  if (!Object.keys(change).length) throw new HomeActivityError("Send a heart or a reply.");
  Object.assign(change, { repliedAt: nowISO(), repliedBy: actor.id, repliedByName: actor.name });
  await responses().doc(snap.id).update(change);
  return toResponse({ ...snap.data(), ...change });
}

// ── Parents ──────────────────────────────────────────────────────────

/** A week's sent activities for one child, each with the family's own answer. */
async function forParent(child, schoolId, weekInput) {
  const week = cleanWeek(weekInput);
  const cls = await timetable.classOfChild(child, schoolId);
  const nav = { today: schoolToday(), week, prevWeek: lessons.addDays(week, -7), nextWeek: lessons.addDays(week, 7) };
  if (!cls) return { ...nav, className: child.className || "", activities: [] };
  const [acts, mine] = await Promise.all([
    docsOfClass(schoolId, cls.id),
    responses().where("studentId", "==", child.studentId).where("week", "==", week).get(),
  ]);
  const by = new Map(mine.docs.filter(r => r.data().schoolId === schoolId).map(r => [r.data().activityId, r.data()]));
  return {
    ...nav, className: cls.name,
    activities: acts.filter(a => a.week === week && a.status === "sent").sort(byCreated).map(a => ({
      id: a.id, title: a.title, learningArea: a.learningArea, durationMins: a.durationMins,
      materials: a.materials, steps: a.steps, files: (a.files || []).map(publicFile),
      response: toResponse(by.get(a.id)),
    })),
  };
}

/** A sent activity of the child's own class; anything else is "not found". */
async function parentDoc(id, child, schoolId) {
  const snap = await getDoc(id, schoolId);
  const cls = await timetable.classOfChild(child, schoolId);
  if (snap.data().status !== "sent" || !cls || snap.data().classId !== cls.id) {
    throw new HomeActivityError("Activity not found.", 404, "NOT_FOUND");
  }
  return snap;
}

/**
 * Mark done, or change the note or photo. `photo` left out keeps the one
 * there; "" removes it. The staff heart and reply are never touched here.
 */
async function respond(id, child, { note, photo }, { schoolId, parent }) {
  const act = await parentDoc(id, child, schoolId);
  if (photo != null && photo !== "" && (typeof photo !== "string" || !photo.startsWith("data:image/"))) {
    throw new HomeActivityError("The photo must be a picture.");
  }
  if (photoTooLarge(photo)) throw new HomeActivityError("The photo is too large. Please choose another.", 413, "PHOTO_TOO_LARGE");
  const ref = responses().doc(answerId(act.id, child.studentId));
  if (photo) await photos().doc(ref.id).set({ photo, schoolId, studentId: child.studentId });
  const data = await db.runTransaction(async tx => {
    const cur = await tx.get(ref);
    const prev = cur.exists ? cur.data() : null;
    const next = {
      heart: false, reply: "", repliedAt: "", repliedBy: "", repliedByName: "",
      doneAt: nowISO(), doneBy: parent.userId, doneByName: parent.name,
      ...(prev || {}),
      schoolId, activityId: act.id, studentId: child.studentId, week: act.data().week,
      note: note === undefined ? prev?.note || "" : longText(note, 500),
      hasPhoto: photo === undefined ? !!prev?.hasPhoto : !!photo,
    };
    tx.set(ref, next);
    return next;
  });
  if (photo === "") await photos().doc(ref.id).delete();
  return toResponse(data);
}

/** Not done after all: the note and photo go too. */
async function undo(id, child, { schoolId }) {
  const act = await parentDoc(id, child, schoolId);
  const key = answerId(act.id, child.studentId);
  await photos().doc(key).delete();
  await responses().doc(key).delete();
  return { done: false };
}

const parentFile  = async (id, fileId, child, schoolId) => openFile((await parentDoc(id, child, schoolId)).data(), fileId);
const parentPhoto = async (id, child, schoolId) => {
  const act = await parentDoc(id, child, schoolId);
  return photoOf(act.id, child.studentId, schoolId);
};

/** When a child's record is deleted, their answers and photos go with it. */
async function removeAllFor({ schoolId, studentId }) {
  const snap = await responses().where("studentId", "==", studentId).get();
  await deleteAnswers(snap.docs.filter(d => d.data().schoolId === schoolId));
}

module.exports = {
  HomeActivityError, MAX_FILES, MAX_FILE_BYTES, MAX_PER_WEEK,
  ageOfClass, suggest, library, cleanWeek,
  weekFor, overview, create, update, remove,
  addFile, removeFile, staffFile, send,
  answersOf, photoOf, react,
  forParent, respond, undo, parentFile, parentPhoto, removeAllFor,
};
