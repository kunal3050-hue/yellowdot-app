/**
 * vaccinationService.js — Vaccination & growth (roadmap module 51)
 * ─────────────────────────────────────────────────────────────────────
 * Vaccines: each child's doses come from the school's schedule (IAP,
 * vaccineSchedule.js) and the date of birth. A parent marks a dose given,
 * with an optional photo of the card; school staff verify it. Staff can also
 * record a dose themselves. A parent may mark an optional dose skipped, which
 * stops its reminders.
 *
 * Growth: staff measure height and weight; each measurement is placed against
 * the WHO standards (whoGrowth.js). A weight-for-age below the 3rd or above
 * the 97th percentile is flagged for staff; parents see the chart, never the flag.
 *
 * Collections (none reuse the orphaned finance names)
 *   vaccineSchedules/{schoolId}
 *     off[] (IAP codes switched off), custom[] { code, name, atMonths, note },
 *     updatedAt, updatedByName
 *   vaccineRecords/{studentId}__{code}
 *     One per child and dose, so a second tap or phone finds the first record.
 *     schoolId, studentId, studentName, code, name, givenOn, note,
 *     status "reported" | "verified" | "declined" | "rejected",
 *     side "parent" | "school", hasPhoto, declineReason,
 *     reportedAt, reportedBy, reportedByName,
 *     verifiedAt, verifiedBy, verifiedByName,
 *     rejectedAt, rejectedByName, rejectReason
 *   vaccineCardPhotos/{recordId}
 *     photo (inline base64, same size rule as gate photos), schoolId, studentId
 *     Kept apart so lists never ship the pictures.
 *   growthMeasurements/{studentId}__{date}
 *     One per child and day: entering the class again that day corrects it.
 *     schoolId, studentId, studentName, date, heightCm, weightKg,
 *     recordedAt, recordedBy, recordedByName
 *
 * Only "==" queries, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { photoTooLarge } = require("../utils/photo");
const sched = require("./vaccineSchedule");
const who = require("./whoGrowth");

const schedules    = () => db.collection("vaccineSchedules");
const records      = () => db.collection("vaccineRecords");
const photos       = () => db.collection("vaccineCardPhotos");
const measurements = () => db.collection("growthMeasurements");
const nowISO = () => new Date().toISOString();

const MAX_CUSTOM = 30;
const HEIGHT_RANGE = [30, 180];   // cm
const WEIGHT_RANGE = [1, 80];     // kg
const FLAG_LOW = 3, FLAG_HIGH = 97;

class VaccinationError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "VaccinationError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isActive = s => String(s.status || "Active").toLowerCase() === "active";
const recordId = (studentId, code) => `${studentId}__${code}`;
const measurementId = (studentId, date) => `${studentId}__${date}`;

// ── Children ──────────────────────────────────────────────────────────

function shapeStudent(id, d) {
  return {
    studentId:   d.studentId || id,
    studentName: d.studentName || d.name || "",
    classId:     d.classId || "",
    className:   d.class || "",
    dob:         sched.normaliseDob(d.dob || d.dateOfBirth),
    gender:      d.gender || "",
    sex:         who.sexOf(d.gender),
    status:      d.status || "Active",
  };
}

/** A child in this school (doc keyed by id or by studentId), or null. */
async function getStudent(studentId, schoolId) {
  const id = String(studentId || "");
  if (!id) return null;
  let snap = await db.collection("students").doc(id).get();
  let data = snap.exists ? snap.data() : null;
  let docId = id;
  if (!data) {
    const q = await db.collection("students").where("studentId", "==", id).limit(1).get();
    data = q.docs[0]?.data() || null;
    docId = q.docs[0]?.id || id;
  }
  if (!data || data.schoolId !== schoolId) return null;
  return shapeStudent(docId, data);
}

async function activeStudents(schoolId, { classId, className } = {}) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => shapeStudent(d.id, d.data()))
    .filter(isActive)
    .filter(s => !classId || (s.classId ? s.classId === classId : s.className === className))
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
}

// ── Schedule settings ─────────────────────────────────────────────────

