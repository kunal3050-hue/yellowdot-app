/**
 * studentAllocationService.js — which class and batch each child is in
 * ─────────────────────────────────────────────────────────────────────
 * A child's class lives on the student record as before: `class` (the name
 * every module reads) and `classId` (set by Classes, matched by parent-side
 * notices and events). This adds `batchId`: one batch of that class, or ""
 * for none. A batch belongs to a class by name key (batches.classKey), which
 * the Classes rename keeps in step.
 *
 * Every move is recorded:
 *   classMoves/{id}
 *     schoolId, studentId, studentName,
 *     from: { classId, className, batchId, batchName },
 *     to:   { classId, className, batchId, batchName },
 *     reason, movedBy (login id), movedByName, movedAt
 *
 * Rules
 *   - The class must be one of this school's, Active; the batch (optional)
 *     must be an Active batch of that class.
 *   - A batch never takes more active children than its capacity: a move
 *     that would overfill it is refused whole, naming the batch.
 *   - Only this school's active children can be moved.
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { AllocationError, text, classKey } = require("./allocationRules");

const nowISO = () => new Date().toISOString();
const MAX_MOVE = 300;

const isActiveChild = s => String(s.status || "active").toLowerCase() === "active";
const childClassName = s => s.class || s.student_class || "";

async function docsOf(collection, schoolId) {
  return (await db.collection(collection).where("schoolId", "==", schoolId).get()).docs;
}

function classesOf(docs) {
  return docs.map(d => {
    const x = d.data();
    return { id: d.id, name: x.name || d.id, key: x.nameKey || classKey(x.name || d.id), status: x.status || "Active" };
  });
}

function batchesOf(docs) {
  return docs.map(d => {
    const x = d.data();
    return {
      id: d.id, code: x.code || "", name: x.name || "", className: x.className || "",
      classKey: x.classKey || classKey(x.className), startTime: x.startTime || "", endTime: x.endTime || "",
      capacity: x.capacity || 0, status: x.status || "Active",
    };
  });
}

/** The class a child is in: by id, else (older children) by name. */
function classOfChild(s, classes) {
  if (s.classId) { const c = classes.find(x => x.id === s.classId); if (c) return c; }
  const key = classKey(childClassName(s));
  return classes.find(c => c.key === key) || null;
}

function childRow(d, classes, batches) {
  const s = d.data();
  const cls = classOfChild(s, classes);
  const batch = s.batchId ? batches.find(b => b.id === s.batchId) : null;
  return {
    id: d.id,
    name: s.studentName || s.name || "",
    photo: s.profileImage || "",
    className: cls ? cls.name : text(childClassName(s), 60),
    classId: cls ? cls.id : "",
    batchId: batch ? batch.id : "",
    batchName: batch ? batch.name : "",
  };
}

