/**
 * batchService.js — named sessions of a class (e.g. Playgroup morning batch)
 * ─────────────────────────────────────────────────────────────────────
 * A batch belongs to a class name the students carry (students.class), as
 * on Teacher and Classroom Allocation. Children are not linked to batches
 * yet (Student Enrollment is still sample data), so the page compares a
 * batch's capacity with the size of its whole class, labelled as such.
 *
 * Its room is informational: chosen from the rooms on Classroom Allocation,
 * stored by id (so a rename shows everywhere), never a booking. Classroom
 * Allocation still owns room bookings and double-booking checks.
 *
 * Collection
 *   batches/{id}
 *     schoolId, code (upper-cased), codeKey (unique per school), name,
 *     className, classKey, startTime, endTime ("HH:mm", required),
 *     capacity (1–500), classroomId ("" for none), description,
 *     status ("Active" | "Inactive"),
 *     createdAt, createdBy, updatedAt, updatedBy
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { AllocationError, text, classKey, mins } = require("./allocationRules");

const col = () => db.collection("batches");
const nowISO = () => new Date().toISOString();
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{0,11}$/;
const STATUSES = ["Active", "Inactive"];
const MAX_CAPACITY = 500;

const shape = (id, d) => ({
  id, code: d.code || "", name: d.name || "", className: d.className || "",
  startTime: d.startTime || "", endTime: d.endTime || "", capacity: d.capacity || 0,
  classroomId: d.classroomId || "", description: d.description || "", status: d.status || "Active",
  createdAt: d.createdAt || "", updatedAt: d.updatedAt || "",
});

async function list(schoolId) {
  const snap = await col().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shape(d.id, d.data()))
    .sort((a, b) => a.className.localeCompare(b.className) || a.startTime.localeCompare(b.startTime));
}

async function owned(id, schoolId) {
  if (!id || typeof id !== "string") return null;
  const snap = await col().doc(id).get();
  return snap.exists && snap.data().schoolId === schoolId ? snap : null;
}

/**
 * Validate what the page sends. A room must be one of this school's; a newly
 * chosen room must be active, while a batch may keep a room retired since.
 */
async function clean(input, schoolId, previousRoomId = "") {
  const code = text(input.code, 12).toUpperCase().replace(/\s+/g, "-");
  const name = text(input.name, 40);
  const className = text(input.className, 60);
  const startTime = text(input.startTime, 5);
  const endTime = text(input.endTime, 5);
  const capacity = Number(input.capacity);
  const classroomId = typeof input.classroomId === "string" ? input.classroomId.trim() : "";

  if (!CODE_RE.test(code)) throw new AllocationError("The code may use letters, numbers and dashes, up to 12.", 400, "BAD_CODE");
  if (!name) throw new AllocationError("Give the batch a name.", 400, "NO_NAME");
  if (!className) throw new AllocationError("Choose or type a class.", 400, "NO_CLASS");
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) throw new AllocationError("Give a start and an end time.", 400, "BAD_TIME");
  if (mins(endTime) <= mins(startTime)) throw new AllocationError("The end time must be after the start time.", 400, "BAD_TIME");
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY) {
    throw new AllocationError(`Capacity must be a whole number from 1 to ${MAX_CAPACITY}.`, 400, "BAD_CAPACITY");
  }
  if (classroomId) {
    const room = await db.collection("classrooms").doc(classroomId).get();
    if (!room.exists || room.data().schoolId !== schoolId) throw new AllocationError("Choose a room from this school.", 400, "BAD_ROOM");
    if (classroomId !== previousRoomId && (room.data().status || "Active") !== "Active") {
      throw new AllocationError(`${room.data().name} is retired.`, 400, "ROOM_RETIRED");
    }
  }
  return {
    code, codeKey: code, name, className, classKey: classKey(className),
    startTime, endTime, capacity, classroomId,
    description: text(input.description, 300),
    status: STATUSES.includes(input.status) ? input.status : "Active",
  };
}

async function checkCode(schoolId, codeKey, selfId) {
  const snap = await col().where("schoolId", "==", schoolId).where("codeKey", "==", codeKey).get();
  if (snap.docs.some(d => d.id !== selfId)) throw new AllocationError(`Another batch already uses the code ${codeKey}.`, 409, "DUPLICATE_CODE");
}

async function create(input, { schoolId, actorId }) {
  const doc = await clean(input, schoolId);
  await checkCode(schoolId, doc.codeKey);
  const now = nowISO();
  const ref = col().doc();
  const full = { ...doc, schoolId, createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId };
  await ref.set(full);
  return shape(ref.id, full);
}

async function update(id, input, { schoolId, actorId }) {
  const snap = await owned(id, schoolId);
  if (!snap) throw new AllocationError("Batch not found.", 404, "NOT_FOUND");
  const before = { ...snap.data() };
  const doc = await clean({ ...before, ...input }, schoolId, before.classroomId || "");
  await checkCode(schoolId, doc.codeKey, id);
  await checkChildren(id, schoolId, before, doc);
  const patch = { ...doc, updatedAt: nowISO(), updatedBy: actorId };
  await col().doc(id).update(patch);
  return shape(id, { ...before, ...patch });
}

/**
 * Children in a batch (Student Enrollment) pin it: it cannot move to another
 * class or hold fewer than it has. Required lazily: studentAllocationService
 * reads batches too.
 */
async function checkChildren(id, schoolId, before, doc) {
  const classChanged = doc.classKey !== (before.classKey || classKey(before.className || ""));
  if (!classChanged && doc.capacity >= (before.capacity || 0)) return;
  // Children pin capacity and class; teacher allocations pin class only.
  const n = await require("./studentAllocationService").countInBatch(schoolId, id);
  if (classChanged) {
    const t = await require("./teacherAllocationService").countInBatch(schoolId, id);
    if (t) throw new AllocationError(`${t} teacher ${t === 1 ? "allocation names" : "allocations name"} this batch. Change ${t === 1 ? "it" : "them"} first to change its class.`, 409, "HAS_TEACHERS");
  }
  if (!n) return;
  if (classChanged) throw new AllocationError(`${n} ${n === 1 ? "child is" : "children are"} in this batch. Move them first to change its class.`, 409, "HAS_CHILDREN");
  if (doc.capacity < n) throw new AllocationError(`${n} children are in this batch, so its capacity cannot go below ${n}.`, 409, "BELOW_ENROLLED");
}

async function remove(id, { schoolId }) {
  if (!(await owned(id, schoolId))) throw new AllocationError("Batch not found.", 404, "NOT_FOUND");
  const n = await require("./studentAllocationService").countInBatch(schoolId, id);
  if (n) throw new AllocationError(`${n} ${n === 1 ? "child is" : "children are"} in this batch. Move them first, or make it Inactive.`, 409, "HAS_CHILDREN");
  const t = await require("./teacherAllocationService").countInBatch(schoolId, id);
  if (t) throw new AllocationError(`${t} teacher ${t === 1 ? "allocation names" : "allocations name"} this batch. Remove ${t === 1 ? "it" : "them"} first, or make the batch Inactive.`, 409, "HAS_TEACHERS");
  await col().doc(id).delete();
  return true;
}

/** How many of a school's batches name this room (Classroom Allocation refuses to delete it then). */
async function countUsingRoom(schoolId, classroomId) {
  const snap = await col().where("schoolId", "==", schoolId).where("classroomId", "==", classroomId).get();
  return snap.docs.length;
}

module.exports = { MAX_CAPACITY, list, create, update, remove, countUsingRoom };
