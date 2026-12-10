/**
 * employeeTimelineService.js — Per-staff activity log
 * ─────────────────────────────────────────────────────
 * Collection (top-level): employeeTimeline/{eventId}
 *
 * Each event references the parent staff doc via `staffId` so we can
 * paginate / filter without nested-collection queries.
 *
 * Event types (extensible):
 *   STAFF_CREATED, STAFF_UPDATED, STAFF_STATUS_CHANGED,
 *   DEPARTMENT_CHANGED, DESIGNATION_CHANGED,
 *   NOTE_ADDED, DOCUMENT_UPLOADED, STAFF_DELETED, STAFF_RESTORED,
 *   USER_INVITED, USER_ACCOUNT_LINKED, USER_UNLINKED, USER_DISABLED
 */

const { db } = require("../firebaseAdmin");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const col       = () => db.collection("employeeTimeline");
const nowISO    = () => new Date().toISOString();

async function log(staffId, { type, description, actorUserId = "system", metadata = {}, schoolId = SCHOOL_ID } = {}) {
  try {
    const ref = col().doc();
    await ref.set({
      eventId:     ref.id,
      staffId,
      schoolId,
      type,
      description,
      actorUserId,
      metadata,
      createdAt:   nowISO(),
    });
  } catch (err) {
    // Timeline failures must never break the primary operation.
    console.warn("[employeeTimelineService] log failed:", err.message);
  }
}

async function getForStaff(staffId, { limit = 50 } = {}) {
  try {
    const snap = await col()
      .where("staffId", "==", staffId)
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();
    return snap.docs.map(d => d.data());
  } catch (err) {
    // If composite index is missing, fall back to a non-ordered scan.
    if (err.code === 9 || /index/i.test(err.message)) {
      const snap = await col().where("staffId", "==", staffId).limit(limit).get();
      const rows = snap.docs.map(d => d.data());
      rows.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      return rows;
    }
    throw err;
  }
}

/**
 * Adds the employee's current name and photo to each event, so a feed can
 * say whose record changed. Only staff of the same school are read; an event
 * whose employee is gone keeps no name.
 */
async function _withStaff(rows, schoolId) {
  const ids = [...new Set(rows.map(r => r.staffId).filter(Boolean))];
  if (!ids.length) return rows;
  const byId = new Map();
  try {
    const snaps = await db.getAll(...ids.map(id => db.collection("staff").doc(id)));
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const d = snap.data();
      if (d.schoolId && d.schoolId !== schoolId) continue;
      const name = d.displayName || `${d.firstName || ""} ${d.lastName || ""}`.trim();
      byId.set(snap.id, { staffName: name, staffPhotoUrl: d.photoUrl || "" });
    }
  } catch (err) {
    console.warn("[employeeTimelineService] staff lookup failed:", err.message);
  }
  return rows.map(r => ({ ...r, staffName: "", staffPhotoUrl: "", ...(byId.get(r.staffId) || {}) }));
}

async function getRecent({ schoolId = SCHOOL_ID, limit = 20 } = {}) {
  return _withStaff(await _recent({ schoolId, limit }), schoolId);
}

async function _recent({ schoolId, limit }) {
  try {
    const snap = await col()
      .where("schoolId", "==", schoolId)
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();
    return snap.docs.map(d => d.data());
  } catch (err) {
    if (err.code === 9 || /index/i.test(err.message)) {
      const snap = await col().where("schoolId", "==", schoolId).limit(limit).get();
      const rows = snap.docs.map(d => d.data());
      rows.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      return rows.slice(0, limit);
    }
    throw err;
  }
}

module.exports = { log, getForStaff, getRecent };