/** The page: active children with class and batch, the classes, and each batch's fill. */
async function load(schoolId) {
  const [classDocs, batchDocs, studentDocs] = await Promise.all(
    ["classes", "batches", "students"].map(c => docsOf(c, schoolId)));
  const classes = classesOf(classDocs);
  const batches = batchesOf(batchDocs);
  const children = studentDocs.filter(d => isActiveChild(d.data())).map(d => childRow(d, classes, batches))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    children,
    classes: classes.filter(c => c.status === "Active")
      .map(c => ({ id: c.id, name: c.name, students: children.filter(ch => ch.classId === c.id).length }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    batches: batches.map(b => ({
      ...b, classId: classes.find(c => c.key === b.classKey)?.id || "",
      children: children.filter(ch => ch.batchId === b.id).length,
    })).sort((a, b) => a.className.localeCompare(b.className) || a.startTime.localeCompare(b.startTime)),
  };
}

const placeOf = (row) => ({ classId: row.classId, className: row.className, batchId: row.batchId, batchName: row.batchName });

/**
 * Move children into a class and, optionally, one of its batches.
 * Returns how many children changed (those already there are skipped).
 */
async function move(input, { schoolId, actorId, actorName = "" }) {
  const ids = [...new Set((Array.isArray(input.studentIds) ? input.studentIds : []).filter(x => typeof x === "string" && x))];
  if (!ids.length) throw new AllocationError("Choose at least one child.", 400, "NO_CHILDREN");
  if (ids.length > MAX_MOVE) throw new AllocationError(`Move at most ${MAX_MOVE} children at a time.`, 400, "TOO_MANY");
  const classId = typeof input.classId === "string" ? input.classId : "";
  const batchId = typeof input.batchId === "string" ? input.batchId : "";
  const reason = text(input.reason, 200);

  const [classDocs, batchDocs, studentDocs] = await Promise.all(
    ["classes", "batches", "students"].map(c => docsOf(c, schoolId)));
  const classes = classesOf(classDocs);
  const batches = batchesOf(batchDocs);

  const cls = classes.find(c => c.id === classId);
  if (!cls) throw new AllocationError("Choose a class from this school.", 400, "BAD_CLASS");
  if (cls.status !== "Active") throw new AllocationError(`${cls.name} is inactive.`, 400, "CLASS_INACTIVE");
  let batch = null;
  if (batchId) {
    batch = batches.find(b => b.id === batchId);
    if (!batch || batch.classKey !== cls.key) throw new AllocationError(`Choose a batch of ${cls.name}.`, 400, "BAD_BATCH");
    if (batch.status !== "Active") throw new AllocationError(`${batch.name} is inactive.`, 400, "BATCH_INACTIVE");
  }

  const byId = new Map(studentDocs.map(d => [d.id, d]));
  const chosen = ids.map(id => byId.get(id));
  if (chosen.some(d => !d || !isActiveChild(d.data()))) {
    throw new AllocationError("One of the chosen children is not an active child of this school.", 400, "BAD_CHILD");
  }

  const rows = chosen.map(d => ({ d, row: childRow(d, classes, batches) }));
  const changing = rows.filter(({ d, row }) => {
    const s = d.data();
    return row.classId !== cls.id || (s.batchId || "") !== batchId || s.class !== cls.name || s.classId !== cls.id;
  });
  if (!changing.length) return { moved: 0 };

  if (batch) {
    const already = studentDocs.filter(d => isActiveChild(d.data()) && d.data().batchId === batch.id).length;
    const joining = changing.filter(({ d }) => d.data().batchId !== batch.id).length;
    if (already + joining > batch.capacity) {
      const room = Math.max(0, batch.capacity - already);
      throw new AllocationError(
        `${batch.name} holds ${batch.capacity} and has ${already}: room for ${room} more, not ${joining}.`, 409, "OVER_CAPACITY");
    }
  }

  const to = { classId: cls.id, className: cls.name, batchId: batch ? batch.id : "", batchName: batch ? batch.name : "" };
  const now = nowISO();
  for (let i = 0; i < changing.length; i += 200) {
    const wb = db.batch();
    for (const { d, row } of changing.slice(i, i + 200)) {
      wb.update(d.ref, { class: cls.name, classId: cls.id, batchId: to.batchId, updatedAt: now });
      wb.set(db.collection("classMoves").doc(), {
        schoolId, studentId: d.id, studentName: row.name,
        from: placeOf(row), to, reason, movedBy: actorId, movedByName: text(actorName, 80), movedAt: now,
      });
    }
    await wb.commit();
  }
  return { moved: changing.length };
}

/** A child's moves, newest first. */
async function history(studentId, schoolId) {
  const snap = await db.collection("classMoves").where("schoolId", "==", schoolId).where("studentId", "==", studentId).get();
  return snap.docs.map(d => {
    const x = d.data();
    return { id: d.id, from: x.from || {}, to: x.to || {}, reason: x.reason || "", movedByName: x.movedByName || "", movedAt: x.movedAt || "" };
  }).sort((a, b) => b.movedAt.localeCompare(a.movedAt));
}

/**
 * My classes (staff mobile): the login's active teacher allocations, each with
 * its hours, room and children (the batch's when it names one, else the
 * whole class's). Rooms come from the batch, else the class's room booking.
 */
async function myClasses(schoolId, userId) {
  if (!userId) return [];
  const [allocSnap, classDocs, batchDocs, studentDocs, roomDocs, roomAllocDocs] = await Promise.all([
    db.collection("teacherAllocations").where("schoolId", "==", schoolId).where("userId", "==", userId).get(),
    ...["classes", "batches", "students", "classrooms", "classroomAllocations"].map(c => docsOf(c, schoolId)),
  ]);
  const classes = classesOf(classDocs);
  const batches = batchesOf(batchDocs);
  const batchRoom = new Map(batchDocs.map(d => [d.id, d.data().classroomId || ""]));
  const roomName = new Map(roomDocs.map(d => [d.id, d.data().name || ""]));
  const children = studentDocs.filter(d => isActiveChild(d.data())).map(d => childRow(d, classes, batches));

  return allocSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(a => (a.status || "Active") === "Active")
    .map(a => {
      const key = a.classKey || classKey(a.className);
      const cls = (a.classId && classes.find(c => c.id === a.classId)) || classes.find(c => c.key === key) || null;
      const batch = a.batchId ? batches.find(b => b.id === a.batchId) || null : null;
      const roomByBooking = roomAllocDocs.map(r => r.data())
        .find(r => (r.status || "Active") === "Active" && (r.classKey || classKey(r.className)) === key);
      const roomId = (batch && batchRoom.get(batch.id)) || roomByBooking?.classroomId || "";
      const kids = children
        .filter(c => (cls ? c.classId === cls.id : classKey(c.className) === key) && (!batch || c.batchId === batch.id))
        .map(c => ({ id: c.id, name: c.name, photo: c.photo, batchName: c.batchName }));
      return {
        id: a.id,
        classId: cls ? cls.id : "", className: cls ? cls.name : a.className || "",
        batchId: batch ? batch.id : "", batchName: batch ? batch.name : "",
        classRole: a.classRole || "lead",
        startTime: a.startTime || (batch ? batch.startTime : ""), endTime: a.endTime || (batch ? batch.endTime : ""),
        roomName: roomName.get(roomId) || roomByBooking?.roomName || "",
        children: kids.sort((x, y) => x.name.localeCompare(y.name)),
      };
    })
    .sort((x, y) => (x.startTime || "99").localeCompare(y.startTime || "99") || x.className.localeCompare(y.className));
}

/** Active children in a batch (Batches refuses to delete, re-class or shrink below them). */
async function countInBatch(schoolId, batchId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).where("batchId", "==", batchId).get();
  return snap.docs.filter(d => isActiveChild(d.data())).length;
}

module.exports = { MAX_MOVE, load, move, history, myClasses, countInBatch };