async function getSettings(schoolId) {
  const snap = await schedules().doc(schoolId).get();
  const d = snap.exists ? snap.data() : {};
  return {
    off: Array.isArray(d.off) ? d.off : [],
    custom: Array.isArray(d.custom) ? d.custom : [],
    updatedAt: d.updatedAt || "",
    updatedByName: d.updatedByName || "",
  };
}

async function scheduleFor(schoolId) {
  return sched.effectiveSchedule(await getSettings(schoolId));
}

/** Replace the school's switches and own doses. Codes of own doses are kept when given. */
async function saveSettings(schoolId, body, actor) {
  const off = [...new Set((Array.isArray(body?.off) ? body.off : []).filter(c => sched.IAP_CODES.has(c)))];
  const input = Array.isArray(body?.custom) ? body.custom : [];
  if (input.length > MAX_CUSTOM) throw new VaccinationError(`At most ${MAX_CUSTOM} school vaccines.`);
  const used = new Set();
  const custom = input.map((c, i) => {
    const name = text(c?.name, 60);
    if (!name) throw new VaccinationError(`School vaccine ${i + 1} needs a name.`);
    const atMonths = Number(c?.atMonths);
    if (!Number.isInteger(atMonths) || atMonths < 0 || atMonths > 120) {
      throw new VaccinationError(`"${name}": the age must be whole months from 0 to 120.`);
    }
    let code = /^c_[a-z0-9]{4,20}$/.test(c?.code || "") ? c.code : "";
    if (!code || used.has(code)) code = `c_${Math.random().toString(36).slice(2, 10)}`;
    used.add(code);
    return { code, name, atMonths, note: text(c?.note, 120) };
  });
  const doc = { schoolId, off, custom, updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name || "" };
  await schedules().doc(schoolId).set(doc);
  return getSettings(schoolId);
}

// ── Vaccine records ───────────────────────────────────────────────────

function shapeRecord(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    id:             snap.id || d.id,
    studentId:      d.studentId || "",
    studentName:    d.studentName || "",
    code:           d.code || "",
    name:           d.name || "",
    givenOn:        d.givenOn || "",
    note:           d.note || "",
    status:         d.status || "reported",
    side:           d.side || "parent",
    hasPhoto:       !!d.hasPhoto,
    declineReason:  d.declineReason || "",
    reportedAt:     d.reportedAt || "",
    reportedByName: d.reportedByName || "",
    verifiedAt:     d.verifiedAt || "",
    verifiedByName: d.verifiedByName || "",
    rejectedAt:     d.rejectedAt || "",
    rejectedByName: d.rejectedByName || "",
    rejectReason:   d.rejectReason || "",
  };
}

async function recordsOfStudent(studentId, schoolId) {
  const snap = await records().where("studentId", "==", studentId).get();
  return snap.docs.map(shapeRecord).filter((r, i) => snap.docs[i].data().schoolId === schoolId);
}

async function recordsOfSchool(schoolId) {
  const snap = await records().where("schoolId", "==", schoolId).get();
  return snap.docs.map(shapeRecord);
}

/** Each scheduled dose with its due date, status and record (if any). */
function vaccineRows(student, schedule, recs, today) {
  const byCode = new Map(recs.map(r => [r.code, r]));
  return schedule.map(dose => {
    const record = byCode.get(dose.code) || null;
    const { dueDate, status } = sched.doseStatus(dose, student.dob, record, today);
    return {
      code: dose.code, name: dose.name, group: dose.group, optional: !!dose.optional, custom: !!dose.custom,
      note: dose.note || "", dueDate, status, record,
    };
  });
}

/**
 * A child's card counts as entered once anything is on record for them
 * (given, reported by a parent, or skipped). Until then their past doses are
 * unknown rather than overdue: a school opening this module has cards on
 * paper, and calling every child "43 overdue" says nothing.
 */
function hasCard(recs) {
  return recs.some(r => r.status !== "rejected");
}

function counts(rows) {
  const c = { due: 0, overdue: 0, reported: 0, verified: 0, declined: 0, upcoming: 0, unknown: 0 };
  for (const r of rows) c[r.status] = (c[r.status] || 0) + 1;
  return c;
}

