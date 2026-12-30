/**
 * careService.js — Firestore-backed Care & Hygiene tracker
 * ─────────────────────────────────────────────────────────
 * Collection: careLogs/{logId}
 *
 * Fields: logId, studentId, studentName, class, schoolId, centerId,
 *         type, notes, loggedBy, loggedByName, batchId, date, loggedAt,
 *         createdAt, updatedAt, updatedBy
 *
 * loggedAt is when it happened, createdAt when it was typed in. Entries made
 * together for several children share a batchId.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const col     = () => db.collection("careLogs");
const nowISO  = () => new Date().toISOString();
const todayISO = () => schoolToday();

/** Every type, with its picture in messages and the parent's feed. */
const CARE_EMOJI = {
  Urine:            "💦",
  Motion:           "💩",
  Both:             "💦💩",
  "Diaper Change":  "🚼",
  "Toilet Visit":   "🚽",
  Accident:         "⚠️",   // a toilet accident; an injury is an Incident Report
  "Water Refilled": "🥤",
};
const VALID_TYPES = Object.keys(CARE_EMOJI);
const MAX_NOTE = 300;

/** A request that cannot be carried out, with the status and code to answer. */
class CareError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

/**
 * How long entries can be taken back. The parent is told only after it, so a
 * wrong tap never reaches them. The screen offers Undo for less time than this.
 * An object so that tests can shorten it.
 */
const undoWindow = { ms: 15_000 };
// A phone's clock can run a little ahead of ours.
const CLOCK_SKEW_MS = 5 * 60_000;

function checkType(type) {
  // Apps opened before December 2026's release call it "Incident".
  const known = type === "Incident" ? "Accident" : type;
  if (!VALID_TYPES.includes(known)) throw new CareError(`type must be one of: ${VALID_TYPES.join(", ")}.`, 400, "BAD_TYPE");
  return known;
}
const cleanNote = notes => (typeof notes === "string" ? notes.trim().slice(0, MAX_NOTE) : "");

/** A time sent by the screen, as ISO, on the given school day and not to come. */
function timeOn(day, value) {
  const at = new Date(value);
  if (typeof value !== "string" || isNaN(at)) throw new CareError("That is not a valid time.", 400, "BAD_TIME");
  const now = Date.now();
  if (at.getTime() > now + CLOCK_SKEW_MS) throw new CareError("This time has not come yet.", 400, "FUTURE_TIME");
  if (schoolToday(at) !== day) throw new CareError("The time must be on the same day.", 400, "BAD_TIME");
  return new Date(Math.min(at.getTime(), now)).toISOString();
}

function docToLog(snap) {
  const d  = snap.data ? snap.data() : snap;
  const id = snap.id   || d.logId || "";
  return {
    logId:       d.logId       || id,
    studentId:   d.studentId   || "",
    studentName: d.studentName || "",
    class:       d.class       || "",
    schoolId:    d.schoolId    || SCHOOL_ID,
    centerId:    d.centerId    || "",
    type:        d.type        || "",
    notes:       d.notes       || "",
    loggedBy:    d.loggedBy    || "",
    loggedByName: d.loggedByName || "",
    batchId:     d.batchId     || "",
    date:        d.date        || "",
    loggedAt:    d.loggedAt    || "",
    createdAt:   d.createdAt   || "",
    updatedAt:   d.updatedAt   || "",
  };
}

/**
 * Record the same thing for one or more children, all or none.
 * `children` are student records: { studentId, studentName, class, centerId }.
 */
async function logCare({ children, type, notes, loggedAt, centerId = "", schoolId = SCHOOL_ID, loggedBy = "system", loggedByName = "" }) {
  const date  = todayISO();
  const now   = nowISO();
  const batch = db.batch();
  const shared = {
    type: checkType(type), notes: cleanNote(notes), date,
    loggedAt: loggedAt ? timeOn(date, loggedAt) : now,
    batchId: col().doc().id, schoolId, loggedBy, loggedByName, createdAt: now, updatedAt: now,
  };
  const entries = children.map(c => {
    const ref = col().doc();
    const doc = {
      logId: ref.id, studentId: c.studentId, studentName: c.studentName || "", class: c.class || "",
      centerId: centerId || c.centerId || "", ...shared,
    };
    batch.set(ref, doc);
    return doc;
  });
  await batch.commit();
  return entries;
}

