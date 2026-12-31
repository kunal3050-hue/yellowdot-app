/**
 * medicationService.js — Medication Log
 * ─────────────────────────────────────────────────────────────────────
 * A parent asks the school to give their child a medicine; staff give (or
 * skip) each dose; the parent sees every outcome.
 *
 * Collections
 *   medicationRequests/{id}
 *     schoolId, centerId, studentId, studentName, class,
 *     medicineName, dosage, reason, instructions,
 *     times[]          "HH:mm" school time, sorted, 1–6 per day
 *     startDate, endDate   "YYYY-MM-DD" school dates, inclusive
 *     status           "active" | "cancelled"
 *     hasPrescription  true when a photo is held in medicationPrescriptions
 *     consentAt, requestedBy, requestedByName,
 *     cancelledAt, cancelledBy, cancelledByName, cancelReason,
 *     cancelledBySide  "parent" | "school" (older records: inferred)
 *     createdAt, updatedAt
 *
 *   medicationDoses/{requestId}__{date}__{HHmm}
 *     The id is deterministic, so one scheduled dose can only ever be
 *     recorded once: a second tap, a second phone or a retry finds the
 *     first record instead of writing another. A dose given twice is the
 *     failure this module exists to prevent.
 *     requestId, schoolId, studentId, studentName, medicineName, dosage,
 *     date, time, status ("given" | "skipped"), note,
 *     givenAt          when staff say it was given; "" if skipped or not said
 *     recordedAt, recordedBy, recordedByName
 *
 *   medicationDoseUndos/{doseId}__{epochMs}
 *     A record withdrawn by staff (recorded by mistake). The dose doc is
 *     deleted so the dose can be recorded again, and this keeps what was
 *     there, who withdrew it and why. Staff see it on the dose row, so a
 *     withdrawn "given" is never silently given a second time.
 *     doseId, requestId, schoolId, studentId, studentName, medicineName,
 *     dosage, date, time, previousStatus, previousNote, recordedAt,
 *     recordedBy, recordedByName, undoneAt, undoneBy, undoneByName, reason
 *
 *   medicationPrescriptions/{requestId}
 *     photo (inline base64, same size rule as gate photos), schoolId, studentId
 *     Kept apart so listing requests never ships the pictures.
 *
 * Only "==" queries are used, so no composite index is needed; date
 * windows are filtered in memory.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { photoTooLarge } = require("../utils/photo");

const requests      = () => db.collection("medicationRequests");
const doses         = () => db.collection("medicationDoses");
const prescriptions = () => db.collection("medicationPrescriptions");
const undos         = () => db.collection("medicationDoseUndos");
const nowISO = () => new Date().toISOString();

const MAX_TIMES      = 6;
const MAX_SPAN_DAYS  = 31;
const DOSE_STATUSES  = ["given", "skipped"];

/**
 * How long a dose just recorded can be taken back without a reason. The parent
 * is told only after this, so a wrong tap never reaches them. The screen offers
 * Undo for less time than this, to leave room for a slow connection.
 */
const undoWindow = { ms: 15_000 };
const justRecorded = d => Date.now() - Date.parse(d.recordedAt) <= undoWindow.ms;

class MedicationError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "MedicationError";
    this.status = status;
    this.code = code;
  }
}

// ── Validation helpers ────────────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function text(v, max) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function isRealDate(s) {
  if (!DATE_RE.test(s || "")) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
}

function normaliseTimes(times) {
  if (!Array.isArray(times)) return [];
  return [...new Set(times.map(t => String(t || "").trim()))].filter(t => TIME_RE.test(t)).sort();
}

function doseId(requestId, date, time) {
  return `${requestId}__${date}__${time.replace(":", "")}`;
}

function shapeRequest(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    id:              snap.id || d.id,
    schoolId:        d.schoolId || "",
    centerId:        d.centerId || "",
    studentId:       d.studentId || "",
    studentName:     d.studentName || "",
    class:           d.class || "",
    medicineName:    d.medicineName || "",
    dosage:          d.dosage || "",
    reason:          d.reason || "",
    instructions:    d.instructions || "",
    times:           Array.isArray(d.times) ? d.times : [],
    startDate:       d.startDate || "",
    endDate:         d.endDate || "",
    status:          d.status || "active",
    hasPrescription: !!d.hasPrescription,
    consentAt:       d.consentAt || "",
    requestedBy:     d.requestedBy || "",
    requestedByName: d.requestedByName || "",
    cancelledAt:     d.cancelledAt || "",
    cancelledByName: d.cancelledByName || "",
    cancelledBySide: d.status !== "cancelled" ? ""
      : d.cancelledBySide || (d.cancelledBy && d.cancelledBy === d.requestedBy ? "parent" : "school"),
    cancelReason:    d.cancelReason || "",
    createdAt:       d.createdAt || "",
    updatedAt:       d.updatedAt || "",
  };
}

