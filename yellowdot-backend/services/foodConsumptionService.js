/**
 * foodConsumptionService.js — Firestore-backed food consumption log
 * ──────────────────────────────────────────────────────────────────
 * Collection: foodConsumption/{entryId}
 * Deterministic ID: FC-{date}-{studentId}-{mealType}
 * Fields: entryId, date, studentId, studentName, class, mealType,
 *         foodItem, quantity, unit, status, notes, updatedBy,
 *         schoolId, centerId, center, createdAt, updatedAt
 */

const { db } = require("../firebaseAdmin");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const col = () => db.collection("foodConsumption");

function nowISO() { return new Date().toISOString(); }

function docToEntry(snap) {
  const d = snap.data() || {};
  return {
    entryId:     d.entryId     || snap.id,
    date:        d.date        || "",
    studentId:   d.studentId   || "",
    studentName: d.studentName || "",
    class:       d.class       || "",
    mealType:    d.mealType    || "",
    foodItem:    d.foodItem    || "",
    quantity:    d.quantity    || "",
    unit:        d.unit        || "",
    status:      d.status      || "",
    notes:       d.notes       || "",
    updatedBy:   d.updatedBy   || "",
    schoolId:    d.schoolId    || SCHOOL_ID,
    centerId:    d.centerId    || d.center || "",
    center:      d.centerId    || d.center || "",
    createdAt:   d.createdAt   || "",
    updatedAt:   d.updatedAt   || "",
  };
}

async function getConsumption({ date, studentId, class: cls, schoolId = SCHOOL_ID, centerId } = {}) {
  let q = col().where("schoolId", "==", schoolId);
  if (date)      q = q.where("date",      "==", date);
  if (studentId) q = q.where("studentId", "==", studentId);
  // Push class filter to Firestore when possible to reduce read bandwidth
  if (cls)       q = q.where("class",     "==", cls);
  const snap = await q.get();
  let entries = snap.docs.map(docToEntry);
  // centerId filter still in JS (not always present in query params)
  if (centerId) entries = entries.filter(e => e.centerId === centerId);
  entries.sort((a, b) => b.date.localeCompare(a.date));
  return entries;
}

async function upsertConsumption(data, { schoolId = SCHOOL_ID, centerId = "", actorUserId = "system" } = {}) {
  const date           = data.date      || new Date().toISOString().slice(0, 10);
  const studentId      = data.studentId || "";
  const mealType       = data.mealType  || "";
  const entryId        = `FC-${date}-${studentId}-${mealType}`;
  const ref            = col().doc(entryId);
  const existing       = await ref.get();
  const resolvedCenter = centerId || data.centerId || data.center || "";

  const doc = {
    entryId,
    date,
    studentId,
    studentName: data.studentName || "",
    class:       data.class       || "",
    mealType,
    foodItem:    data.foodItem    || "",
    quantity:    data.quantity    || "",
    unit:        data.unit        || "",
    status:      data.status      || "",
    notes:       data.notes       || "",
    updatedBy:   data.updatedBy   || actorUserId,
    schoolId,
    centerId:    resolvedCenter,
    center:      resolvedCenter,
    createdAt:   existing.exists ? (existing.data().createdAt || nowISO()) : nowISO(),
    updatedAt:   nowISO(),
    updatedBy:   data.updatedBy || actorUserId,
  };

  await ref.set(doc, { merge: true });
  console.log(`[foodConsumption] upserted ${entryId} qty=${doc.quantity} status=${doc.status}`);
  return doc;
}

/**
 * Removes what was logged for one child and meal, as if it never was. Returns
 * how many rows went; none is fine, the amount may not have been saved yet.
 */
async function clearConsumption({ date, studentId, mealType, schoolId = SCHOOL_ID, centerId }) {
  const snap = await col()
    .where("schoolId",  "==", schoolId)
    .where("date",      "==", date)
    .where("studentId", "==", studentId)
    .get();
  const rows = snap.docs.filter(d => {
    const e = docToEntry(d);
    return e.mealType === mealType && (!centerId || e.centerId === centerId);
  });
  await Promise.all(rows.map(d => col().doc(d.id).delete()));
  return rows.length;
}

/** How long staff may correct or undo an entry before the parent hears. Tests shorten it. */
const tellAfter = { ms: 15_000 };

/** The entry as saved now, with what the parent was last told; null once cleared. */
async function currentEntry(entryId) {
  const snap = await col().doc(entryId).get();
  return snap.exists ? { ...docToEntry(snap), told: snap.data().told || "" } : null;
}

/** Remembers what the parent was told, so the same amount is not sent twice. */
async function markTold(entryId, told) {
  await col().doc(entryId).update({ told });
}

module.exports = { getConsumption, upsertConsumption, clearConsumption, tellAfter, currentEntry, markTold };
