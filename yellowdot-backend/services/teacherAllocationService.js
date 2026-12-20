/**
 * teacherAllocationService.js — which staff member teaches which class
 * ─────────────────────────────────────────────────────────────────────
 * A class here is the class name students actually carry (students.class:
 * "Daycare", "Playgroup", "LKG"…). There is no classes or batches collection
 * in use, so an allocation links a login to that name, which is what lets
 * the rest of the app answer "who teaches this child?".
 *
 * Collection
 *   teacherAllocations/{id}
 *     schoolId, centerId, userId (the ORIGINAL login, never a Google mirror),
 *     teacherName, teacherRole,
 *     className    as entered, trimmed
 *     classKey     lower-cased className, for matching students.class
 *     startTime, endTime   optional "HH:mm"; both or neither
 *     effectiveDate        "YYYY-MM-DD", optional
 *     notes, status ("Active" | "Inactive"),
 *     createdAt, createdBy, updatedAt, updatedBy
 *
 * Rules
 *   - One allocation per teacher and class (any status): editing it is how
 *     it changes, so a teacher can never appear twice against one class.
 *   - A teacher's ACTIVE allocations with hours may not overlap each other.
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { AllocationError, text, classKey, cleanSchedule, clashWith } = require("./allocationRules");

const col = () => db.collection("teacherAllocations");
const nowISO = () => new Date().toISOString();

const NOT_STAFF = new Set(["parent", "unknown", "platform_admin"]);

function shape(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    id:            snap.id || d.id,
    centerId:      d.centerId || "",
    userId:        d.userId || "",
    teacherName:   d.teacherName || "",
    teacherRole:   d.teacherRole || "",
    className:     d.className || "",
    startTime:     d.startTime || "",
    endTime:       d.endTime || "",
    effectiveDate: d.effectiveDate || "",
    notes:         d.notes || "",
    status:        d.status || "Active",
    createdAt:     d.createdAt || "",
    updatedAt:     d.updatedAt || "",
  };
}

async function listForSchool(schoolId) {
  const snap = await col().where("schoolId", "==", schoolId).get();
  return snap.docs.map(shape)
    .sort((a, b) => a.className.localeCompare(b.className) || a.teacherName.localeCompare(b.teacherName));
}

/** Active staff logins of a school who can be allocated, teachers first. */
async function teacherOptions(schoolId) {
  const snap = await db.collection("users").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ ...d.data(), userId: d.id }))
    .filter(u => !u.aliasOf && u.role && !NOT_STAFF.has(u.role) && (u.status || "active") === "active" && u.name)
    .map(u => ({ userId: u.userId, name: u.name, role: u.role, centerId: u.centerId || u.center || "" }))
    .sort((a, b) => (a.role === "teacher" ? 0 : 1) - (b.role === "teacher" ? 0 : 1) || a.name.localeCompare(b.name));
}

/** Class names in use: those students carry, plus any already allocated. */
async function classOptions(schoolId, allocations = []) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  const byKey = new Map();
  const add = (name, n = 0) => {
    const key = classKey(name);
    if (!key) return;
    const cur = byKey.get(key) || { name: text(name, 60), students: 0 };
    cur.students += n;
    byKey.set(key, cur);
  };
  for (const d of snap.docs) {
    const s = d.data();
    if (String(s.status || "active").toLowerCase() !== "active") continue;
    add(s.class || s.student_class || "", 1);
  }
  for (const a of allocations) add(a.className);
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Validate and normalise what the page sends. `teacher` is the resolved login. */
function clean(input, teacher) {
  const className = text(input.className, 60);
  if (!teacher) throw new AllocationError("Choose a staff member from this school.", 400, "BAD_TEACHER");
  if (!className) throw new AllocationError("Choose or type a class.", 400, "NO_CLASS");
  return {
    userId: teacher.userId, teacherName: teacher.name, teacherRole: teacher.role,
    centerId: teacher.centerId || "",
    className, classKey: classKey(className), ...cleanSchedule(input),
  };
}

/** Refuse a duplicate teacher+class, or overlapping hours for one teacher. */
async function checkConflicts(schoolId, doc, selfId) {
  const snap = await col().where("schoolId", "==", schoolId).where("userId", "==", doc.userId).get();
  const others = snap.docs.filter(d => d.id !== selfId).map(d => ({ id: d.id, ...d.data() }));
  if (others.some(o => o.classKey === doc.classKey)) {
    throw new AllocationError(`${doc.teacherName} is already allocated to ${doc.className}. Edit that allocation instead.`, 409, "DUPLICATE");
  }
  const clash = clashWith(doc, others);
  if (clash) {
    throw new AllocationError(
      `${doc.teacherName} already teaches ${clash.className} from ${clash.startTime} to ${clash.endTime}.`, 409, "TIME_CLASH");
  }
}

async function create(input, { schoolId, actorId, teacher }) {
  const doc = clean(input, teacher);
  await checkConflicts(schoolId, doc);
  const now = nowISO();
  const ref = col().doc();
  const full = { ...doc, id: ref.id, schoolId, createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId };
  await ref.set(full);
  return shape(full);
}

async function getOne(id, schoolId) {
  if (!id) return null;
  const snap = await col().doc(id).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) return null;
  return snap;
}

async function update(id, input, { schoolId, actorId, teacher }) {
  const snap = await getOne(id, schoolId);
  if (!snap) throw new AllocationError("Allocation not found.", 404, "NOT_FOUND");
  const doc = clean({ ...shape(snap), ...input }, teacher);
  await checkConflicts(schoolId, doc, id);
  const patch = { ...doc, updatedAt: nowISO(), updatedBy: actorId };
  await col().doc(id).update(patch);
  return shape({ ...snap.data(), ...patch, id });
}

async function remove(id, { schoolId }) {
  const snap = await getOne(id, schoolId);
  if (!snap) throw new AllocationError("Allocation not found.", 404, "NOT_FOUND");
  await col().doc(id).delete();
  return true;
}

/**
 * Logins actively allocated to a class name (students.class), for routing
 * alerts about a child to that child's teachers.
 */
async function teachersOfClass(schoolId, className) {
  const key = classKey(className);
  if (!schoolId || !key) return [];
  const snap = await col().where("schoolId", "==", schoolId).where("classKey", "==", key).get();
  return [...new Set(snap.docs.map(d => d.data()).filter(a => (a.status || "Active") === "Active" && a.userId).map(a => a.userId))];
}

module.exports = {
  AllocationError, classKey,
  listForSchool, teacherOptions, classOptions, create, update, remove, teachersOfClass,
};
