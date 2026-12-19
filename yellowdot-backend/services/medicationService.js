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
 *     createdAt, updatedAt
 *
 *   medicationDoses/{requestId}__{date}__{HHmm}
 *     The id is deterministic, so one scheduled dose can only ever be
 *     recorded once: a second tap, a second phone or a retry finds the
 *     first record instead of writing another. A dose given twice is the
 *     failure this module exists to prevent.
 *     requestId, schoolId, studentId, studentName, medicineName, dosage,
 *     date, time, status ("given" | "skipped"), note,
 *     recordedAt, recordedBy, recordedByName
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
const nowISO = () => new Date().toISOString();

const MAX_TIMES      = 6;
const MAX_SPAN_DAYS  = 31;
const DOSE_STATUSES  = ["given", "skipped"];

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
    recordedAt:     d.recordedAt || "",
    recordedByName: d.recordedByName || "",
  };
}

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
    cancelledAt: "", cancelledBy: "", cancelledByName: "", cancelReason: "",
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
async function cancelRequest(id, { schoolId, actor, reason = "" }) {
  const req = await getRequest(id);
  if (!req || req.schoolId !== schoolId) throw new MedicationError("Request not found.", 404, "NOT_FOUND");
  if (req.status === "cancelled") return req;
  const now = nowISO();
  const patch = {
    status: "cancelled", cancelledAt: now,
    cancelledBy: actor?.userId || "", cancelledByName: actor?.name || "",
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

/**
 * Every dose due at the school on `date`, one row per request and time,
 * with what was recorded for it (or null). Sorted by time, then child.
 */
async function dueOn(schoolId, date) {
  const [active, recorded] = await Promise.all([
    listForSchool(schoolId, { status: "active" }),
    doses().where("schoolId", "==", schoolId).where("date", "==", date).get(),
  ]);
  const byId = new Map(recorded.docs.map(d => [d.id, shapeDose(d)]));
  const rows = [];
  for (const req of active.filter(r => coversDate(r, date))) {
    for (const time of req.times) {
      const id = doseId(req.id, date, time);
      rows.push({ doseId: id, date, time, request: req, dose: byId.get(id) || null });
    }
  }
  // A dose recorded before its request was cancelled still belongs to the day.
  for (const dose of byId.values()) {
    if (!rows.some(r => r.doseId === dose.id)) {
      const req = await getRequest(dose.requestId);
      if (req) rows.push({ doseId: dose.id, date, time: dose.time, request: req, dose });
    }
  }
  return rows.sort((a, b) => a.time.localeCompare(b.time) || a.request.studentName.localeCompare(b.request.studentName));
}

// ── Staff: record a dose ──────────────────────────────────────────────

/**
 * Record one scheduled dose as given or skipped. Refuses a dose that is
 * not scheduled, a day in the future, and a dose already recorded.
 */
async function recordDose({ requestId, date, time, status, note }, { schoolId, actor, today = schoolToday() }) {
  if (!DOSE_STATUSES.includes(status)) throw new MedicationError("Choose given or skipped.");
  if (!isRealDate(date)) throw new MedicationError("Choose a valid date.");
  if (date > today) throw new MedicationError("A dose cannot be recorded for a future day.");
  const cleanNote = text(note, 200);
  if (status === "skipped" && !cleanNote) {
    throw new MedicationError("Say why the dose was not given.", 400, "REASON_REQUIRED");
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

module.exports = {
  MedicationError, MAX_TIMES, MAX_SPAN_DAYS,
  createRequest, getRequest, cancelRequest, getPrescription,
  listForStudent, listForSchool, dosesForStudent, dueOn, recordDose,
  doseId, coversDate,
};
