/**
 * classroomAllocationService.js — the school's rooms, and which class uses each
 * ─────────────────────────────────────────────────────────────────────
 * Rooms are managed on the Classroom Allocation page; there was no room list
 * anywhere before it. A class is the class name students carry
 * (students.class), as in Teacher Allocation. Saved and shown only: nothing
 * else in the app reads these yet (CCTV keeps its own camera schedules).
 *
 * Collections
 *   classrooms/{id}
 *     schoolId, name, nameKey (lower-cased, unique per school),
 *     capacity (1–500), status ("Active" | "Retired"),
 *     createdAt, createdBy, updatedAt, updatedBy
 *   classroomAllocations/{id}
 *     schoolId, classroomId, roomName (copied, kept in step on rename),
 *     className, classKey, startTime, endTime ("HH:mm", both or neither),
 *     effectiveDate, notes, status ("Active" | "Inactive"),
 *     createdAt, createdBy, updatedAt, updatedBy
 *
 * Rules
 *   - Room names are unique per school, whatever the case.
 *   - One allocation per room and class; a room's active, timed
 *     allocations may not overlap (a room is double-booked otherwise).
 *   - Only an Active room can be allocated. A room with active allocations
 *     cannot be retired, and a room with any allocation, or named by any
 *     batch, cannot be deleted (retire it instead), so nothing points at nothing.
 *   - Capacity is advisory: the page warns when a class has more children
 *     than its room holds; the server does not refuse it.
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { AllocationError, text, classKey, cleanSchedule, clashWith } = require("./allocationRules");

const rooms  = () => db.collection("classrooms");
const allocs = () => db.collection("classroomAllocations");
const nowISO = () => new Date().toISOString();
const ROOM_STATUSES = ["Active", "Retired"];
const MAX_CAPACITY = 500;

const shapeRoom = (id, d) => ({
  id, name: d.name || "", capacity: d.capacity || 0, status: d.status || "Active",
  createdAt: d.createdAt || "", updatedAt: d.updatedAt || "",
});
const shapeAlloc = (id, d) => ({
  id, classroomId: d.classroomId || "", roomName: d.roomName || "",
  className: d.className || "", startTime: d.startTime || "", endTime: d.endTime || "",
  effectiveDate: d.effectiveDate || "", notes: d.notes || "", status: d.status || "Active",
  createdAt: d.createdAt || "", updatedAt: d.updatedAt || "",
});

async function owned(colFn, id, schoolId) {
  if (!id || typeof id !== "string") return null;
  const snap = await colFn().doc(id).get();
  return snap.exists && snap.data().schoolId === schoolId ? snap : null;
}

// ── Rooms ───────────────────────────────────────────────────────────

async function listRooms(schoolId) {
  const snap = await rooms().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeRoom(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
}

function cleanRoom(input) {
  const name = text(input.name, 40);
  const capacity = Number(input.capacity);
  if (!name) throw new AllocationError("Give the room a name.", 400, "NO_NAME");
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY) {
    throw new AllocationError(`Capacity must be a whole number from 1 to ${MAX_CAPACITY}.`, 400, "BAD_CAPACITY");
  }
  return { name, nameKey: name.toLowerCase(), capacity, status: ROOM_STATUSES.includes(input.status) ? input.status : "Active" };
}

async function checkRoomName(schoolId, nameKey, selfId) {
  const snap = await rooms().where("schoolId", "==", schoolId).where("nameKey", "==", nameKey).get();
  if (snap.docs.some(d => d.id !== selfId)) throw new AllocationError("There is already a room with that name.", 409, "DUPLICATE_ROOM");
}

async function allocationsOfRoom(schoolId, classroomId) {
  const snap = await allocs().where("schoolId", "==", schoolId).where("classroomId", "==", classroomId).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function createRoom(input, { schoolId, actorId }) {
  const room = cleanRoom(input);
  await checkRoomName(schoolId, room.nameKey);
  const now = nowISO();
  const ref = rooms().doc();
  const full = { ...room, schoolId, createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId };
  await ref.set(full);
  return shapeRoom(ref.id, full);
}

async function updateRoom(id, input, { schoolId, actorId }) {
  const snap = await owned(rooms, id, schoolId);
  if (!snap) throw new AllocationError("Room not found.", 404, "NOT_FOUND");
  const before = { ...snap.data() };          // copied: compared after the write below
  const room = cleanRoom({ ...before, ...input });
  await checkRoomName(schoolId, room.nameKey, id);
  const linked = await allocationsOfRoom(schoolId, id);
  if (room.status === "Retired" && linked.some(a => (a.status || "Active") === "Active")) {
    throw new AllocationError("This room still has active allocations. Remove them or mark them inactive first.", 409, "ROOM_IN_USE");
  }
  const now = nowISO();
  const patch = { ...room, updatedAt: now, updatedBy: actorId };
  await rooms().doc(id).update(patch);
  // Keep the copied name in step, so the allocation list never shows an old name.
  if (room.name !== before.name) {
    await Promise.all(linked.map(a => allocs().doc(a.id).update({ roomName: room.name, updatedAt: now, updatedBy: actorId })));
  }
  return shapeRoom(id, { ...before, ...patch });
}

async function deleteRoom(id, { schoolId }) {
  const snap = await owned(rooms, id, schoolId);
  if (!snap) throw new AllocationError("Room not found.", 404, "NOT_FOUND");
  if ((await allocationsOfRoom(schoolId, id)).length) {
    throw new AllocationError("This room has allocations. Remove them first, or retire the room instead.", 409, "ROOM_IN_USE");
  }
  const batches = await require("./batchService").countUsingRoom(schoolId, id);
  if (batches) {
    throw new AllocationError(`${batches} batch${batches === 1 ? " names" : "es name"} this room. Change ${batches === 1 ? "its" : "their"} room first, or retire the room instead.`, 409, "ROOM_IN_USE");
  }
  await rooms().doc(id).delete();
  return true;
}

// ── Allocations ─────────────────────────────────────────────────────

async function listAllocations(schoolId) {
  const snap = await allocs().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeAlloc(d.id, d.data()))
    .sort((a, b) => a.roomName.localeCompare(b.roomName) || a.startTime.localeCompare(b.startTime));
}

async function cleanAllocation(input, schoolId) {
  const roomSnap = await owned(rooms, input.classroomId, schoolId);
  if (!roomSnap) throw new AllocationError("Choose a room from this school.", 400, "BAD_ROOM");
  const room = roomSnap.data();
  if ((room.status || "Active") !== "Active") throw new AllocationError(`${room.name} is retired.`, 400, "ROOM_RETIRED");
  const className = text(input.className, 60);
  if (!className) throw new AllocationError("Choose or type a class.", 400, "NO_CLASS");
  return {
    classroomId: roomSnap.id, roomName: room.name,
    className, classKey: classKey(className), ...cleanSchedule(input),
  };
}

async function checkBooking(schoolId, doc, selfId) {
  const others = (await allocationsOfRoom(schoolId, doc.classroomId)).filter(o => o.id !== selfId);
  if (others.some(o => o.classKey === doc.classKey)) {
    throw new AllocationError(`${doc.roomName} is already allocated to ${doc.className}. Edit that allocation instead.`, 409, "DUPLICATE");
  }
  const clash = clashWith(doc, others);
  if (clash) {
    throw new AllocationError(`${doc.roomName} is booked for ${clash.className} from ${clash.startTime} to ${clash.endTime}.`, 409, "TIME_CLASH");
  }
}

async function createAllocation(input, { schoolId, actorId }) {
  const doc = await cleanAllocation(input, schoolId);
  await checkBooking(schoolId, doc);
  const now = nowISO();
  const ref = allocs().doc();
  const full = { ...doc, schoolId, createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId };
  await ref.set(full);
  return shapeAlloc(ref.id, full);
}

async function updateAllocation(id, input, { schoolId, actorId }) {
  const snap = await owned(allocs, id, schoolId);
  if (!snap) throw new AllocationError("Allocation not found.", 404, "NOT_FOUND");
  const doc = await cleanAllocation({ ...snap.data(), ...input }, schoolId);
  await checkBooking(schoolId, doc, id);
  const patch = { ...doc, updatedAt: nowISO(), updatedBy: actorId };
  await allocs().doc(id).update(patch);
  return shapeAlloc(id, { ...snap.data(), ...patch });
}

async function deleteAllocation(id, { schoolId }) {
  if (!(await owned(allocs, id, schoolId))) throw new AllocationError("Allocation not found.", 404, "NOT_FOUND");
  await allocs().doc(id).delete();
  return true;
}

module.exports = {
  MAX_CAPACITY,
  listRooms, createRoom, updateRoom, deleteRoom,
  listAllocations, createAllocation, updateAllocation, deleteAllocation,
};
