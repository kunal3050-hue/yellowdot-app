/**
 * academicsRoutes.js — Academics module REST endpoints
 * GET /api/academics/classes  — active classes, for every class picker (any signed-in user)
 *
 * Classes, staff holding the "academics-classes" page; only the centre's
 * leaders may change them:
 *   GET    /api/academics/classes/manage — every class with counts, names not set up yet, canEdit
 *   POST   /api/academics/classes        — add a class (links children carrying its name)
 *   PUT    /api/academics/classes/:id    — change one; a rename reaches children and allocations
 *   DELETE /api/academics/classes/:id    — delete one nothing points at
 *
 * Teacher Allocation (who teaches which class), staff holding the
 * "academics-teacher-allocation" page:
 *   GET    /api/academics/teacher-allocations      — allocations + the staff, class and batch pickers
 *   POST   /api/academics/teacher-allocations      — allocate a staff member to a class
 *   PUT    /api/academics/teacher-allocations/:id  — change one
 *   DELETE /api/academics/teacher-allocations/:id  — remove one
 *
 * Classroom Allocation (the school's rooms, and which class uses each),
 * staff holding the "academics-classroom-allocation" page:
 *   GET    /api/academics/classroom-allocations      — rooms, allocations, class picker
 *   POST   /api/academics/classroom-allocations      — allocate a room to a class
 *   PUT    /api/academics/classroom-allocations/:id  — change one
 *   DELETE /api/academics/classroom-allocations/:id  — remove one
 *   POST   /api/academics/classrooms                 — add a room
 *   PUT    /api/academics/classrooms/:id             — rename, resize, retire
 *   DELETE /api/academics/classrooms/:id             — delete an unallocated room
 *
 * Batches (named sessions of a class), staff holding the "academics-batches"
 * page; only the centre's leaders may change them:
 *   GET    /api/academics/batches      — batches, rooms, class sizes, canEdit
 *   POST   /api/academics/batches      — add a batch
 *   PUT    /api/academics/batches/:id  — change one
 *   DELETE /api/academics/batches/:id  — delete one with no children in it
 *
 * Student Enrollment (which class and batch each child is in), staff holding
 * the "academics-student-allocation" page; only the centre's leaders move children:
 *   GET    /api/academics/student-allocation                     — children, classes, batch fill, canEdit
 *   POST   /api/academics/student-allocation/move                — move children to a class (and batch)
 *   GET    /api/academics/student-allocation/history/:studentId  — one child's moves
 *
 * My classes (staff mobile), staff holding the "academics-classes" page:
 *   GET    /api/academics/my-classes  — the caller's active allocations with hours, room and children
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const classSvc = require("../services/classService");
const allocSvc = require("../services/teacherAllocationService");
const roomSvc  = require("../services/classroomAllocationService");
const batchSvc = require("../services/batchService");
const enrolSvc = require("../services/studentAllocationService");

router.get("/api/academics/classes", authenticate, blockUnknown, async (req, res) => {
  try {
    const classes = req.user?.schoolId ? await classSvc.listActive(req.user.schoolId) : [];
    res.json({ success: true, classes });
  } catch (e) {
    console.error("[GET /api/academics/classes]", e.message);
    res.status(500).json({ success: false, error: "Could not load classes." });
  }
});

// ── Teacher Allocation ──────────────────────────────────────────────

router.use("/api/academics/teacher-allocations",
  authenticate, blockUnknown, staffOnly, authorizeRoute("academics-teacher-allocation"));

const actorOf = req => req.user.accountId || req.user.userId || "system";

function sendAllocError(res, e, where) {
  if (e && e.name === "AllocationError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  return res.status(500).json({ error: "Could not complete the allocation request." });
}

/** The chosen staff member, only if an active staff login of this school. */
async function teacherFor(req) {
  const id = req.body?.userId;
  if (!id) return null;
  return (await allocSvc.teacherOptions(req.user.schoolId)).find(t => t.userId === id) || null;
}