function checkGivenOn(givenOn, student, today) {
  if (!sched.isRealDate(givenOn)) throw new VaccinationError("Enter the date the dose was given.");
  if (givenOn > today) throw new VaccinationError("The date given cannot be in the future.");
  if (student.dob && sched.isRealDate(student.dob) && givenOn < student.dob) {
    throw new VaccinationError("The date given is before the child's date of birth.");
  }
}

async function doseOf(schoolId, code) {
  const dose = (await scheduleFor(schoolId)).find(d => d.code === code);
  if (!dose) throw new VaccinationError("That vaccine is not on the school's schedule.", 404, "NOT_FOUND");
  return dose;
}

/**
 * A parent says a dose was given. Refused once the school has verified it;
 * otherwise it replaces their earlier report (or a rejected one).
 */
async function reportDose({ student, code, givenOn, note, photo }, { schoolId, parent }) {
  const today = schoolToday();
  const dose = await doseOf(schoolId, code);
  checkGivenOn(givenOn, student, today);
  if (photo != null && photo !== "" && (typeof photo !== "string" || !photo.startsWith("data:image/"))) {
    throw new VaccinationError("The card photo must be a picture.");
  }
  if (photoTooLarge(photo)) throw new VaccinationError("The card photo is too large. Please take it again.", 413, "PHOTO_TOO_LARGE");

  const id = recordId(student.studentId, code);
  const ref = records().doc(id);
  const existing = await ref.get();
  if (existing.exists && existing.data().status === "verified") {
    throw new VaccinationError("The school has already confirmed this dose.", 409, "ALREADY_VERIFIED");
  }
  const hasPhoto = typeof photo === "string" && photo.length > 0;
  const doc = {
    schoolId, studentId: student.studentId, studentName: student.studentName,
    code, name: dose.name, givenOn, note: text(note, 200),
    status: "reported", side: "parent", hasPhoto, declineReason: "",
    reportedAt: nowISO(), reportedBy: parent.userId, reportedByName: parent.name || "",
    verifiedAt: "", verifiedBy: "", verifiedByName: "",
    rejectedAt: "", rejectedByName: "", rejectReason: "",
  };
  await ref.set(doc);
  if (hasPhoto) await photos().doc(id).set({ photo, schoolId, studentId: student.studentId });
  else await photos().doc(id).delete();
  return shapeRecord({ id, ...doc });
}

/** A parent chooses not to give an optional dose: its reminders stop. */
async function declineDose({ student, code, reason }, { schoolId, parent }) {
  const dose = await doseOf(schoolId, code);
  if (!dose.optional && !dose.custom) {
    throw new VaccinationError("Only optional vaccines can be skipped. Please speak to the school.", 400, "NOT_OPTIONAL");
  }
  const id = recordId(student.studentId, code);
  const ref = records().doc(id);
  const existing = await ref.get();
  if (existing.exists && existing.data().status === "verified") {
    throw new VaccinationError("The school has already confirmed this dose.", 409, "ALREADY_VERIFIED");
  }
  const doc = {
    schoolId, studentId: student.studentId, studentName: student.studentName,
    code, name: dose.name, givenOn: "", note: "",
    status: "declined", side: "parent", hasPhoto: false, declineReason: text(reason, 200),
    reportedAt: nowISO(), reportedBy: parent.userId, reportedByName: parent.name || "",
    verifiedAt: "", verifiedBy: "", verifiedByName: "",
    rejectedAt: "", rejectedByName: "", rejectReason: "",
  };
  await ref.set(doc);
  await photos().doc(id).delete();
  return shapeRecord({ id, ...doc });
}

/** A parent takes back their own report or skip, until the school verifies it. */
async function withdrawByParent({ student, code }, { schoolId }) {
  const id = recordId(student.studentId, code);
  const snap = await records().doc(id).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new VaccinationError("Nothing recorded for this dose.", 404, "NOT_FOUND");
  const d = snap.data();
  if (d.status === "verified") throw new VaccinationError("The school has already confirmed this dose.", 409, "ALREADY_VERIFIED");
  if (d.side !== "parent") throw new VaccinationError("The school recorded this dose. Please speak to the school.", 409, "SCHOOL_RECORD");
  await records().doc(id).delete();
  await photos().doc(id).delete();
  return { id };
}

