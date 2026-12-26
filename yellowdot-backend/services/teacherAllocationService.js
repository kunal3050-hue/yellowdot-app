/**
 * teacherAllocationService.js — which staff member teaches which class
 * ─────────────────────────────────────────────────────────────────────
 * A class is one set up on Classes (classes/{id}). The allocation keeps its
 * name and name key too, because children carry their class as a name
 * (students.class) and Parent Chat and Timetable find a child's teachers by
 * that key; a Classes rename keeps all three in step. A teacher may take the
 * whole class or one of its batches, as its Lead or an Assistant.
 *
 * Collection
 *   teacherAllocations/{id}
 *     schoolId, centerId, userId (the ORIGINAL login, never a Google mirror),
 *     teacherName, teacherRole,
 *     classId      the class on Classes
 *     className    its name, classKey its lower-cased name (matches students.class)
 *     batchId      "" for the whole class, else one Active batch of that class
 *     classRole    "lead" | "assistant"
 *     startTime, endTime   optional "HH:mm"; both or neither
 *     effectiveDate        "YYYY-MM-DD", optional
 *     notes, status ("Active" | "Inactive"),
 *     createdAt, createdBy, updatedAt, updatedBy
 *
 * Rules
 *   - One allocation per teacher, class and batch (any status): editing it is
 *     how it changes. The whole class and each batch count separately.
 *   - Hours left blank on a batch allocation take the batch's hours.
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
    classId:       d.classId || "",
    className:     d.className || "",
    batchId:       d.batchId || "",
    batchName:     d.batchName || "",
    classRole:     d.classRole || "lead",
    startTime:     d.startTime || "",
    endTime:       d.endTime || "",
    effectiveDate: d.effectiveDate || "",
    notes:         d.notes || "",
    status:        d.status || "Active",
    createdAt:     d.createdAt || "",
    updatedAt:     d.updatedAt || "",
  };
}

/** Allocations, with batch names read fresh (a batch rename shows at once). */
async function listForSchool(schoolId) {
  const [snap, batchSnap] = await Promise.all([
    col().where("schoolId", "==", schoolId).get(),
    db.collection("batches").where("schoolId", "==", schoolId).get(),
  ]);
  const batchNames = new Map(batchSnap.docs.map(d => [d.id, d.data().name || ""]));
  return snap.docs.map(shape)
    .map(a => (a.batchId ? { ...a, batchName: batchNames.get(a.batchId) ?? a.batchName } : a))
    .sort((a, b) => a.className.localeCompare(b.className) || a.batchName.localeCompare(b.batchName)
      || (a.classRole === b.classRole ? 0 : a.classRole === "lead" ? -1 : 1) || a.teacherName.localeCompare(b.teacherName));
}

/**
 * The pickers: classes set up on Classes (children counted), and their
 * batches with hours.
 */
