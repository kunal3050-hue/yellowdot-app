/**
 * academicsRoutes.js — Academics module REST endpoints
 * GET /api/academics/classes  — list active classes (staff-scoped)
 *
 * Teacher Allocation (who teaches which class), staff holding the
 * "academics-teacher-allocation" page:
 *   GET    /api/academics/teacher-allocations      — allocations + the staff and class pickers
 *   POST   /api/academics/teacher-allocations      — allocate a staff member to a class
 *   PUT    /api/academics/teacher-allocations/:id  — change one
 *   DELETE /api/academics/teacher-allocations/:id  — remove one
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const svc = require("../services/academicsService");
const allocSvc = require("../services/teacherAllocationService");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

router.get("/api/academics/classes", authenticate, blockUnknown, async (req, res) => {
  try {
    const schoolId = req.user?.schoolId || SCHOOL_ID;
    const classes  = await svc.getActiveClasses({ schoolId });
    res.json({ success: true, classes });
  } catch (e) {
    console.error("[GET /api/academics/classes]", e.message);
    res.status(500).json({ success: false, error: e.message });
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
    const [allocations, teachers] = await Promise.all([allocSvc.listForSchool(schoolId), allocSvc.teacherOptions(schoolId)]);
    const classes = await allocSvc.classOptions(schoolId, allocations);
    res.json({ allocations, teachers, classes });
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

module.exports = router;