/** Staff record a dose from the card; verified at once when the role may verify. */
async function staffRecordDose({ student, code, givenOn, note }, { schoolId, actor, verify }) {
  const today = schoolToday();
  const dose = await doseOf(schoolId, code);
  checkGivenOn(givenOn, student, today);
  const id = recordId(student.studentId, code);
  const ref = records().doc(id);
  const existing = await ref.get();
  const prev = existing.exists ? existing.data() : {};
  const at = nowISO();
  const doc = {
    schoolId, studentId: student.studentId, studentName: student.studentName,
    code, name: dose.name, givenOn, note: text(note, 200),
    status: verify ? "verified" : "reported", side: "school",
    hasPhoto: !!prev.hasPhoto, declineReason: "",
    reportedAt: at, reportedBy: actor.id, reportedByName: actor.name || "",
    verifiedAt: verify ? at : "", verifiedBy: verify ? actor.id : "", verifiedByName: verify ? actor.name || "" : "",
    rejectedAt: "", rejectedByName: "", rejectReason: "",
  };
  await ref.set(doc);
  return shapeRecord({ id, ...doc });
}

const CARD_MAX = 80;

/**
 * Several doses from one vaccination card at once: [{ code, givenOn }], and
 * `skipped`: optional doses the card does not show, recorded as not given.
 * Staff (`actor`) record them, verified when `verify`; a parent's go in as
 * reports for the school to check. Every entry is checked before anything is
 * written, so a bad date saves nothing. Doses the school already verified are
 * left alone.
 */
async function saveCard({ student, doses, skipped = [] }, { schoolId, actor = null, parent = null, verify = false }) {
  if (!Array.isArray(doses)) doses = [];
  if (!Array.isArray(skipped)) skipped = [];
  if (!doses.length && !skipped.length) throw new VaccinationError("Tick at least one dose.");
  if (doses.length > CARD_MAX) throw new VaccinationError(`At most ${CARD_MAX} doses at a time.`);
  const today = schoolToday();
  const schedule = await scheduleFor(schoolId);
  const byCode = new Map(schedule.map(d => [d.code, d]));
  const seen = new Set();
  const clean = [];
  for (const e of doses) {
    const code = String(e?.code || "");
    const dose = byCode.get(code);
    if (!dose) throw new VaccinationError("A ticked vaccine is not on the school's schedule.", 404, "NOT_FOUND");
    if (seen.has(code)) continue;
    seen.add(code);
    const givenOn = String(e?.givenOn || "");
    try { checkGivenOn(givenOn, student, today); }
    catch (err) { throw new VaccinationError(`${dose.name}: ${err.message}`); }
    clean.push({ code, givenOn });
  }
  // Optional doses the card does not show: recorded as not given, so they stop counting as overdue.
  const notGiven = [];
  for (const raw of skipped) {
    const code = String(raw || "");
    const dose = byCode.get(code);
    if (!dose || seen.has(code)) continue;
    if (!dose.optional && !dose.custom) continue;   // a required dose left off stays due: that is a real gap
    seen.add(code);
    notGiven.push(dose);
  }
  const existing = new Map((await recordsOfStudent(student.studentId, schoolId)).map(r => [r.code, r]));
  const saved = [];
  let left = 0;
  for (const dose of notGiven) {
    if (existing.get(dose.code) && existing.get(dose.code).status !== "rejected") continue;
    const id = recordId(student.studentId, dose.code);
    const who = parent ? { id: parent.userId, name: parent.name || "" } : { id: actor.id, name: actor.name || "" };
    const doc = {
      schoolId, studentId: student.studentId, studentName: student.studentName,
      code: dose.code, name: dose.name, givenOn: "", note: "",
      status: "declined", side: parent ? "parent" : "school", hasPhoto: false, declineReason: "Not on the vaccination card",
      reportedAt: nowISO(), reportedBy: who.id, reportedByName: who.name,
      verifiedAt: "", verifiedBy: "", verifiedByName: "",
      rejectedAt: "", rejectedByName: "", rejectReason: "",
    };
    await records().doc(id).set(doc);
    await photos().doc(id).delete();
  }
  for (const { code, givenOn } of clean) {
    if (existing.get(code)?.status === "verified") { left++; continue; }
    saved.push(parent
      ? await reportDose({ student, code, givenOn, note: "From the vaccination card" }, { schoolId, parent })
      : await staffRecordDose({ student, code, givenOn, note: "" }, { schoolId, actor, verify }));
  }
  return { saved: saved.length, skipped: left, notGiven: notGiven.length, records: saved };
}

