/**
 * classService.js — the school's classes (Playgroup, Nursery, Daycare…)
 * ─────────────────────────────────────────────────────────────────────
 * `classes/{id}` is the list Lesson Plans, Assessments, Consent Forms,
 * Timetable and the class pickers on Notices, Holidays, Events and PTM read.
 * Before this service only the emulator seed wrote it.
 *
 * Children carry their class as a NAME (`students.class`), and the
 * allocation pages key on that name (`classKey`). Parent-side notices,
 * holidays and events match on `students.classId`. So a class keeps both in
 * step: creating or renaming one sets `class` and `classId` on its children,
 * and a rename carries the new name to batches, teacher and room
 * allocations, timetables and their day changes, consent forms, cameras, and
 * the class lists on login and staff records. CCTV access matches on these
 * names, so a camera left on the old one is closed to the class's parents.
 *
 * Collection
 *   classes/{id}
 *     schoolId, code ("" or upper-cased, unique per school), codeKey,
 *     name, nameKey (lower-cased, unique per school), ageGroup, description,
 *     status ("Active" | "Inactive"),
 *     createdAt, createdBy, updatedAt, updatedBy
 *   Older docs (emulator seed) may lack status: read as Active.
 *
 * Ids: the class pickers fell back to a fixed list ("1" Playgroup … "7"
 * Handwriting) while this collection was empty, and announcements and
 * holidays in production were saved against those ids. A class created
 * under one of those names (or LKG / UKG, the same years as Junior / Senior
 * KG) takes that id when it is free, so those items reach its children.
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { AllocationError, text, classKey } = require("./allocationRules");

const col = () => db.collection("classes");
const nowISO = () => new Date().toISOString();
const STATUSES = ["Active", "Inactive"];
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{0,11}$/;

const LEGACY_IDS = {
  playgroup: "1", nursery: "2", "junior kg": "3", lkg: "3",
  "senior kg": "4", ukg: "4", daycare: "5", abacus: "6", handwriting: "7",
};

const isActiveChild = s => String(s.status || "active").toLowerCase() === "active";
const childClassName = s => s.class || s.student_class || "";

const shape = (id, d, counts = {}) => ({
  id, code: d.code || "", name: d.name || id, ageGroup: d.ageGroup || "",
  description: d.description || "", status: d.status || "Active",
  students: counts.students || 0, batches: counts.batches || 0,
  createdAt: d.createdAt || "", updatedAt: d.updatedAt || "",
});

async function docsOf(collection, schoolId) {
  return (await db.collection(collection).where("schoolId", "==", schoolId).get()).docs;
}

/** Every class of the school, with key fields, for matching. */
async function rawClasses(schoolId) {
  return (await docsOf("classes", schoolId)).map(d => {
    const x = d.data();
    return { id: d.id, data: x, key: x.nameKey || classKey(x.name || d.id) };
  });
}

/** Does this child belong to the class? Linked by id, or (older children) by name only. */
const childIn = (s, cls) => s.classId ? s.classId === cls.id : classKey(childClassName(s)) === cls.key;

/** Commit updates in chunks well under Firestore's 500-writes-per-batch limit. */
async function commitUpdates(updates) {
  for (let i = 0; i < updates.length; i += 400) {
    const batch = db.batch();
    for (const [ref, patch] of updates.slice(i, i + 400)) batch.update(ref, patch);
    await batch.commit();
  }
}

// ── Reads ────────────────────────────────────────────────────────────