function shapeDose(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    id:             snap.id || d.id,
    requestId:      d.requestId || "",
    studentId:      d.studentId || "",
    studentName:    d.studentName || "",
    medicineName:   d.medicineName || "",
    dosage:         d.dosage || "",
    date:           d.date || "",
    time:           d.time || "",
    status:         d.status || "",
    note:           d.note || "",
    givenAt:        d.givenAt || "",
    recordedAt:     d.recordedAt || "",
    recordedByName: d.recordedByName || "",
  };
}

function shapeUndo(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    id:             snap.id || d.id,
    doseId:         d.doseId || "",
    requestId:      d.requestId || "",
    medicineName:   d.medicineName || "",
    date:           d.date || "",
    time:           d.time || "",
    previousStatus: d.previousStatus || "",
    previousNote:   d.previousNote || "",
    recordedAt:     d.recordedAt || "",
    recordedByName: d.recordedByName || "",
    undoneAt:       d.undoneAt || "",
    undoneByName:   d.undoneByName || "",
    reason:         d.reason || "",
  };
}

const newestFirst = (a, b) => b.undoneAt.localeCompare(a.undoneAt);

/** True when the request is meant to be given on `date`. */
function coversDate(req, date) {
  return req.status === "active" && req.startDate <= date && date <= req.endDate;
}

// ── Parent: create / cancel ───────────────────────────────────────────

/**
 * Create a request for one child. The caller has already checked that the
 * child is linked to this parent and resolved the student record.
 */
async function createRequest(input, { student, parent, today = schoolToday() }) {
  const medicineName = text(input.medicineName, 80);
  const dosage       = text(input.dosage, 40);
  const reason       = text(input.reason, 200);
  const instructions = text(input.instructions, 300);
  const times        = normaliseTimes(input.times);
  const startDate    = input.startDate || today;
  const endDate      = input.endDate || startDate;

  if (!medicineName) throw new MedicationError("Enter the medicine's name.");
  if (!dosage)       throw new MedicationError("Enter how much to give.");
  if (!times.length) throw new MedicationError("Choose at least one time to give it.");
  if (times.length > MAX_TIMES) throw new MedicationError(`At most ${MAX_TIMES} doses a day.`);
  if (!isRealDate(startDate) || !isRealDate(endDate)) throw new MedicationError("Choose valid dates.");
  if (startDate < today) throw new MedicationError("The first day cannot be in the past.");
  if (endDate < startDate) throw new MedicationError("The last day must be on or after the first day.");
  if (daysBetween(startDate, endDate) >= MAX_SPAN_DAYS) {
    throw new MedicationError(`A request can cover at most ${MAX_SPAN_DAYS} days.`);
  }
  if (input.consent !== true) {
    throw new MedicationError("Please confirm that the school may give this medicine.", 400, "CONSENT_REQUIRED");
  }
  const photo = typeof input.prescriptionPhoto === "string" && input.prescriptionPhoto.startsWith("data:image/")
    ? input.prescriptionPhoto : "";
  if (photoTooLarge(photo)) throw new MedicationError("The prescription photo is too large.", 413, "PHOTO_TOO_LARGE");

  const now = nowISO();
  const ref = requests().doc();
  const doc = {
    id:              ref.id,
    schoolId:        student.schoolId,
    centerId:        student.centerId || "",
    studentId:       student.studentId,
    studentName:     student.studentName || "",
    class:           student.class || "",
    medicineName, dosage, reason, instructions, times, startDate, endDate,
    status:          "active",
    hasPrescription: !!photo,
    consentAt:       now,
    requestedBy:     parent.userId || "",
    requestedByName: parent.name || "",
    cancelledAt: "", cancelledBy: "", cancelledByName: "", cancelledBySide: "", cancelReason: "",
    createdAt: now, updatedAt: now,
  };
  await ref.set(doc);
  if (photo) {
    await prescriptions().doc(ref.id).set({
      requestId: ref.id, schoolId: doc.schoolId, studentId: doc.studentId, photo, createdAt: now,
    });
  }
  return shapeRequest({ id: ref.id, data: () => doc });
}

async function getRequest(id) {
  if (!id) return null;
  const snap = await requests().doc(id).get();
  return snap.exists ? shapeRequest(snap) : null;
}

/**
 * Stop a request. Doses already recorded stay on the record; no further
 * doses are due from it.
 */