/** Every parent report for one child confirmed at once. */
async function verifyAllOfChild(student, { schoolId, actor }) {
  const recs = (await recordsOfStudent(student.studentId, schoolId)).filter(r => r.status === "reported");
  const out = [];
  for (const r of recs) out.push(await verifyRecord(r.id, { schoolId, actor }));
  return { verified: out.length, records: out };
}

async function ownRecord(id, schoolId) {
  const snap = await records().doc(String(id || "")).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new VaccinationError("Record not found.", 404, "NOT_FOUND");
  return snap;
}

async function verifyRecord(id, { schoolId, actor }) {
  const snap = await ownRecord(id, schoolId);
  const d = snap.data();
  if (d.status !== "reported") throw new VaccinationError("Only a reported dose can be verified.", 409, "NOT_REPORTED");
  const upd = { status: "verified", verifiedAt: nowISO(), verifiedBy: actor.id, verifiedByName: actor.name || "" };
  await records().doc(snap.id).update(upd);
  return shapeRecord({ id: snap.id, ...d, ...upd });
}

/** The card does not show it: the parent sees why and may report again. */
async function rejectRecord(id, { schoolId, actor, reason }) {
  const snap = await ownRecord(id, schoolId);
  const d = snap.data();
  if (d.status !== "reported") throw new VaccinationError("Only a reported dose can be sent back.", 409, "NOT_REPORTED");
  const why = text(reason, 200);
  if (!why) throw new VaccinationError("Say why, so the parent knows what to send.");
  const upd = { status: "rejected", rejectedAt: nowISO(), rejectedBy: actor.id, rejectedByName: actor.name || "", rejectReason: why };
  await records().doc(snap.id).update(upd);
  return shapeRecord({ id: snap.id, ...d, ...upd });
}

async function removeRecord(id, { schoolId }) {
  const snap = await ownRecord(id, schoolId);
  await records().doc(snap.id).delete();
  await photos().doc(snap.id).delete();
  return { id: snap.id, studentId: snap.data().studentId };
}

async function getRecord(id, schoolId) {
  const snap = await records().doc(String(id || "")).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) return null;
  return shapeRecord(snap);
}

async function getPhoto(id) {
  const snap = await photos().doc(id).get();
  return snap.exists ? snap.data().photo || "" : "";
}

// ── Growth ────────────────────────────────────────────────────────────

function shapeMeasurement(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    id: snap.id || d.id,
    studentId: d.studentId || "",
    date: d.date || "",
    heightCm: typeof d.heightCm === "number" ? d.heightCm : null,
    weightKg: typeof d.weightKg === "number" ? d.weightKg : null,
    recordedAt: d.recordedAt || "",
    recordedByName: d.recordedByName || "",
  };
}

/** Age, BMI and WHO percentiles for one measurement; `flag` set outside 3rd–97th weight-for-age. */
function assess(student, m) {
  const months = who.ageInMonths(student.dob, m.date);
  const sex = student.sex;
  const ok = sex && months != null && months <= who.MAX_MONTHS;
  const weightPct = ok && m.weightKg ? who.percentile("weight", sex, months, m.weightKg) : null;
  const heightPct = ok && m.heightCm ? who.percentile("height", sex, months, m.heightCm) : null;
  let flag = "";
  if (weightPct != null && weightPct < FLAG_LOW) flag = "low";
  else if (weightPct != null && weightPct > FLAG_HIGH) flag = "high";
  return {
    ...m,
    ageMonths: months == null ? null : Math.round(months * 10) / 10,
    bmi: who.bmi(m.heightCm, m.weightKg),
    weightPercentile: weightPct, heightPercentile: heightPct, flag,
  };
}