/** The entry as it stands now, or null if it was removed. */
async function getEntry(logId) {
  const snap = await col().doc(logId).get();
  return snap.exists ? docToLog(snap) : null;
}

/** Take back entries this person has just made, all or none. False once it is too late. */
async function undoCare(logIds, { schoolId = SCHOOL_ID, actorUserId } = {}) {
  const refs = logIds.map(id => col().doc(id));
  return db.runTransaction(async tx => {
    const snaps = [];
    for (const ref of refs) snaps.push(await tx.get(ref));
    const mine = snaps.every(s => {
      const d = s.exists ? s.data() : null;
      return d && d.schoolId === schoolId && d.loggedBy === actorUserId
        && Date.now() - new Date(d.createdAt).getTime() <= undoWindow.ms;
    });
    if (mine) refs.forEach(ref => tx.delete(ref));
    return mine;
  });
}

/** Correct an entry. Only the fields given change. Null if this school has no such entry. */
async function updateCare(logId, { type, notes, loggedAt }, { schoolId = SCHOOL_ID, updatedBy = "system" } = {}) {
  const ref = col().doc(logId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const entry = snap.exists ? docToLog(snap) : null;
    if (!entry || entry.schoolId !== schoolId) return null;
    const updates = {
      ...(type !== undefined && { type: checkType(type) }),
      ...(notes !== undefined && { notes: cleanNote(notes) }),
      ...(loggedAt !== undefined && { loggedAt: timeOn(entry.date, loggedAt) }),
      updatedAt: nowISO(), updatedBy,
    };
    tx.update(ref, updates);
    return { ...entry, ...updates };
  });
}

/** Remove an entry. False if this school has no such entry. */
async function removeCare(logId, { schoolId = SCHOOL_ID } = {}) {
  const ref = col().doc(logId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || docToLog(snap).schoolId !== schoolId) return false;
    tx.delete(ref);
    return true;
  });
}

/**
 * Fetch care logs for a child or classroom.
 * Firestore filters on equality only, which needs no composite index; the rest
 * is done in memory.
 */
async function getCareHistory({ studentId, date, from, to, type, centerId, limit: lim = 500, schoolId = SCHOOL_ID } = {}) {
  let q = col().where("schoolId", "==", schoolId);
  if (date)      q = q.where("date",      "==", date);
  if (studentId) q = q.where("studentId", "==", studentId);
  let records = (await q.get()).docs.map(docToLog);

  if (from && !date) records = records.filter(r => r.date >= from);
  if (to   && !date) records = records.filter(r => r.date <= to);
  if (type)      records = records.filter(r => r.type === type);
  if (centerId)  records = records.filter(r => r.centerId === centerId);

  records.sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));
  return records.slice(0, Number(lim) || 500);
}

/**
 * Daily summary: event counts by type for a given date / classroom.
 */
async function getDailySummary({ date, centerId, schoolId = SCHOOL_ID } = {}) {
  const d  = date || todayISO();
  const snap = await col().where("schoolId", "==", schoolId).where("date", "==", d).get();
  let records = snap.docs.map(docToLog);
  if (centerId) records = records.filter(r => r.centerId === centerId);

  const counts = Object.fromEntries(VALID_TYPES.map(type => [type, 0]));
  const byStudent = {};

  for (const r of records) {
    counts[r.type] = (counts[r.type] || 0) + 1;
    if (!byStudent[r.studentId]) {
      byStudent[r.studentId] = { studentId: r.studentId, studentName: r.studentName, class: r.class, events: [] };
    }
    byStudent[r.studentId].events.push({ type: r.type, loggedAt: r.loggedAt, notes: r.notes });
  }

  return {
    date:    d,
    total:   records.length,
    counts,
    students: Object.values(byStudent),
  };
}

module.exports = { CareError, undoWindow, CARE_EMOJI, VALID_TYPES, logCare, getEntry, undoCare, updateCare, removeCare, getCareHistory, getDailySummary };
