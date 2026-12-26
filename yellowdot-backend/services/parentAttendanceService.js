/**
 * parentAttendanceService.js — Firestore-backed parent attendance
 * ────────────────────────────────────────────────────────────────
 * Collection: parentAttendance/{entryId}
 * Fields: entryId, date, studentId, studentName, parentName, relation,
 *         action, time, gate, selfieImage, faceDetected,
 *         attendanceMethod, gps,
 *         schoolId, centerId, center, createdAt, updatedAt
 */

const { db } = require("../firebaseAdmin");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const attendanceService = require("./attendanceService");
const milestones        = require("./milestoneService");
const schoolRules       = require("./schoolRulesService");
const { schoolToday }   = require("../utils/schoolDate");

const col = () => db.collection("parentAttendance");

// Long enough to notice a wrong tap, too short to rewrite the morning.
const UNDO_WINDOW_MS = 2 * 60 * 1000;

class UndoRefused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function nowISO() { return new Date().toISOString(); }

function docToEntry(snap) {
  const d = snap.data() || {};
  return {
    entryId:          d.entryId          || snap.id,
    date:             d.date             || "",
    studentId:        d.studentId        || "",
    studentName:      d.studentName      || "",
    studentClass:     d.studentClass     || "",
    parentName:       d.parentName       || "",
    relation:         d.relation         || "",
    action:           d.action           || "",
    time:             d.time             || "",
    gate:             d.gate             || "",
    selfieImage:      d.selfieImage      || "",
    faceDetected:     d.faceDetected     || "false",
    attendanceMethod: d.attendanceMethod || "Parent_QR",
    gps:              d.gps              || "unavailable",
    schoolId:         d.schoolId         || SCHOOL_ID,
    centerId:         d.centerId         || d.center || "",
    center:           d.centerId         || d.center || "",
    createdAt:        d.createdAt        || "",
    updatedAt:        d.updatedAt        || "",
    // Whether this event reached the attendance register. Carried through the
    // API on purpose: a sync failure only visible in a server log is the same
    // silent drift that let the two records disagree for months.
    registerSynced:    d.registerSynced === undefined ? null : d.registerSynced,
    registerSyncError: d.registerSyncError || "",
  };
}

// ── Read ───────────────────────────────────────────────────────────

async function getAll({ date, studentId, gate, class: cls, schoolId = SCHOOL_ID, centerId } = {}) {
  let q = col().where("schoolId", "==", schoolId);
  if (date)      q = q.where("date",      "==", date);
  if (studentId) q = q.where("studentId", "==", studentId);
  const snap = await q.get();
  // An undone check-in stays stored, but nothing may count it as an arrival.
  let entries = snap.docs.filter(d => !d.data().undoneAt).map(docToEntry);
  if (gate)     entries = entries.filter(e => e.gate?.includes(gate));
  if (cls)      entries = entries.filter(e => e.studentClass === cls);
  if (centerId) entries = entries.filter(e => e.centerId === centerId);
  // Sort newest first in JS
  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return entries;
}

// ── Write ──────────────────────────────────────────────────────────