router.get("/api/academics/teacher-allocations", async (req, res) => {
  try {
    const { schoolId } = req.user;
    const [allocations, teachers, options] = await Promise.all([
      allocSvc.listForSchool(schoolId), allocSvc.teacherOptions(schoolId), allocSvc.classAndBatchOptions(schoolId),
    ]);
    res.json({ allocations, teachers, ...options });
  } catch (e) { sendAllocError(res, e, "GET /api/academics/teacher-allocations"); }
});

router.post("/api/academics/teacher-allocations", async (req, res) => {
  try {
    const allocation = await allocSvc.create(req.body || {}, {
      schoolId: req.user.schoolId, actorId: actorOf(req), teacher: await teacherFor(req),
    });
    res.status(201).json({ allocation });
  } catch (e) { sendAllocError(res, e, "POST /api/academics/teacher-allocations"); }
});

router.put("/api/academics/teacher-allocations/:id", async (req, res) => {
  try {
    const allocation = await allocSvc.update(req.params.id, req.body || {}, {
      schoolId: req.user.schoolId, actorId: actorOf(req), teacher: await teacherFor(req),
    });
    res.json({ allocation });
  } catch (e) { sendAllocError(res, e, "PUT /api/academics/teacher-allocations/:id"); }
});

router.delete("/api/academics/teacher-allocations/:id", async (req, res) => {
  try {
    await allocSvc.remove(req.params.id, { schoolId: req.user.schoolId });
    res.json({ ok: true });
  } catch (e) { sendAllocError(res, e, "DELETE /api/academics/teacher-allocations/:id"); }
});

// ── Classroom Allocation ────────────────────────────────────────────

for (const base of ["/api/academics/classroom-allocations", "/api/academics/classrooms"]) {
  router.use(base, authenticate, blockUnknown, staffOnly, authorizeRoute("academics-classroom-allocation"));
}

/** Route handler that runs `fn(req)` and answers with its result, or the refusal. */
const handle = (where, status, fn) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) { sendAllocError(res, e, where); }
};
const ctx = req => ({ schoolId: req.user.schoolId, actorId: actorOf(req) });

router.get("/api/academics/classroom-allocations", handle("GET classroom-allocations", 200, async req => {
  const { schoolId } = req.user;
  const [rooms, allocations] = await Promise.all([roomSvc.listRooms(schoolId), roomSvc.listAllocations(schoolId)]);
  const classes = await allocSvc.classOptions(schoolId, allocations);
  return { rooms, allocations, classes, maxCapacity: roomSvc.MAX_CAPACITY };
}));
router.post("/api/academics/classroom-allocations", handle("POST classroom-allocations", 201,
  async req => ({ allocation: await roomSvc.createAllocation(req.body || {}, ctx(req)) })));
router.put("/api/academics/classroom-allocations/:id", handle("PUT classroom-allocations", 200,
  async req => ({ allocation: await roomSvc.updateAllocation(req.params.id, req.body || {}, ctx(req)) })));
router.delete("/api/academics/classroom-allocations/:id", handle("DELETE classroom-allocations", 200,
  async req => ({ ok: await roomSvc.deleteAllocation(req.params.id, ctx(req)) })));

router.post("/api/academics/classrooms", handle("POST classrooms", 201,
  async req => ({ room: await roomSvc.createRoom(req.body || {}, ctx(req)) })));
router.put("/api/academics/classrooms/:id", handle("PUT classrooms", 200,
  async req => ({ room: await roomSvc.updateRoom(req.params.id, req.body || {}, ctx(req)) })));
router.delete("/api/academics/classrooms/:id", handle("DELETE classrooms", 200,
  async req => ({ ok: await roomSvc.deleteRoom(req.params.id, ctx(req)) })));

// ── Batches ─────────────────────────────────────────────────────────

router.use("/api/academics/batches", authenticate, blockUnknown, staffOnly, authorizeRoute("academics-batches"));