/** `side` says who stopped it, "parent" or "school", for the parent's history. */
async function cancelRequest(id, { schoolId, actor, reason = "", side = "school" }) {
  const req = await getRequest(id);
  if (!req || req.schoolId !== schoolId) throw new MedicationError("Request not found.", 404, "NOT_FOUND");
  if (req.status === "cancelled") return req;
  const now = nowISO();
  const patch = {
    status: "cancelled", cancelledAt: now,
    cancelledBy: actor?.userId || "", cancelledByName: actor?.name || "",
    cancelledBySide: side === "parent" ? "parent" : "school",
    cancelReason: text(reason, 200), updatedAt: now,
  };
  await requests().doc(id).update(patch);
  return { ...req, ...patch };
}

async function getPrescription(id) {
  const snap = await prescriptions().doc(id).get();
  return snap.exists ? snap.data().photo || "" : "";
}

// ── Reads ─────────────────────────────────────────────────────────────

async function listForStudent(studentId, schoolId) {
  const snap = await requests().where("studentId", "==", studentId).get();
  return snap.docs.map(shapeRequest)
    .filter(r => r.schoolId === schoolId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function listForSchool(schoolId, { status } = {}) {
  let q = requests().where("schoolId", "==", schoolId);
  if (status) q = q.where("status", "==", status);
  const snap = await q.get();
  return snap.docs.map(shapeRequest).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function dosesForStudent(studentId, schoolId, { from, to }) {
  const snap = await doses().where("studentId", "==", studentId).get();
  return snap.docs.map(d => ({ ...shapeDose(d), schoolId: d.data().schoolId }))
    .filter(d => d.schoolId === schoolId && d.date >= from && d.date <= to)
    .map(({ schoolId: _s, ...d }) => d)
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

/** Withdrawn records for a child in a date window, newest first. */
async function undosForStudent(studentId, schoolId, { from, to }) {
  const snap = await undos().where("studentId", "==", studentId).get();
  return snap.docs.filter(d => d.data().schoolId === schoolId).map(shapeUndo)
    .filter(u => u.date >= from && u.date <= to)
    .sort(newestFirst);
}

/**
 * Every dose due at the school on `date`, one row per request and time,
 * with what was recorded for it (or null) and any records withdrawn from
 * it (newest first). Sorted by time, then child.
 *
 * The dose carries recordedBy (an account id) for the staff screen to
 * decide who may withdraw it; parent reads never use this function.
 */
async function dueOn(schoolId, date) {
  const [active, recorded, withdrawn] = await Promise.all([
    listForSchool(schoolId, { status: "active" }),
    doses().where("schoolId", "==", schoolId).where("date", "==", date).get(),
    undos().where("schoolId", "==", schoolId).where("date", "==", date).get(),
  ]);
  const byId = new Map(recorded.docs.map(d => [d.id, { ...shapeDose(d), recordedBy: d.data().recordedBy || "" }]));
  const undosOf = id => withdrawn.docs.filter(d => d.data().doseId === id).map(shapeUndo).sort(newestFirst);
  const rows = [];
  for (const req of active.filter(r => coversDate(r, date))) {
    for (const time of req.times) {
      const id = doseId(req.id, date, time);
      rows.push({ doseId: id, date, time, request: req, dose: byId.get(id) || null, undos: undosOf(id) });
    }
  }
  // A dose recorded before its request was cancelled still belongs to the day.
  for (const dose of byId.values()) {
    if (!rows.some(r => r.doseId === dose.id)) {
      const req = await getRequest(dose.requestId);
      if (req) rows.push({ doseId: dose.id, date, time: dose.time, request: req, dose, undos: undosOf(dose.id) });
    }
  }
  return rows.sort((a, b) => a.time.localeCompare(b.time) || a.request.studentName.localeCompare(b.request.studentName));
}

// ── Staff: record a dose ──────────────────────────────────────────────

/**
 * Record one scheduled dose as given or skipped. Refuses a dose that is
 * not scheduled, a day in the future, and a dose already recorded.
 */
async function recordDose({ requestId, date, time, status, note, givenAt }, { schoolId, actor, today = schoolToday() }) {
  if (!DOSE_STATUSES.includes(status)) throw new MedicationError("Choose given or skipped.");
  if (!isRealDate(date)) throw new MedicationError("Choose a valid date.");
  if (date > today) throw new MedicationError("A dose cannot be recorded for a future day.");
  const cleanNote = text(note, 200);
  if (status === "skipped" && !cleanNote) {
    throw new MedicationError("Say why the dose was not given.", 400, "REASON_REQUIRED");
  }

  let gave = "";
  if (status === "given" && givenAt) {
    if (!TIME_RE.test(givenAt)) throw new MedicationError("Enter the time it was given.", 400, "BAD_TIME");
    // The school's clock; India keeps one offset all year.
    gave = new Date(`${date}T${givenAt}:00+05:30`).toISOString();
    if (gave > nowISO()) throw new MedicationError("That time has not come yet.", 400, "FUTURE_TIME");
  }

  const req = await getRequest(requestId);
  if (!req || req.schoolId !== schoolId) throw new MedicationError("Request not found.", 404, "NOT_FOUND");
  if (!coversDate(req, date) || !req.times.includes(time)) {
    throw new MedicationError("That dose is not scheduled.", 400, "NOT_SCHEDULED");
  }

  const ref = doses().doc(doseId(requestId, date, time));
  const doc = {
    requestId, schoolId,
    studentId:      req.studentId,
    studentName:    req.studentName,
    medicineName:   req.medicineName,
    dosage:         req.dosage,
    date, time, status,
    note:           cleanNote,
    givenAt:        gave,
    recordedAt:     nowISO(),
    recordedBy:     actor?.userId || "",
    recordedByName: actor?.name || "",
  };

  const written = await db.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists) return null;
    tx.set(ref, doc);
    return doc;
  });
  if (!written) {
    const existing = shapeDose(await ref.get());
    const err = new MedicationError(
      `Already recorded as ${existing.status}${existing.recordedByName ? ` by ${existing.recordedByName}` : ""}.`,
      409, "ALREADY_RECORDED",
    );
    err.dose = existing;
    throw err;
  }
  return { dose: shapeDose({ id: ref.id, data: () => written }), request: req };
}

/** Is this very record still there? False once it was taken back or withdrawn. */
async function isStillRecorded(id, recordedAt) {
  const snap = await doses().doc(id).get();
  return snap.exists && snap.data().recordedAt === recordedAt;
}

/** Take back a dose this person recorded a moment ago. False when it is too late. */
async function undoJustNow(id, { schoolId, actor }) {
  const ref = doses().doc(String(id || ""));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const d = snap.data();
    if (d.schoolId !== schoolId || d.recordedBy !== (actor?.userId || "") || !justRecorded(d)) return false;
    tx.delete(ref);
    return true;
  });
}

