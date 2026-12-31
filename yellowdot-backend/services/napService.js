/**
 * napService.js — Firestore-backed nap tracker
 * ──────────────────────────────────────────────
 * Collection: napLogs/{napId}
 * Fields: napId, studentId, studentName, class, date,
 *         startTime, endTime, duration, status,
 *         schoolId, centerId, center, createdAt, updatedAt
 */

const { db } = require("../firebaseAdmin");
const { schoolToday, schoolDaysAgo } = require("../utils/schoolDate");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const col = () => db.collection("napLogs");

// A nap nobody ended is still offered for this long. Later, nobody remembers.
const UNFINISHED_DAYS = 7;

const todayISO = () => schoolToday();
function nowISO()   { return new Date().toISOString(); }

function docToNap(snap) {
  const d           = snap.data() || {};
  const napId       = d.napId       || snap.id;
  const studentId   = d.studentId   || d.student_id   || "";
  const studentName = d.studentName || d.student_name || "";
  const startTime   = d.startTime   || d.start_time   || "";
  const endTime     = d.endTime     || d.end_time     || null;
  const duration    = d.duration    ?? d.duration_minutes ?? null;
  return {
    // camelCase primary fields
    napId, studentId, studentName,
    class:       d.class       || "",
    date:        d.date        || "",
    startTime, endTime, duration,
    status:      d.status      || "sleeping",
    mood:        d.mood        || "",
    notes:       d.notes       || "",
    schoolId:    d.schoolId    || SCHOOL_ID,
    centerId:    d.centerId    || d.center || "",
    center:      d.centerId    || d.center || "",
    createdAt:   d.createdAt   || "",
    updatedAt:   d.updatedAt   || "",
    // snake_case aliases (frontend compatibility)
    nap_id:           napId,
    student_id:       studentId,
    student_name:     studentName,
    start_time:       startTime,
    end_time:         endTime,
    duration_minutes: duration,
  };
}

function minutesBetween(startIso, endIso) {
  // Prefer full ISO timestamps for accuracy
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (!isNaN(s) && !isNaN(e)) return Math.max(0, Math.round((e - s) / 60000));
  // Fallback: bare "HH:MM:SS" strings
  const [sh, sm] = (startIso || "00:00").split(":").map(Number);
  const [eh, em] = (endIso   || "00:00").split(":").map(Number);
  return Math.max(0, (eh * 60 + em) - (sh * 60 + sm));
}

// ── Read ───────────────────────────────────────────────────────────

/** Children asleep now, and naps of the last days that nobody ended. */
async function getActiveNaps(date, { schoolId = SCHOOL_ID, centerId } = {}) {
  const snap = await col()
    .where("schoolId", "==", schoolId)
    .where("status",   "==", "sleeping")
    .get();
  const since = schoolDaysAgo(UNFINISHED_DAYS);
  let naps = snap.docs.map(docToNap).filter(n => (date ? n.date === date : n.date >= since));
  if (centerId) naps = naps.filter(n => n.centerId === centerId);
  return naps;
}

async function getNapHistory({ date, studentId, limit: lim = 50, schoolId = SCHOOL_ID, centerId } = {}) {
  let q = col().where("schoolId", "==", schoolId);
  if (date)      q = q.where("date",      "==", date);
  if (studentId) q = q.where("studentId", "==", studentId);
  const snap = await q.get();
  let naps = snap.docs.map(docToNap);
  if (centerId) naps = naps.filter(n => n.centerId === centerId);
  // Sort newest first in JS to avoid composite index requirement
  naps.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return naps.slice(0, Number(lim) || 50);
}

async function getTodayStats(date, { schoolId = SCHOOL_ID, centerId } = {}) {
  const d    = date || todayISO();
  const snap = await col()
    .where("schoolId", "==", schoolId)
    .where("date",     "==", d)
    .get();
  let naps = snap.docs.map(docToNap);
  if (centerId) naps = naps.filter(n => n.centerId === centerId);
  const done  = naps.filter(n => n.status === "done");
  const total = done.reduce((s, n) => s + (n.duration || 0), 0);
  return {
    date:         d,
    totalNaps:    naps.length,
    active:       naps.filter(n => n.status === "sleeping").length,
    completed:    done.length,
    avgMinutes:   done.length ? Math.round(total / done.length) : 0,
    totalMinutes: total,
  };
}

// ── Write ──────────────────────────────────────────────────────────