// The module's only permission is "view" (teachers hold it), so changing
// batches (and classes, below) is kept to the centre's leaders; bypass roles pass authorize().
const BATCH_EDITORS = ["admin", "center_owner", "center_admin"];
const editBatches = authorize(...BATCH_EDITORS);
const canEditBatches = role => isBypassRole(role) || BATCH_EDITORS.includes(role);

router.get("/api/academics/batches", handle("GET batches", 200, async req => {
  const { schoolId } = req.user;
  const [batches, rooms, enrolled] = await Promise.all([batchSvc.list(schoolId), roomSvc.listRooms(schoolId), enrolSvc.load(schoolId)]);
  const classes = await allocSvc.classOptions(schoolId, batches);
  const inBatch = new Map(enrolled.batches.map(b => [b.id, b.children]));
  return {
    batches: batches.map(b => ({ ...b, children: inBatch.get(b.id) || 0 })),
    classes, maxCapacity: batchSvc.MAX_CAPACITY,
    rooms: rooms.map(r => ({ id: r.id, name: r.name, capacity: r.capacity, status: r.status })),
    canEdit: canEditBatches(req.user.role),
  };
}));
router.post("/api/academics/batches", editBatches, handle("POST batches", 201,
  async req => ({ batch: await batchSvc.create(req.body || {}, ctx(req)) })));
router.put("/api/academics/batches/:id", editBatches, handle("PUT batches", 200,
  async req => ({ batch: await batchSvc.update(req.params.id, req.body || {}, ctx(req)) })));
router.delete("/api/academics/batches/:id", editBatches, handle("DELETE batches", 200,
  async req => ({ ok: await batchSvc.remove(req.params.id, ctx(req)) })));

// ── Student Enrollment ──────────────────────────────────────────────

router.use("/api/academics/student-allocation",
  authenticate, blockUnknown, staffOnly, authorizeRoute("academics-student-allocation"));

router.get("/api/academics/student-allocation", handle("GET student-allocation", 200, async req => ({
  ...(await enrolSvc.load(req.user.schoolId)), canEdit: canEditBatches(req.user.role), maxMove: enrolSvc.MAX_MOVE,
})));
router.post("/api/academics/student-allocation/move", editBatches, handle("POST student-allocation/move", 200,
  async req => enrolSvc.move(req.body || {}, { ...ctx(req), actorName: req.user.name || "" })));
router.get("/api/academics/student-allocation/history/:studentId", handle("GET student-allocation/history", 200,
  async req => ({ moves: await enrolSvc.history(req.params.studentId, req.user.schoolId) })));

// ── My classes ──────────────────────────────────────────────────────

router.get("/api/academics/my-classes", authenticate, blockUnknown, staffOnly, authorizeRoute("academics-classes"),
  handle("GET my-classes", 200, async req => ({ classes: await enrolSvc.myClasses(req.user.schoolId, actorOf(req)) })));

// ── Classes ─────────────────────────────────────────────────────────

// Guards per route, not router.use: GET /api/academics/classes above stays
// open to every signed-in user (the pickers on Notices, Holidays, PTM…).
const classPage = [authenticate, blockUnknown, staffOnly, authorizeRoute("academics-classes")];

router.get("/api/academics/classes/manage", ...classPage, handle("GET classes/manage", 200, async req => ({
  ...(await classSvc.listForManage(req.user.schoolId)), canEdit: canEditBatches(req.user.role),
})));
router.post("/api/academics/classes", ...classPage, editBatches, handle("POST classes", 201,
  async req => classSvc.create(req.body || {}, ctx(req))));
router.put("/api/academics/classes/:id", ...classPage, editBatches, handle("PUT classes", 200,
  async req => classSvc.update(req.params.id, req.body || {}, ctx(req))));
router.delete("/api/academics/classes/:id", ...classPage, editBatches, handle("DELETE classes", 200,
  async req => ({ ok: await classSvc.remove(req.params.id, ctx(req)) })));

module.exports = router;