// ── Staff: withdraw a dose recorded by mistake ────────────────────────

/**
 * Withdraw today's record of one dose. Only the person who recorded it may
 * withdraw it, unless `canUndoAny` (the admin tier). A reason is required.
 * The record moves to medicationDoseUndos and the dose can be recorded
 * again. Earlier days are history and cannot be changed.
 */
async function undoDose(id, { schoolId, actor, reason, canUndoAny = false, today = schoolToday() }) {
  const cleanReason = text(reason, 200);
  if (cleanReason.length < 3) {
    throw new MedicationError("Say why this record is being withdrawn.", 400, "REASON_REQUIRED");
  }
  const ref = doses().doc(String(id || ""));
  const undoneAt = nowISO();

  const undo = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) {
      throw new MedicationError("That dose has no record to withdraw.", 404, "NOT_FOUND");
    }
    const d = snap.data();
    if (d.date !== today) {
      throw new MedicationError("Only today's records can be withdrawn.", 400, "NOT_TODAY");
    }
    if (!canUndoAny && d.recordedBy !== (actor?.userId || "")) {
      throw new MedicationError(
        `Only ${d.recordedByName || "the person who recorded it"} or an admin can withdraw this record.`,
        403, "NOT_YOURS",
      );
    }
    const record = {
      doseId: ref.id,
      requestId: d.requestId, schoolId, studentId: d.studentId, studentName: d.studentName || "",
      medicineName: d.medicineName || "", dosage: d.dosage || "",
      date: d.date, time: d.time,
      previousStatus: d.status, previousNote: d.note || "",
      recordedAt: d.recordedAt || "", recordedBy: d.recordedBy || "", recordedByName: d.recordedByName || "",
      undoneAt, undoneBy: actor?.userId || "", undoneByName: actor?.name || "",
      reason: cleanReason,
    };
    tx.set(undos().doc(`${ref.id}__${Date.parse(undoneAt)}`), record);
    tx.delete(ref);
    return record;
  });
  return { undo: shapeUndo({ id: `${ref.id}__${Date.parse(undoneAt)}`, data: () => undo }), studentId: undo.studentId,
    parentKnows: !justRecorded(undo) };
}

module.exports = {
  MedicationError, MAX_TIMES, MAX_SPAN_DAYS, undoWindow,
  createRequest, getRequest, cancelRequest, getPrescription,
  listForStudent, listForSchool, dosesForStudent, undosForStudent, dueOn, recordDose, undoDose, undoJustNow, isStillRecorded,
  doseId, coversDate,
};