async function classAndBatchOptions(schoolId) {
  const [classSnap, batchSnap, studentSnap] = await Promise.all(
    ["classes", "batches", "students"].map(c => db.collection(c).where("schoolId", "==", schoolId).get()));
  const children = studentSnap.docs.map(d => d.data()).filter(s => String(s.status || "active").toLowerCase() === "active");
  const classes = classSnap.docs.map(d => {
    const x = d.data();
    const key = x.nameKey || classKey(x.name || d.id);
    return {
      id: d.id, name: x.name || d.id, key, status: x.status || "Active",
      students: children.filter(s => (s.classId ? s.classId === d.id : classKey(s.class || s.student_class || "") === key)).length,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const batches = batchSnap.docs.map(d => {
    const x = d.data();
    const key = x.classKey || classKey(x.className);
    return {
      id: d.id, name: x.name || "", classId: classes.find(c => c.key === key)?.id || "",
      startTime: x.startTime || "", endTime: x.endTime || "", status: x.status || "Active",
    };
  }).sort((a, b) => a.startTime.localeCompare(b.startTime));
  return { classes: classes.map(({ key, ...c }) => c), batches };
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

const ROLES = ["lead", "assistant"];

/**
 * Validate and normalise what the page sends. `teacher` is the resolved login.
 * The class is given by id, or (older callers) by name; either way it must be
 * set up on Classes. `before` is the stored allocation when editing: it may
 * keep a class or batch that has since gone inactive.
 */
async function clean(input, teacher, schoolId, before = null) {
  if (!teacher) throw new AllocationError("Choose a staff member from this school.", 400, "BAD_TEACHER");
  const classes = (await db.collection("classes").where("schoolId", "==", schoolId).get()).docs
    .map(d => ({ id: d.id, ...d.data(), key: d.data().nameKey || classKey(d.data().name || d.id) }));
  const wantedId = typeof input.classId === "string" ? input.classId : "";
  const wantedKey = classKey(input.className);
  if (!wantedId && !wantedKey) throw new AllocationError("Choose a class.", 400, "NO_CLASS");
  const cls = wantedId ? classes.find(c => c.id === wantedId) : classes.find(c => c.key === wantedKey);
  if (!cls) throw new AllocationError("Choose a class set up on Classes.", 400, "BAD_CLASS");
  if ((cls.status || "Active") !== "Active" && cls.id !== before?.classId) {
    throw new AllocationError(`${cls.name} is inactive.`, 400, "CLASS_INACTIVE");
  }

  const batchId = typeof input.batchId === "string" ? input.batchId : "";
  let batch = null;
  if (batchId) {
    const snap = await db.collection("batches").doc(batchId).get();
    const b = snap.exists ? snap.data() : null;
    if (!b || b.schoolId !== schoolId || (b.classKey || classKey(b.className)) !== cls.key) {
      throw new AllocationError(`Choose a batch of ${cls.name}.`, 400, "BAD_BATCH");
    }
    if ((b.status || "Active") !== "Active" && batchId !== before?.batchId) {
      throw new AllocationError(`${b.name} is inactive.`, 400, "BATCH_INACTIVE");
    }
    batch = { id: batchId, ...b };
  }

  const hoursGiven = text(input.startTime, 5) || text(input.endTime, 5);
  const schedule = cleanSchedule(batch && !hoursGiven ? { ...input, startTime: batch.startTime, endTime: batch.endTime } : input);
  return {
    userId: teacher.userId, teacherName: teacher.name, teacherRole: teacher.role,
    centerId: teacher.centerId || "",
    classId: cls.id, className: cls.name, classKey: cls.key,
    batchId: batch ? batch.id : "", batchName: batch ? batch.name || "" : "",
    classRole: ROLES.includes(input.classRole) ? input.classRole : "lead",
    ...schedule,
  };
}

/** Refuse a duplicate teacher+class+batch, or overlapping hours for one teacher. */
async function checkConflicts(schoolId, doc, selfId) {
  const snap = await col().where("schoolId", "==", schoolId).where("userId", "==", doc.userId).get();
  const others = snap.docs.filter(d => d.id !== selfId).map(d => ({ id: d.id, ...d.data() }));
  if (others.some(o => o.classKey === doc.classKey && (o.batchId || "") === doc.batchId)) {
    const what = doc.batchId ? `${doc.className} (${doc.batchName})` : doc.className;
    throw new AllocationError(`${doc.teacherName} is already allocated to ${what}. Edit that allocation instead.`, 409, "DUPLICATE");
  }
  const clash = clashWith(doc, others);
  if (clash) {
    throw new AllocationError(
      `${doc.teacherName} already teaches ${clash.className} from ${clash.startTime} to ${clash.endTime}.`, 409, "TIME_CLASH");
  }
}

async function create(input, { schoolId, actorId, teacher }) {
  const doc = await clean(input, teacher, schoolId);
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
  const before = shape(snap);
  const doc = await clean({ ...before, ...input }, teacher, schoolId, before);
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

/** Allocations naming a batch (Batches refuses to delete or re-class it then). */
async function countInBatch(schoolId, batchId) {
  const snap = await col().where("schoolId", "==", schoolId).where("batchId", "==", batchId).get();
  return snap.docs.length;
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
  listForSchool, teacherOptions, classOptions, classAndBatchOptions, create, update, remove, teachersOfClass, countInBatch,
};
