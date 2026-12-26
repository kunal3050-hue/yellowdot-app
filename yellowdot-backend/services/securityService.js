/**
 * securityService.js — Smart Child Security System
 * ──────────────────────────────────────────────────────────────────
 *
 * Firestore collections:
 *   pickupRequests/{requestId}  — unknown pickup person approvals
 *
 * Child status is derived live from parentAttendance (today's records).
 */

const { db } = require("../firebaseAdmin");
const parentAttSvc = require("./parentAttendanceService");
const { schoolToday } = require("../utils/schoolDate");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

function nowISO() { return new Date().toISOString(); }
function today()  { return schoolToday(); }

const reqCol = () => db.collection("pickupRequests");

// ── Child Status ───────────────────────────────────────────────────
// Derives PRESENT / CHECKED_OUT / NOT_ARRIVED from today's parentAttendance.
// Most recent record wins.

async function getChildStatus(studentId, { schoolId = SCHOOL_ID, centerId } = {}) {
  const entries = await parentAttSvc.getAll({
    date: today(),
    studentId,
    schoolId,
    centerId: centerId || undefined,
  });

  if (!entries.length) {
    return {
      status:         "NOT_ARRIVED",
      lastAction:     null,
      lastActionTime: null,
      checkinTime:    null,
      gate:           null,
    };
  }

  // entries are already sorted newest-first by createdAt
  const latest  = entries[0];
  const checkin  = entries.find(e => e.action === "Check_In");

  if (latest.action === "Check_In") {
    return {
      status:         "PRESENT",
      lastAction:     "Check_In",
      lastActionTime: latest.createdAt,
      checkinTime:    latest.createdAt,
      checkoutTime:   null,
      gate:           latest.gate || null,
    };
  }

  return {
    status:         "CHECKED_OUT",
    lastAction:     "Check_Out",
    lastActionTime: latest.createdAt,
    checkinTime:    checkin?.createdAt || null,
    checkoutTime:   latest.createdAt,
    gate:           latest.gate || null,
  };
}

// ── Pickup Requests ────────────────────────────────────────────────

/**
 * A request answers "may this person take her TODAY". Once the school day it
 * was made on is over, an unanswered request and an unused approval are both
 * dead: otherwise a one-off "yes, the neighbour can collect her" stays a
 * standing permission forever.
 *
 * Derived on read rather than swept by a job, so nothing has to run on time
 * for it to hold, and requests made before this rule are covered too.
 */
function effectiveStatus(status, createdAt) {
  if (status !== "pending" && status !== "approved") return status;
  const made = createdAt ? new Date(createdAt) : null;
  if (!made || isNaN(made.getTime())) return "expired";
  return schoolToday(made) === today() ? status : "expired";
}

function docToRequest(snap) {
  const d = snap.data ? snap.data() : {};
  return {
    requestId:      snap.id || d.requestId || "",
    studentId:      d.studentId      || "",
    studentName:    d.studentName    || "",
    personName:     d.personName     || "Unknown Person",
    personPhoto:    d.personPhoto    || "",
    relation:       d.relation       || "Unknown",
    requestedBy:    d.requestedBy    || "",
    staffName:      d.staffName      || "",
    gate:           d.gate           || "",
    // pending | approved | rejected | completed (used) | expired
    status:         effectiveStatus(d.status || "pending", d.createdAt),
    approvedBy:     d.approvedBy     || "",
    approvedAt:     d.approvedAt     || "",
    authMethod:     d.authMethod     || "",
    deviceAuthenticated: d.deviceAuthenticated === true,
    usedAt:         d.usedAt         || "",
    rejectedReason: d.rejectedReason || "",
    schoolId:       d.schoolId       || SCHOOL_ID,
    centerId:       d.centerId       || "",
    createdAt:      d.createdAt      || "",
    updatedAt:      d.updatedAt      || "",
    resolvedAt:     d.resolvedAt     || "",
  };
}

async function createPickupRequest({
  studentId, studentName, personName, personPhoto,
  relation, staffName, gate,
  schoolId = SCHOOL_ID, centerId = "", requestedBy = "system",
}) {
  const requestId = `PKR-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = nowISO();
  const doc = {
    requestId,
    studentId:      studentId   || "",
    studentName:    studentName || "",
    personName:     personName  || "Unknown Person",
    personPhoto:    typeof personPhoto === "string" ? personPhoto : "",
    relation:       relation    || "Unknown",
    requestedBy,
    staffName:      staffName   || "",
    gate:           gate        || "",
    status:         "pending",
    approvedBy:     "",
    rejectedReason: "",
    schoolId,
    centerId,
    createdAt: now,
    updatedAt: now,
    resolvedAt: "",
  };
  await reqCol().doc(requestId).set(doc);
  return { ...doc, requestId };
}

async function getPickupRequests({ studentId, status, date, schoolId = SCHOOL_ID, centerId } = {}) {
  let q = reqCol().where("schoolId", "==", schoolId);
  if (studentId) q = q.where("studentId", "==", studentId);
  if (status)    q = q.where("status",    "==", status);

  let snap;
  try {
    snap = await q.orderBy("createdAt", "desc").get();
  } catch {
    // Firestore may need an index the first time — fallback to unordered
    snap = await q.get();
  }

  let requests = snap.docs.map(docToRequest);
  // Again after mapping: a stored "approved" from an earlier day reads "expired".
  if (status)   requests = requests.filter(r => r.status === status);
  if (date)     requests = requests.filter(r => r.createdAt && schoolToday(new Date(r.createdAt)) === date);
  if (centerId) requests = requests.filter(r => r.centerId === centerId);
  // Sort newest first in JS as fallback
  requests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return requests;
}

async function getPickupRequest(requestId) {
  const ref  = reqCol().doc(requestId);
  const snap = await ref.get();
  return snap.exists ? docToRequest(snap) : null;
}

async function updatePickupRequest(requestId, updates) {
  const ref  = reqCol().doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  await ref.update({ ...updates, updatedAt: nowISO() });
  const updated = await ref.get();
  return docToRequest(updated);
}

/**
 * Spend an approval: approved -> completed, once, for this child, today.
 * Transactional so two staff tapping Release together cannot both succeed.
 */
async function claimPickupRequest(requestId, { studentId, schoolId = SCHOOL_ID, actorUserId = "system" }) {
  const ref = reqCol().doc(String(requestId));
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const request = snap.exists ? docToRequest(snap) : null;
    if (!request || request.schoolId !== schoolId || request.studentId !== studentId) {
      return { ok: false, status: 404, error: "Pickup request not found for this child." };
    }
    if (request.status !== "approved") {
      const why = {
        pending:   "The parent has not approved this pickup yet.",
        rejected:  "The parent rejected this pickup. Do not release the child.",
        completed: "This approval has already been used.",
        expired:   "This approval was for an earlier day. Please ask the parent again.",
      }[request.status] || "This pickup is not approved.";
      return { ok: false, status: 409, error: why };
    }
    const now = nowISO();
    tx.update(ref, { status: "completed", usedAt: now, releasedBy: actorUserId, updatedAt: now });
    return { ok: true, request };
  });
}

/** Hand back an approval whose check-out could not be saved. */
async function releaseClaim(requestId) {
  await reqCol().doc(String(requestId)).update({
    status: "approved", usedAt: "", releasedBy: "", updatedAt: nowISO(),
  });
}

module.exports = {
  claimPickupRequest,
  releaseClaim,
  getChildStatus,
  createPickupRequest,
  getPickupRequests,
  getPickupRequest,
  updatePickupRequest,
};