/** A request that cannot be carried out, with the status and code to answer. */
class NapError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

/**
 * How long a started nap can be taken back. The parent is told only after it,
 * so a wrong tap never reaches them. The screen offers Undo for less time than
 * this. An object so that tests can shorten it.
 */
const undoWindow = { ms: 15_000 };
// A phone's clock can run a little ahead of ours.
const CLOCK_SKEW_MS = 5 * 60_000;

/** A time sent by the screen, as ISO, on the given school day and not to come. */
function timeOn(day, value) {
  const at = new Date(value);
  if (typeof value !== "string" || isNaN(at)) throw new NapError("That is not a valid time.", 400, "BAD_TIME");
  const now = Date.now();
  if (at.getTime() > now + CLOCK_SKEW_MS) throw new NapError("This time has not come yet.", 400, "FUTURE_TIME");
  if (schoolToday(at) !== day) throw new NapError("The time must be on the day of the nap.", 400, "BAD_TIME");
  return new Date(Math.min(at.getTime(), now)).toISOString();
}

/**
 * Start one child's nap. Null if they are already asleep, checked in the same
 * transaction, so two phones cannot start it twice. A nap left open on an
 * earlier day does not count: it must not stop today's.
 */
async function startNap({ studentId, studentName, class: cls, centerId = "", startTime, schoolId = SCHOOL_ID, actorUserId = "system" }) {
  const date  = todayISO();
  const start = startTime ? timeOn(date, startTime) : nowISO();
  const napId = `NAP-${Date.now()}-${studentId}`;
  const doc = {
    napId,
    studentId,
    studentName: studentName || "",
    class:       cls         || "",
    date,
    startTime:   start,
    endTime:     null,
    duration:    null,
    status:      "sleeping",
    schoolId,
    centerId,
    center:      centerId,
    createdAt:   nowISO(),
    updatedAt:   nowISO(),
    createdBy:   actorUserId,
    updatedBy:   actorUserId,
  };
  const open = col().where("schoolId", "==", schoolId).where("studentId", "==", studentId).where("status", "==", "sleeping");
  const started = await db.runTransaction(async tx => {
    if ((await tx.get(open)).docs.some(d => d.data().date === date)) return false;
    tx.set(col().doc(napId), doc);
    return true;
  });
  return started ? docToNap({ id: napId, data: () => doc }) : null;
}

/** Take back a nap this person has just started. False once it is too late. */
async function undoStart(napId, { schoolId = SCHOOL_ID, actorUserId } = {}) {
  const ref = col().doc(napId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || d.schoolId !== schoolId || d.createdBy !== actorUserId || d.status !== "sleeping"
      || Date.now() - new Date(d.createdAt).getTime() > undoWindow.ms) return false;
    tx.delete(ref);
    return true;
  });
}

/** Is this nap still running? False once it was undone or ended. */
async function isRunning(napId) {
  const snap = await col().doc(napId).get();
  return snap.exists && docToNap(snap).status === "sleeping";
}

/**
 * End a nap, correcting its times if the screen sends them. Null if this school
 * has no such nap. One that has ended stays as it is: a second phone must not
 * change its time or tell the parent again.
 */
async function wakeUp(napId, { schoolId = SCHOOL_ID, updatedBy = "system", mood = "", notes = "", startTime, endTime } = {}) {
  const ref = col().doc(napId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const nap  = snap.exists ? docToNap(snap) : null;
    if (!nap || nap.schoolId !== schoolId) return null;
    if (nap.status !== "sleeping") throw new NapError("This child is already awake.", 409, "ALREADY_AWAKE");
    if (!endTime && nap.date !== todayISO()) throw new NapError("Enter the time this child woke up.", 400, "TIME_NEEDED");

    const start = startTime ? timeOn(nap.date, startTime) : nap.startTime;
    const end   = endTime   ? timeOn(nap.date, endTime)   : nowISO();
    if (new Date(end) < new Date(start)) throw new NapError("The wake-up time must be after the child fell asleep.", 400, "BAD_ORDER");

    const updates = { startTime: start, endTime: end, duration: minutesBetween(start, end), status: "done", mood, notes, updatedAt: nowISO(), updatedBy };
    tx.update(ref, updates);
    return docToNap({ id: snap.id, data: () => ({ ...snap.data(), ...updates }) });
  });
}

module.exports = { NapError, undoWindow, getActiveNaps, getNapHistory, getTodayStats, startNap, undoStart, isRunning, wakeUp };