async function measurementsOfStudent(studentId, schoolId) {
  const snap = await measurements().where("studentId", "==", studentId).get();
  return snap.docs
    .filter(d => d.data().schoolId === schoolId)
    .map(shapeMeasurement)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function num(v) {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : NaN;
}

/**
 * Save a class's measurements for one date. Each entry { studentId, heightCm, weightKg };
 * an entry with neither is skipped. Out-of-range values are refused with the child's name.
 */
async function saveMeasurements(schoolId, { date, entries }, actor) {
  const today = schoolToday();
  if (!sched.isRealDate(date)) throw new VaccinationError("Choose the date measured.");
  if (date > today) throw new VaccinationError("The date measured cannot be in the future.");
  if (!Array.isArray(entries) || !entries.length) throw new VaccinationError("Enter at least one measurement.");
  if (entries.length > 200) throw new VaccinationError("At most 200 children at a time.");

  const prepared = [];
  for (const e of entries) {
    const heightCm = num(e?.heightCm), weightKg = num(e?.weightKg);
    if (heightCm == null && weightKg == null) continue;
    const student = await getStudent(e?.studentId, schoolId);
    if (!student) throw new VaccinationError("A child in the list is not in this school.", 404, "NOT_FOUND");
    const who_ = student.studentName || "A child";
    if (Number.isNaN(heightCm) || (heightCm != null && (heightCm < HEIGHT_RANGE[0] || heightCm > HEIGHT_RANGE[1]))) {
      throw new VaccinationError(`${who_}: height must be between ${HEIGHT_RANGE[0]} and ${HEIGHT_RANGE[1]} cm.`);
    }
    if (Number.isNaN(weightKg) || (weightKg != null && (weightKg < WEIGHT_RANGE[0] || weightKg > WEIGHT_RANGE[1]))) {
      throw new VaccinationError(`${who_}: weight must be between ${WEIGHT_RANGE[0]} and ${WEIGHT_RANGE[1]} kg.`);
    }
    prepared.push({ student, heightCm, weightKg });
  }
  if (!prepared.length) throw new VaccinationError("Enter at least one measurement.");

  const at = nowISO();
  const saved = [];
  for (const { student, heightCm, weightKg } of prepared) {
    const id = measurementId(student.studentId, date);
    const doc = {
      schoolId, studentId: student.studentId, studentName: student.studentName, date,
      heightCm, weightKg, recordedAt: at, recordedBy: actor.id, recordedByName: actor.name || "",
    };
    await measurements().doc(id).set(doc);
    saved.push(assess(student, shapeMeasurement({ id, ...doc })));
  }
  return saved;
}

async function removeMeasurement(id, { schoolId }) {
  const snap = await measurements().doc(String(id || "")).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new VaccinationError("Measurement not found.", 404, "NOT_FOUND");
  await measurements().doc(snap.id).delete();
  return { id: snap.id };
}

/** A class on one date: each child with that day's measurement and the last one before it. */
async function classSheet(schoolId, cls, date) {
  if (!sched.isRealDate(date)) throw new VaccinationError("Choose the date measured.");
  const kids = await activeStudents(schoolId, { classId: cls.id, className: cls.name });
  const snap = await measurements().where("schoolId", "==", schoolId).get();
  const byChild = new Map();
  for (const d of snap.docs) {
    const m = shapeMeasurement(d);
    if (!byChild.has(m.studentId)) byChild.set(m.studentId, []);
    byChild.get(m.studentId).push(m);
  }
  return kids.map(s => {
    const list = (byChild.get(s.studentId) || []).sort((a, b) => a.date.localeCompare(b.date));
    const onDate = list.find(m => m.date === date) || null;
    const before = list.filter(m => m.date < date).pop() || null;
    return {
      studentId: s.studentId, studentName: s.studentName, dob: s.dob, sex: s.sex,
      current: onDate ? assess(s, onDate) : null,
      previous: before ? assess(s, before) : null,
    };
  });
}

/** Chart data: measurements with percentiles, plus WHO lines up to six months past today's age. */
function growthChart(student, list, today, { withFlags }) {
  const points = list.map(m => {
    const a = assess(student, m);
    if (withFlags) return a;
    const { flag, weightPercentile, heightPercentile, ...shown } = a;
    return shown;
  });
  const ageNow = who.ageInMonths(student.dob, today);
  const maxPoint = Math.max(0, ...points.map(p => p.ageMonths || 0));
  const to = Math.min(who.MAX_MONTHS, Math.max(ageNow ?? 0, maxPoint) + 6);
  const sex = student.sex;
  return {
    sex, ageMonths: ageNow == null ? null : Math.round(ageNow * 10) / 10,
    points,
    bands: sex && ageNow != null ? { weight: who.bands("weight", sex, to), height: who.bands("height", sex, to) } : null,
    bandsMissing: !sex ? "gender" : ageNow == null ? "dob" : ageNow > who.MAX_MONTHS ? "age" : "",
  };
}

// ── Pulling it together ──────────────────────────────────────────────

/** Everything about one child. `staff` adds the growth flag and percentiles. */
async function childHealth(student, schoolId, { staff = false } = {}) {
  const today = schoolToday();
  const [schedule, recs, list] = await Promise.all([
    scheduleFor(schoolId), recordsOfStudent(student.studentId, schoolId), measurementsOfStudent(student.studentId, schoolId),
  ]);
  const vaccines = vaccineRows(student, schedule, recs, today);
  return {
    today,
    child: { studentId: student.studentId, studentName: student.studentName, className: student.className, dob: student.dob, sex: student.sex },
    vaccines, counts: counts(vaccines), cardEntered: hasCard(recs),
    growth: growthChart(student, list, today, { withFlags: staff }),
  };
}

/** One row per active child: dose counts, latest measurement, growth flag. */
async function overview(schoolId, { classId, className } = {}) {
  const today = schoolToday();
  const [kids, schedule, recs, msnap] = await Promise.all([
    activeStudents(schoolId, { classId, className }), scheduleFor(schoolId), recordsOfSchool(schoolId),
    measurements().where("schoolId", "==", schoolId).get(),
  ]);
  const recsBy = new Map();
  for (const r of recs) { if (!recsBy.has(r.studentId)) recsBy.set(r.studentId, []); recsBy.get(r.studentId).push(r); }
  const lastBy = new Map();
  for (const d of msnap.docs) {
    const m = shapeMeasurement(d);
    const cur = lastBy.get(m.studentId);
    if (!cur || m.date > cur.date) lastBy.set(m.studentId, m);
  }
  return kids.map(s => {
    const mine = recsBy.get(s.studentId) || [];
    const rows = vaccineRows(s, schedule, mine, today);
    const c = counts(rows);
    const last = lastBy.get(s.studentId);
    const cardEntered = hasCard(mine);
    const pick = st => (cardEntered ? rows.filter(r => r.status === st) : [])
      .map(r => ({ code: r.code, name: r.name, dueDate: r.dueDate }));
    const next = rows.find(r => r.status === "upcoming");
    return {
      studentId: s.studentId, studentName: s.studentName, className: s.className, classId: s.classId,
      dob: s.dob, sex: s.sex, counts: c, cardEntered,
      // Until the card is entered, past doses are unknown: nothing is overdue or due.
      overdue: pick("overdue"),
      dueNow: pick("due"),
      toVerify: rows.filter(r => r.status === "reported" && r.record?.side === "parent")
        .map(r => ({ code: r.code, name: r.name, givenOn: r.record.givenOn, hasPhoto: r.record.hasPhoto })),
      next: next ? { code: next.code, name: next.name, dueDate: next.dueDate } : null,
      lastGrowth: last ? assess(s, last) : null,
    };
  });
}

/** Parent reports waiting for the school to check, oldest first. */
async function pendingReports(schoolId) {
  return (await recordsOfSchool(schoolId))
    .filter(r => r.status === "reported" && r.side === "parent")
    .sort((a, b) => a.reportedAt.localeCompare(b.reportedAt));
}

module.exports = {
  VaccinationError, FLAG_LOW, FLAG_HIGH, HEIGHT_RANGE, WEIGHT_RANGE,
  getStudent, activeStudents,
  getSettings, saveSettings, scheduleFor,
  recordsOfStudent, recordsOfSchool, vaccineRows, counts, hasCard,
  reportDose, declineDose, withdrawByParent, staffRecordDose, saveCard, verifyAllOfChild, CARD_MAX,
  verifyRecord, rejectRecord, removeRecord, getRecord, getPhoto,
  saveMeasurements, removeMeasurement, classSheet, measurementsOfStudent, assess, growthChart,
  childHealth, overview, pendingReports,
};