/** Active classes, by name: what every class picker shows. */
async function listActive(schoolId) {
  return (await rawClasses(schoolId))
    .filter(c => (c.data.status || "Active") === "Active")
    .map(c => shape(c.id, c.data))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The Classes page: every class with its children and batches counted, and
 * what each needs next: its teachers (active allocations), batches with
 * their children, booked room, whether a timetable exists, and its children.
 * Also the class names children carry that no class is set up for yet.
 */
async function listForManage(schoolId) {
  const [classes, studentDocs, batchDocs, teacherDocs, roomDocs, timetableDocs] = await Promise.all([
    rawClasses(schoolId),
    ...["students", "batches", "teacherAllocations", "classroomAllocations", "timetables"].map(c => docsOf(c, schoolId)),
  ]);
  const children = studentDocs.map(d => ({ id: d.id, ...d.data() })).filter(isActiveChild);
  const batches = batchDocs.map(d => ({ id: d.id, ...d.data() }));
  const active = x => (x.status || "Active") === "Active";
  const keyOf = x => x.classKey || classKey(x.className);
  const timetabled = new Set(timetableDocs.map(d => d.data().classId).filter(Boolean));
  const batchName = new Map(batches.map(b => [b.id, b.name || ""]));

  const out = classes.map(c => {
    const kids = children.filter(s => childIn(s, c));
    const own = batches.filter(b => keyOf(b) === c.key);
    const room = roomDocs.map(d => d.data()).find(r => active(r) && keyOf(r) === c.key && !r.batchId)
      || roomDocs.map(d => d.data()).find(r => active(r) && keyOf(r) === c.key);
    return {
      ...shape(c.id, c.data, { students: kids.length, batches: own.length }),
      teachers: teacherDocs.map(d => d.data())
        .filter(a => active(a) && (a.classId ? a.classId === c.id : keyOf(a) === c.key))
        .map(a => ({ name: a.teacherName || "", role: a.classRole || "lead", batchName: a.batchId ? batchName.get(a.batchId) || "" : "" }))
        .sort((a, b) => (a.role === b.role ? 0 : a.role === "lead" ? -1 : 1) || a.name.localeCompare(b.name)),
      batchList: own.map(b => ({
        id: b.id, name: b.name || "", startTime: b.startTime || "", endTime: b.endTime || "",
        capacity: b.capacity || 0, status: b.status || "Active",
        children: kids.filter(s => s.batchId === b.id).length,
      })).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name)),
      roomName: room ? room.roomName || "" : "",
      hasTimetable: timetabled.has(c.id),
      children: kids.map(s => ({ id: s.id, name: s.studentName || s.name || "", photo: s.profileImage || "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const ids = new Set(classes.map(c => c.id));
  const keys = new Set(classes.map(c => c.key));
  const notSetUp = new Map();
  for (const s of children) {
    if (s.classId && ids.has(s.classId)) continue;
    const name = text(childClassName(s), 60);
    const key = classKey(name);
    if (!key || keys.has(key)) continue;
    const cur = notSetUp.get(key) || { name, students: 0 };
    cur.students += 1;
    notSetUp.set(key, cur);
  }
  return { classes: out, notSetUp: [...notSetUp.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

// ── Writes ───────────────────────────────────────────────────────────

function clean(input) {
  const name = text(input.name, 60);
  const code = text(input.code, 12).toUpperCase().replace(/\s+/g, "-");
  if (!name) throw new AllocationError("Give the class a name.", 400, "NO_NAME");
  if (code && !CODE_RE.test(code)) throw new AllocationError("The code may use letters, numbers and dashes, up to 12.", 400, "BAD_CODE");
  return {
    name, nameKey: classKey(name), code, codeKey: code,
    ageGroup: text(input.ageGroup, 30),
    description: text(input.description, 300),
    status: STATUSES.includes(input.status) ? input.status : "Active",
  };
}

function checkUnique(classes, doc, selfId) {
  const others = classes.filter(c => c.id !== selfId);
  const same = others.find(c => c.key === doc.nameKey);
  if (same) {
    throw new AllocationError(`There is already a class called ${same.data.name || doc.name}.`, 409, "DUPLICATE_NAME");
  }
  if (doc.codeKey && others.some(c => (c.data.codeKey || c.data.code || "").toUpperCase() === doc.codeKey)) {
    throw new AllocationError(`Another class already uses the code ${doc.codeKey}.`, 409, "DUPLICATE_CODE");
  }
}

/** The id for a new class: the old picker id for its name when free, else a new one. */
async function newRef(nameKey) {
  const legacy = LEGACY_IDS[nameKey];
  if (legacy && !(await col().doc(legacy).get()).exists) return col().doc(legacy);
  return col().doc();
}

/**
 * Point the class's children at it: those linked by id and those carrying
 * its name without an id get `class` = its name and `classId` = its id.
 * `alsoKey` catches children still carrying the class's previous name.
 */
async function linkChildren(schoolId, cls, alsoKey = "") {
  const updates = [];
  for (const d of await docsOf("students", schoolId)) {
    const s = d.data();
    const key = classKey(childClassName(s));
    const mine = s.classId ? s.classId === cls.id : (key === cls.key || (alsoKey && key === alsoKey));
    if (!mine) continue;
    if (s.class === cls.name && s.classId === cls.id) continue;
    updates.push([d.ref, { class: cls.name, classId: cls.id }]);
  }
  await commitUpdates(updates);
  return updates.length;
}

/**
 * The fields of a record that hold class names as plain text, with the old
 * name replaced: `lists` are arrays of names, `singles` one name each.
 * Null when the record does not name the class.
 */
function renamedNames(x, cls, oldKey, { lists = [], singles = [] }) {
  const swap = n => (n && classKey(n) === oldKey ? cls.name : n);
  const patch = {};
  for (const f of lists) {
    if (!Array.isArray(x[f])) continue;
    const next = x[f].map(swap);
    if (next.some((n, i) => n !== x[f][i])) patch[f] = next;
  }
  for (const f of singles) if (swap(x[f]) !== x[f]) patch[f] = cls.name;
  return Object.keys(patch).length ? patch : null;
}

/** A camera names its classes in each time slot as well as in its class list. */
function renamedCamera(x, cls, oldKey) {
  const patch = renamedNames(x, cls, oldKey, { lists: ["classrooms"], singles: ["classroom"] }) || {};
  if (Array.isArray(x.timeline) && x.timeline.some(e => e.classroom && classKey(e.classroom) === oldKey)) {
    patch.timeline = x.timeline.map(e =>
      (e.classroom && classKey(e.classroom) === oldKey ? { ...e, classroom: cls.name } : e));
  }
  return Object.keys(patch).length ? patch : null;
}

/** Carry a rename to every record that names the class. */
async function cascadeRename(schoolId, cls, oldKey) {
  const updates = [];
  for (const c of ["batches", "teacherAllocations", "classroomAllocations"]) {
    for (const d of await docsOf(c, schoolId)) {
      const x = d.data();
      if ((x.classKey || classKey(x.className)) === oldKey) updates.push([d.ref, { className: cls.name, classKey: cls.key }]);
    }
  }
  for (const c of ["timetables", "timetableChanges"]) {
    for (const d of await docsOf(c, schoolId)) {
      if (d.data().classId === cls.id) updates.push([d.ref, { className: cls.name }]);
    }
  }
  for (const d of await docsOf("consentForms", schoolId)) {
    const x = d.data();
    const i = (x.classIds || []).indexOf(cls.id);
    if (i < 0 || !Array.isArray(x.classNames)) continue;
    const classNames = [...x.classNames];
    classNames[i] = cls.name;
    updates.push([d.ref, { classNames }]);
  }
  // Cameras and the logins that may watch them move in the same commit, so a
  // teacher is not shut out of a camera that already carries the new name.
  const named = [
    ["cameras", renamedCamera],
    ["users", (x, c, k) => renamedNames(x, c, k, { lists: ["classrooms"] })],
    ["staff", (x, c, k) => renamedNames(x, c, k, { lists: ["assignedClassrooms"], singles: ["assignedClassroom"] })],
  ];
  for (const [c, patchFor] of named) {
    for (const d of await docsOf(c, schoolId)) {
      const patch = patchFor(d.data(), cls, oldKey);
      if (patch) updates.push([d.ref, patch]);
    }
  }
  await commitUpdates(updates);
  return updates.length;
}

async function create(input, { schoolId, actorId }) {
  const doc = clean(input);
  checkUnique(await rawClasses(schoolId), doc);
  const ref = await newRef(doc.nameKey);
  const now = nowISO();
  const full = { ...doc, schoolId, createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId };
  await ref.set(full);
  const linked = await linkChildren(schoolId, { id: ref.id, name: doc.name, key: doc.nameKey });
  return { class: shape(ref.id, full, { students: linked }), linked };
}

async function owned(id, schoolId) {
  if (!id || typeof id !== "string") return null;
  const snap = await col().doc(id).get();
  return snap.exists && snap.data().schoolId === schoolId ? snap : null;
}

async function update(id, input, { schoolId, actorId }) {
  const snap = await owned(id, schoolId);
  if (!snap) throw new AllocationError("Class not found.", 404, "NOT_FOUND");
  const before = snap.data();
  const oldKey = before.nameKey || classKey(before.name || id);
  const doc = clean({ ...before, ...input });
  checkUnique(await rawClasses(schoolId), doc, id);
  const patch = { ...doc, updatedAt: nowISO(), updatedBy: actorId };
  await col().doc(id).update(patch);

  const cls = { id, name: doc.name, key: doc.nameKey };
  let renamed = 0;
  if (doc.name !== before.name) {
    // Also when only the casing changed: the key stays, the stored names do not.
    renamed = await linkChildren(schoolId, cls, oldKey) + await cascadeRename(schoolId, cls, oldKey);
  }
  return { class: shape(id, { ...before, ...patch }), renamed };
}

/** Why a class cannot be deleted, or "" when nothing points at it. */
async function inUse(schoolId, cls) {
  const [students, batches, teachers, rooms, timetables] = await Promise.all(
    ["students", "batches", "teacherAllocations", "classroomAllocations", "timetables"].map(c => docsOf(c, schoolId)));
  const byKey = docs => docs.filter(d => { const x = d.data(); return (x.classKey || classKey(x.className)) === cls.key; }).length;
  const parts = [];
  const n = students.map(d => d.data()).filter(s => isActiveChild(s) && childIn(s, cls)).length;
  if (n) parts.push(`${n} ${n === 1 ? "child" : "children"}`);
  const b = byKey(batches); if (b) parts.push(`${b} ${b === 1 ? "batch" : "batches"}`);
  const t = byKey(teachers); if (t) parts.push(`${t} teacher ${t === 1 ? "allocation" : "allocations"}`);
  const r = byKey(rooms); if (r) parts.push(`${r} room ${r === 1 ? "allocation" : "allocations"}`);
  if (timetables.some(d => d.data().classId === cls.id)) parts.push("a timetable");
  return parts.join(", ");
}

async function remove(id, { schoolId }) {
  const snap = await owned(id, schoolId);
  if (!snap) throw new AllocationError("Class not found.", 404, "NOT_FOUND");
  const d = snap.data();
  const cls = { id, name: d.name || id, key: d.nameKey || classKey(d.name || id) };
  const why = await inUse(schoolId, cls);
  if (why) {
    throw new AllocationError(`${cls.name} still has ${why}. Make it Inactive instead.`, 409, "IN_USE");
  }
  await col().doc(id).delete();
  return true;
}

module.exports = { LEGACY_IDS, listActive, listForManage, create, update, remove };