async function record(data, { schoolId = SCHOOL_ID, centerId = "", actorUserId = "system" } = {}) {
  // Suffixed: two children at two gates in the same millisecond must not share
  // an id, or one handover overwrites the other.
  const entryId        = `PATT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now            = new Date();
  const resolvedCenter = centerId || data.centerId || data.center || "";
  const doc = {
    entryId,
    date:             data.date             || schoolToday(now),
    studentId:        data.studentId        || "",
    studentName:      data.studentName      || "",
    studentClass:     data.studentClass     || "",
    parentName:       data.parentName       || "",
    relation:         data.relation         || "Guardian",
    action:           data.action           || "Check_In",
    time:             data.time             || now.toTimeString().slice(0, 8),
    gate:             data.gate             || "",
    selfieImage:      data.selfieImage      || "",
    faceDetected:     String(data.faceDetected || "false"),
    attendanceMethod: data.attendanceMethod || "Parent_QR",
    gps:              data.gps              || "unavailable",
    schoolId,
    centerId:         resolvedCenter,
    center:           resolvedCenter,
    createdAt:        nowISO(),
    updatedAt:        nowISO(),
    createdBy:        actorUserId,
    updatedBy:        actorUserId,
  };
  await col().doc(entryId).set(doc);

  // ── Stamp the register ────────────────────────────────────────────
  // The gate log and the register answered the same question separately and
  // never agreed. The parent app reads ONLY the register
  // (parentAttendanceViewService: "it does NOT create a parallel attendance
  // system"), so a child checked in at the gate showed up to their family as
  // NotMarked, with 0% for the month.
  //
  // This collection keeps its own job - who brought the child, through which
  // gate, with the selfie and GPS - but it is no longer a second answer to
  // "was she here today". That answer lives in `attendance`, and the gate
  // now writes it.
  const registerSync = await syncRegister(doc, { schoolId, actorUserId });

  return docToEntry({ id: entryId, data: () => ({ ...doc, ...registerSync }) });
}

/**
 * Mirror one gate event onto the attendance register.
 *
 * Deliberately after the gate write and deliberately non-fatal. The gate
 * event is the safeguarding record - who took the child - and losing it
 * because the register was briefly unavailable would be the worse failure.
 *
 * But a silent miss is how the two drifted apart in the first place, so a
 * failure is recorded ON the event as `registerSynced: false` with the
 * reason, where it can be seen and repaired, rather than only logged.
 */
async function syncRegister(doc, { schoolId, actorUserId }) {
  const action = String(doc.action || "").toLowerCase();
  const isIn   = action.includes("in");
  const isOut  = action.includes("out");
  if (!isIn && !isOut) return {};
  if (!doc.studentId) return {};

  try {
    let undo = {};
    if (isIn) {
      const before = await attendanceService.readRaw(doc.date, doc.studentId);
      // Someone already marked as attending today keeps that mark: a child who
      // comes back after a doctor's visit did not arrive late.
      const status = ["Present", "Late"].includes(before?.status)
        ? before.status
        : await schoolRules.arrivalStatus({ schoolId, studentId: doc.studentId, at: new Date(doc.createdAt) });
      const marked = await attendanceService.markAttendance({
        studentId:   doc.studentId,
        studentName: doc.studentName,
        class:       doc.studentClass,
        status,
        date:        doc.date,
        centerId:    doc.centerId,
        center:      doc.center,
        method:      doc.attendanceMethod || "Gate",
        markedBy:    actorUserId,
        schoolId,
      });
      undo = { registerUndo: { before, stamp: marked.updatedAt } };
      // A gate check-in counts toward First Day / 30 / 100 Days like a teacher's mark.
      milestones.onAttendanceMarked({ studentId: doc.studentId, schoolId, status, date: marked.date });
    } else {
      await attendanceService.checkOut(
        attendanceService.buildEntryId(doc.date, doc.studentId),
      );
    }
    const synced = { registerSynced: true, registerSyncedAt: nowISO(), ...undo };
    await col().doc(doc.entryId).update(synced);
    return synced;
  } catch (err) {
    console.error(
      `[parentAttendance] gate event ${doc.entryId} did not reach the register: ${err.message}`,
    );
    const failed = {
      registerSynced: false,
      registerSyncError: String(err.message || err).slice(0, 300),
    };
    try { await col().doc(doc.entryId).update(failed); } catch { /* the event itself stands */ }
    return failed;
  }
}

/**
 * Take back a check-in tapped by mistake. Only the person who made it, only
 * within UNDO_WINDOW_MS, and only while it is the child's latest gate event.
 * The event is kept and marked, so the log still shows what happened.
 */
async function undoCheckIn(entryId, { schoolId = SCHOOL_ID, actorUserId } = {}) {
  const ref  = col().doc(entryId);
  const snap = await ref.get();
  const event = snap.exists ? snap.data() : null;
  if (!event || event.schoolId !== schoolId) throw new UndoRefused(404, "Check-in not found.");
  if (event.action !== "Check_In") throw new UndoRefused(409, "Only a check-in can be undone.");
  if (event.undoneAt) throw new UndoRefused(409, "This check-in was already undone.");
  if (event.createdBy !== actorUserId) throw new UndoRefused(403, "Only the person who checked the child in can undo it.");
  if (Date.now() - new Date(event.createdAt).getTime() > UNDO_WINDOW_MS) {
    throw new UndoRefused(409, "It is too late to undo this check-in.");
  }
  const [latest] = await getAll({ date: event.date, studentId: event.studentId, schoolId });
  if (latest?.entryId !== entryId) throw new UndoRefused(409, "Something else was recorded for this child since.");

  // The register first: if it fails the check-in still stands, whole, and can be retried.
  if (event.registerUndo) await attendanceService.undoMark(event.date, event.studentId, event.registerUndo);
  await ref.update({ undoneAt: nowISO(), undoneBy: actorUserId, updatedAt: nowISO() });
  return docToEntry({ id: entryId, data: () => event });
}

module.exports = { getAll, record, undoCheckIn, UndoRefused };
