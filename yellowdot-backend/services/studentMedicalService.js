/**
 * studentMedicalService.js — Firestore-backed student medical records
 * ────────────────────────────────────────────────────────────────────
 * Stored as a subcollection: students/{studentId}/medical/record
 * (single doc per student — upsert pattern)
 * schoolId isolation is inherited from the parent student document.
 */

const { db } = require("../firebaseAdmin");

// "None" typed in the allergy box is an answer, not an allergy.
const NO_ALLERGY = /^(-+|n\/?a|nil|no|none|not? (any |known )*allerg(y|ies)|none known|not applicable)[.!]?$/i;
const saysNoAllergy = (text) => NO_ALLERGY.test(String(text || "").trim());

function nowISO() { return new Date().toISOString(); }

function medRef(studentId) {
  return db.collection("students").doc(studentId).collection("medical").doc("record");
}

function docToMedical(snap, studentId) {
  const d = snap.data() || {};
  return {
    studentId:      studentId        || "",
    bloodGroup:     d.bloodGroup     || "",
    allergies:      d.allergies      || "",
    noAllergies:    saysNoAllergy(d.allergies),
    medications:    d.medications    || "",
    doctorName:     d.doctorName     || "",
    doctorPhone:    d.doctorPhone    || "",
    emergencyNotes: d.emergencyNotes || "",
    notes:          d.notes          || "",
    createdAt:      d.createdAt      || "",
    updatedAt:      d.updatedAt      || "",
    updatedBy:      d.updatedBy      || "",
  };
}

async function get(studentId) {
  const snap = await medRef(studentId).get();
  if (!snap.exists) return null;
  return docToMedical(snap, studentId);
}

async function upsert({ studentId, bloodGroup, allergies, medications, doctorName, doctorPhone, emergencyNotes, notes }, { actorUserId = "system" } = {}) {
  const ref      = medRef(studentId);
  const existing = await ref.get();
  const doc = {
    bloodGroup:     bloodGroup     || "",
    allergies:      allergies      || "",
    medications:    medications    || "",
    doctorName:     doctorName     || "",
    doctorPhone:    doctorPhone    || "",
    emergencyNotes: emergencyNotes || "",
    notes:          notes          || "",
    createdAt:      existing.exists ? (existing.data().createdAt || nowISO()) : nowISO(),
    updatedAt:      nowISO(),
    updatedBy:      actorUserId,
  };
  await ref.set(doc, { merge: true });
  return docToMedical({ data: () => doc }, studentId);
}

/**
 * What each child's record says about allergies, for children whose record
 * answers it: { studentId: "Peanuts, egg" }, or "" for "none". A child left out
 * has no answer yet.
 */
async function allergyAnswers(studentIds) {
  const records = await Promise.all(studentIds.map(id => get(id)));
  const out = {};
  records.forEach((r, i) => {
    const text = String(r?.allergies || "").trim();
    if (text) out[studentIds[i]] = saysNoAllergy(text) ? "" : text;
  });
  return out;
}

/** { studentId: "peanuts, egg" } for the children who have an allergy recorded. */
async function allergiesFor(studentIds) {
  return Object.fromEntries(Object.entries(await allergyAnswers(studentIds)).filter(([, text]) => text));
}

module.exports = { get, upsert, allergiesFor, allergyAnswers };
