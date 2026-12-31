/**
 * parentRoutes.js — Parent Module V1 API
 * ────────────────────────────────────────────────────────────────────
 * Consolidated, parent-scoped endpoints. Every route:
 *   1. verifies the Firebase token (authenticate)
 *   2. blocks unregistered accounts (blockUnknown)
 *   3. allows only parents (or bypass roles) via parentOnly
 *   4. resolves/provisions the parents/{uid} identity doc
 *
 * Child access is authorized against parent.studentIds — a parent can only
 * read their own children's data.
 *
 *   GET /api/parent/me                  — parent profile + linked children
 *   GET /api/parent/children            — linked children (child-safe)
 *   GET /api/parent/child/:studentId    — single child profile (ownership enforced)
 */

const express = require("express");
const router  = express.Router();

const { authenticate, blockUnknown } = require("../middleware/authMiddleware");
const { isBypassRole }               = require("../config/permissionsBackend");
const parentSvc                      = require("../services/parentProfileService");
const schoolRules                    = require("../services/schoolRulesService");
const parentFeedSvc                  = require("../services/parentFeedService");
const parentAttendanceViewSvc        = require("../services/parentAttendanceViewService");
const memoriesSvc                    = require("../services/memoriesService");
const parentFoodMenuSvc              = require("../services/parentFoodMenuService");
const parentConsumptionSvc           = require("../services/parentConsumptionService");
const parentNapSvc                   = require("../services/parentNapService");
const parentHolidaysSvc              = require("../services/parentHolidaysService");
const parentNoticesSvc               = require("../services/parentNoticesService");
const parentEventSvc                 = require("../services/parentEventService");
const eventSvc                       = require("../services/eventService");
const parentPtmSvc                   = require("../services/parentPtmService");
const ptmSvc                         = require("../services/ptmService");
const parentIncidentSvc              = require("../services/parentIncidentService");
const incidentSvc                    = require("../services/incidentService");
const notif                          = require("../services/notificationService");
const staffNotif                     = require("../services/staffNotificationService");
const parentActivitySvc              = require("../services/parentActivityFeedService");
const parentHighlightsSvc            = require("../services/parentHighlightsService");
const careSvc                        = require("../services/careService");
const medicationSvc                  = require("../services/medicationService");
const chatSvc                        = require("../services/chatService");
const consentSvc                     = require("../services/consentFormService");
const lessonSvc                      = require("../services/lessonPlanService");
const homeActivitySvc                = require("../services/homeActivityService");
const timetableSvc                   = require("../services/timetableService");
const transportSvc                   = require("../services/transportService");
const inventorySvc                   = require("../services/inventoryService");
const vaccinationSvc                 = require("../services/vaccinationService");
const assessSvc                      = require("../services/assessmentService");
const { schoolToday, schoolDaysAgo } = require("../utils/schoolDate");
const studentSvc                     = require("../services/studentService");
const { text } = require("../services/notificationText");

const { sendFile } = require("../utils/sendFile");

// ── Parent-only guard ──────────────────────────────────────────────
function parentOnly(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Authentication required." });
  if (isBypassRole(req.user.role)) return next();
  if (req.user.role !== "parent") {
    return res.status(403).json({ error: "This endpoint is for parents only.", code: "PARENT_ONLY" });
  }
  next();
}

// ── Resolve parent identity (provision on first access) ────────────
// sync=true (used on the "load" call /api/parent/me) self-heals studentIds
// when a child is added/removed/relinked or the email mapping changes.
function makeLoadParent({ sync = false } = {}) {
  return async function loadParent(req, res, next) {
    try {
      const parent = await parentSvc.getOrCreateParent(req.user, { sync });
      if (!parent) {
        return res.status(403).json({
          error: "No child is linked to this account. Contact your school administrator.",
          code:  "NO_LINKED_CHILD",
        });
      }
      req.parent = parent;
      next();
    } catch (e) {
      console.error("[parentRoutes loadParent]", e.message);
      res.status(500).json({ error: "Failed to resolve parent profile." });
    }
  };
}
const loadParent       = makeLoadParent();              // fast path (cached)
const loadParentSynced = makeLoadParent({ sync: true }); // refresh links

// Refuses a record the school has switched off under Settings > Parent App.
const requireView = view => async (req, res, next) => {
  try {
    const views = await schoolRules.getParentViews(req.parent.schoolId);
    if (views[view]) return next();
    res.status(403).json({ error: "Your school does not share this in the app.", code: "VIEW_OFF" });
  } catch (e) {
    console.error("[parentRoutes requireView]", e.message);
    res.status(500).json({ error: "Failed to load. Please try again." });
  }
};

// Path-scoped to /api/parent so this guard runs ONLY for this router's own
// routes — not for every request (the router is mounted at app root via
// app.use(), where a path-less guard would also affect other routers).
router.use("/api/parent", authenticate, blockUnknown, parentOnly);

// ── GET /api/parent/me ─────────────────────────────────────────────
// Uses the synced loader — this is the "load" call the app makes on startup,
// so it self-heals the parent↔child links here.
router.get("/api/parent/me", loadParentSynced, async (req, res) => {
  try {
    const [children, views] = await Promise.all([
      parentSvc.getChildren(req.parent),
      schoolRules.getParentViews(req.parent.schoolId),
    ]);
    const { uid, schoolId, email, name, phone, relation, status, studentIds } = req.parent;
    res.json({
      parent: { uid, schoolId, email, name, phone, relation, status, studentIds },
      children,
      views,   // what the school shares: { attendance, foodMenu, naps }
    });
  } catch (e) {
    console.error("[GET /api/parent/me]", e.message);
    res.status(500).json({ error: "Failed to load parent profile." });
  }
});

// ── GET /api/parent/children ───────────────────────────────────────
router.get("/api/parent/children", loadParent, async (req, res) => {
  try {
    const children = await parentSvc.getChildren(req.parent);
    res.json({ children });
  } catch (e) {
    console.error("[GET /api/parent/children]", e.message);
    res.status(500).json({ error: "Failed to load children." });
  }
});

// ── GET /api/parent/feed ───────────────────────────────────────────
// Phase 2 — Home Feed. Merged school content (announcements/activities/events).
// Resolves the first linked child's classId to filter class-specific event notices.
router.get("/api/parent/feed", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    let studentClassId;
    if (studentId && req.parent.studentIds?.includes(studentId)) {
      try {
        const student = await studentSvc.getOne(studentId);
        studentClassId = student?.classId || undefined;
      } catch { /* non-fatal */ }
    }
    const feed = await parentFeedSvc.getFeed({ schoolId: req.parent.schoolId, studentClassId });
    res.json({ feed });
  } catch (e) {
    console.error("[GET /api/parent/feed]", e.message);
    res.status(500).json({ error: "Failed to load feed." });
  }
});

// ── GET /api/parent/notices ────────────────────────────────────────
// Published notices filtered by the child's class.
// Query: ?studentId=YD001 (optional; defaults to first linked child).
router.get("/api/parent/notices", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    let studentClassId;
    if (studentId && req.parent.studentIds?.includes(studentId)) {
      try {
        const student = await studentSvc.getOne(studentId);
        studentClassId = student?.classId || undefined;
      } catch { /* non-fatal — fall back to showing all notices */ }
    }
    const data = await parentNoticesSvc.getNoticesView({
      schoolId:      req.parent.schoolId,
      studentClassId,
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/notices]", e.message);
    res.status(500).json({ error: "Failed to load notices." });
  }
});

// ── GET /api/parent/activity ───────────────────────────────────────
// Home — unified, CHILD-SPECIFIC activity timeline (attendance, food menu,
// naps, consumption, memories) + the single nearest upcoming holiday.
// Query: ?studentId=YD001 (defaults to first linked child).
router.get("/api/parent/activity", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (studentId && !req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({ error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" });
    }
    const views = await schoolRules.getParentViews(req.parent.schoolId);
    const [data, highlights] = await Promise.all([
      parentActivitySvc.getActivityFeed({ schoolId: req.parent.schoolId, studentId, views }),
      parentHighlightsSvc.getHighlights({ schoolId: req.parent.schoolId, studentId }),
    ]);
    res.json({ ...data, highlights });
  } catch (e) {
    console.error("[GET /api/parent/activity]", e.message);
    res.status(500).json({ error: "Failed to load activity feed." });
  }
});

// ── GET /api/parent/food-menu ──────────────────────────────────────
// Daily Care · Food Menu (read-only). Query: ?date=YYYY-MM-DD (optional).
// School-scoped (the menu is the same for everyone that day).
router.get("/api/parent/food-menu", loadParent, requireView("foodMenu"), async (req, res) => {
  try {
    const data = await parentFoodMenuSvc.getFoodMenuView({
      schoolId: req.parent.schoolId,
      date:     req.query.date,
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/food-menu]", e.message);
    res.status(500).json({ error: "Failed to load food menu." });
  }
});

// ── GET /api/parent/consumption ────────────────────────────────────
// Daily Care · Consumption Log (read-only) for ONE linked child.
// Query: ?studentId=YD001 (defaults to first child) &date=YYYY-MM-DD.
router.get("/api/parent/consumption", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (studentId && !req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({ error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" });
    }
    const data = await parentConsumptionSvc.getConsumptionView({
      schoolId: req.parent.schoolId, studentId, date: req.query.date,
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/consumption]", e.message);
    res.status(500).json({ error: "Failed to load consumption log." });
  }
});

// ── GET /api/parent/naps ───────────────────────────────────────────
// Daily Care · Nap Tracker (read-only) for ONE linked child.
// Query: ?studentId=YD001 (defaults to first child) &date=YYYY-MM-DD.
router.get("/api/parent/naps", loadParent, requireView("naps"), async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (studentId && !req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({ error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" });
    }
    const data = await parentNapSvc.getNapView({
      schoolId: req.parent.schoolId, studentId, date: req.query.date,
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/naps]", e.message);
    res.status(500).json({ error: "Failed to load nap tracker." });
  }
});

// ── GET /api/parent/holidays ───────────────────────────────────────
// Daily Care · Holiday Calendar (read-only).
// Query: ?year=YYYY (optional), ?studentId=YD001 (optional — defaults to first
// linked child). Filters class-specific holidays to only the child's class.
router.get("/api/parent/holidays", loadParent, async (req, res) => {
  try {
    // Resolve classId for the requested (or first) linked child.
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    let studentClassId;
    if (studentId && req.parent.studentIds?.includes(studentId)) {
      try {
        const student = await studentSvc.getOne(studentId);
        studentClassId = student?.classId || undefined;
      } catch { /* non-fatal — fall back to showing all holidays */ }
    }
    const data = await parentHolidaysSvc.getHolidaysView({
      schoolId:       req.parent.schoolId,
      year:           req.query.year,
      studentClassId,
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/holidays]", e.message);
    res.status(500).json({ error: "Failed to load holidays." });
  }
});

// ── GET /api/parent/memories ───────────────────────────────────────
// Phase 4 — photos/videos for the parent's linked children.
// Query: ?studentId=YD001 (optional; must be linked) to filter to one child.
router.get("/api/parent/memories", loadParent, async (req, res) => {
  try {
    const { studentId } = req.query;
    if (studentId && !req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({
        error: "Child not found or not linked to this account.",
        code:  "CHILD_NOT_FOUND",
      });
    }
    const memories = await memoriesSvc.getForChildren({
      schoolId:   req.parent.schoolId,
      studentIds: req.parent.studentIds,
      studentId,
    });
    res.json({ memories });
  } catch (e) {
    console.error("[GET /api/parent/memories]", e.message);
    res.status(500).json({ error: "Failed to load memories." });
  }
});

// ── GET /api/parent/child/:studentId ───────────────────────────────
router.get("/api/parent/child/:studentId", loadParent, async (req, res) => {
  try {
    const child = await parentSvc.getChild(req.parent, req.params.studentId);
    if (!child) {
      return res.status(404).json({
        error: "Child not found or not linked to this account.",
        code:  "CHILD_NOT_FOUND",
      });
    }
    res.json({ child });
  } catch (e) {
    console.error("[GET /api/parent/child/:studentId]", e.message);
    res.status(500).json({ error: "Failed to load child profile." });
  }
});

// ── GET /api/parent/child/:studentId/attendance ────────────────────
// Phase 3 — read-only attendance view for ONE linked child + month.
// Query: ?month=YYYY-MM (defaults to current month).
router.get("/api/parent/child/:studentId/attendance", loadParent, requireView("attendance"), async (req, res) => {
  try {
    const { studentId } = req.params;
    // Ownership: child must be linked to this parent.
    if (!req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({
        error: "Child not found or not linked to this account.",
        code:  "CHILD_NOT_FOUND",
      });
    }
    const data = await parentAttendanceViewSvc.getChildAttendance({
      studentId,
      schoolId: req.parent.schoolId,
      month:    req.query.month,
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/child/:studentId/attendance]", e.message);
    res.status(500).json({ error: "Failed to load attendance." });
  }
});

// ── GET /api/parent/care ───────────────────────────────────────────
// Care & Hygiene log for ONE linked child.
// Query: ?studentId=YD001 (defaults to first child) &date=YYYY-MM-DD.
router.get("/api/parent/care", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (studentId && !req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({ error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" });
    }
    const records = await careSvc.getCareHistory({
      studentId,
      date:     req.query.date,
      schoolId: req.parent.schoolId,
    });
    // Which member of staff wrote it is the school's business.
    res.json({ records: records.map(({ loggedBy, loggedByName, ...r }) => r) });
  } catch (e) {
    console.error("[GET /api/parent/care]", e.message);
    res.status(500).json({ error: "Failed to load care log." });
  }
});

// ── GET /api/parent/events ─────────────────────────────────────────
// Events filtered to child's class, enriched with parent's RSVP status.
// Query: ?studentId=YD001 (optional; defaults to first linked child).
router.get("/api/parent/events", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    let studentClassId, resolvedStudentId;
    if (studentId && req.parent.studentIds?.includes(studentId)) {
      resolvedStudentId = studentId;
      try {
        const student = await studentSvc.getOne(studentId);
        studentClassId = student?.classId || undefined;
      } catch { /* non-fatal */ }
    }
    const data = await parentEventSvc.getEventsView({
      schoolId:       req.parent.schoolId,
      studentClassId,
      studentId:      resolvedStudentId,
      parentId:       req.parent.uid,
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/events]", e.message);
    res.status(500).json({ error: "Failed to load events." });
  }
});

// ── POST /api/parent/events/:id/rsvp ──────────────────────────────
// Body: { response: "attending" | "not_attending" | "maybe", studentId }
router.post("/api/parent/events/:id/rsvp", loadParent, async (req, res) => {
  try {
    const eventId  = req.params.id;
    const studentId = req.body.studentId || req.parent.studentIds?.[0];
    const response  = req.body.response;

    if (!["attending", "not_attending", "maybe"].includes(response)) {
      return res.status(400).json({ error: "Invalid response. Use: attending, not_attending, or maybe." });
    }
    if (!studentId || !req.parent.studentIds?.includes(studentId)) {
      return res.status(403).json({ error: "Student not linked to this account." });
    }

    const event = await eventSvc.getEvent(eventId);
    if (!event || event.schoolId !== req.parent.schoolId) {
      return res.status(404).json({ error: "Event not found." });
    }
    if (!event.rsvpRequired) {
      return res.status(400).json({ error: "This event does not require RSVP." });
    }

    const rsvp = await eventSvc.upsertRsvp({
      eventId, studentId, parentId: req.parent.uid, response,
    });
    res.json({ rsvp });
  } catch (e) {
    console.error("[POST /api/parent/events/:id/rsvp]", e.message);
    res.status(500).json({ error: "Failed to submit RSVP." });
  }
});

// ── GET /api/parent/ptm ────────────────────────────────────────────
// PTMs visible to this parent's child (class-filtered) with slot + booking info.
router.get("/api/parent/ptm", loadParent, async (req, res) => {
  try {
    const parent = req.parent;
    const requestedStudentId = req.query.studentId;
    // Never trust a client-supplied studentId — only honor it if it's actually
    // one of this parent's own linked children, otherwise fall back to their
    // first linked child (matches the "force the server value" pattern used
    // elsewhere for parent-scoped routes).
    const studentId = (requestedStudentId && parent.studentIds?.includes(requestedStudentId))
      ? requestedStudentId
      : parent.studentIds?.[0];

    let studentClassId = null;
    if (studentId) {
      try {
        const student = await studentSvc.getOne(studentId);
        studentClassId = student?.classId || null;
      } catch { /* class resolution failed — show all */ }
    }

    const data = await parentPtmSvc.getPtmsView({ schoolId: parent.schoolId, studentClassId, studentId, parentId: parent.uid });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/ptm]", e.message);
    res.status(500).json({ error: "Failed to load PTMs." });
  }
});

// ── POST /api/parent/ptm/:id/book ─────────────────────────────────
// Book a slot in a PTM for a linked child.
router.post("/api/parent/ptm/:id/book", loadParent, async (req, res) => {
  try {
    const parent    = req.parent;
    const { studentId, slotId } = req.body;
    if (!studentId || !slotId) return res.status(400).json({ error: "studentId and slotId are required" });

    // Ensure student belongs to this parent
    if (!parent.studentIds?.includes(studentId)) {
      return res.status(403).json({ error: "Student not linked to this account." });
    }

    const ptm = await ptmSvc.getPtm(req.params.id);
    if (!ptm || ptm.schoolId !== parent.schoolId) return res.status(404).json({ error: "PTM not found" });

    const booking = await ptmSvc.bookSlot({ ptmId: ptm.id, slotId, studentId, parentId: parent.uid });

    notif.notifyAsync(() =>
      notif.fireForStudent(studentId, parent.schoolId, {
        type:     notif.TYPES.PTM_BOOKED,
        ...text("ptmBooked", { title: ptm.title }),
        deepLink: "/parent-ptm",
      })
    );

    res.status(201).json({ booking });
  } catch (e) {
    console.error("[POST /api/parent/ptm/:id/book]", e.message);
    const status = e.message.includes("not available") || e.message.includes("Already has") ? 409 : 500;
    res.status(status).json({ error: e.message });
  }
});

// ── PATCH /api/parent/ptm/bookings/:bookingId/reschedule ───────────
router.patch("/api/parent/ptm/bookings/:bookingId/reschedule", loadParent, async (req, res) => {
  try {
    const { newSlotId } = req.body;
    if (!newSlotId) return res.status(400).json({ error: "newSlotId is required" });

    const booking = await ptmSvc.rescheduleBooking(req.params.bookingId, newSlotId, { parentId: req.parent.uid });

    notif.notifyAsync(() =>
      notif.fireForStudent(booking.studentId, req.parent.schoolId, {
        type:     notif.TYPES.PTM_RESCHEDULED,
        ...text("ptmRescheduled"),
        deepLink: "/parent-ptm",
      })
    );

    res.json({ booking });
  } catch (e) {
    console.error("[PATCH /api/parent/ptm/bookings/:bookingId/reschedule]", e.message);
    const status = e.message.includes("not found") ? 404 : e.message.includes("not available") ? 409 : 500;
    res.status(status).json({ error: e.message });
  }
});

// ── DELETE /api/parent/ptm/bookings/:bookingId ────────────────────
router.delete("/api/parent/ptm/bookings/:bookingId", loadParent, async (req, res) => {
  try {
    await ptmSvc.cancelBooking(req.params.bookingId, { parentId: req.parent.uid });
    res.json({ success: true });
  } catch (e) {
    console.error("[DELETE /api/parent/ptm/bookings/:bookingId]", e.message);
    const status = e.message.includes("not found") ? 404 : 500;
    res.status(status).json({ error: e.message });
  }
});

// Exported for unit testing (pure middleware, no I/O).
// ── GET /api/parent/incidents ──────────────────────────────────────
// Incident reports for all linked children.
router.get("/api/parent/incidents", loadParent, async (req, res) => {
  try {
    const parent    = req.parent;
    const data = await parentIncidentSvc.getIncidentsForParent({
      schoolId:   parent.schoolId,
      studentIds: parent.studentIds || [],
    });
    res.json(data);
  } catch (e) {
    console.error("[GET /api/parent/incidents]", e.message);
    res.status(500).json({ error: "Failed to load incidents." });
  }
});

// ── POST /api/parent/incidents/:id/acknowledge ─────────────────────
// Parent acknowledges an incident report.
router.post("/api/parent/incidents/:id/acknowledge", loadParent, async (req, res) => {
  try {
    const parent    = req.parent;
    const incident  = await incidentSvc.getIncident(req.params.id);
    if (!incident) return res.status(404).json({ error: "Incident not found" });

    // Tenant check first (defense-in-depth alongside the ownership check
    // below), then confirm this incident belongs to one of the parent's
    // own children.
    if (incident.schoolId !== parent.schoolId || !(parent.studentIds || []).includes(incident.studentId)) {
      return res.status(403).json({ error: "Not authorised to acknowledge this incident." });
    }

    const { acknowledgementNotes = "" } = req.body;
    const ack = await incidentSvc.acknowledge(req.params.id, { parentId: parent.parentId, acknowledgementNotes });

    // For the staff member who wrote the report. This used to go to the
    // parents themselves, with a link to a staff page they cannot open.
    staffNotif.incidentAcknowledged(incident);

    res.json({ acknowledgement: ack });
  } catch (e) {
    console.error("[POST /api/parent/incidents/:id/acknowledge]", e.message);
    res.status(500).json({ error: "Failed to acknowledge incident." });
  }
});

// ── Medication Log ─────────────────────────────────────────────────
// A parent asks the school to give a medicine; staff record each dose.
// Ownership: the child must be linked to this parent, and the request must
// belong to the parent's school, on every route.

function sendMedicationError(res, e, where) {
  if (e && e.name === "MedicationError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  return res.status(500).json({ error: "Could not complete the medication request." });
}

/** The parent's own request, or null (wrong school or not their child). */
async function ownRequest(req) {
  const request = await medicationSvc.getRequest(req.params.id);
  if (!request || request.schoolId !== req.parent.schoolId) return null;
  if (!(req.parent.studentIds || []).includes(request.studentId)) return null;
  return request;
}

// GET /api/parent/medication?studentId= — requests, plus the last 14 days of doses and corrections.
router.get("/api/parent/medication", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (!studentId || !req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({ error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" });
    }
    const today = schoolToday();
    const window = { from: schoolDaysAgo(13), to: today };
    const [requests, doses, corrections] = await Promise.all([
      medicationSvc.listForStudent(studentId, req.parent.schoolId),
      medicationSvc.dosesForStudent(studentId, req.parent.schoolId, window),
      medicationSvc.undosForStudent(studentId, req.parent.schoolId, window),
    ]);
    res.json({ today, requests, doses, corrections });
  } catch (e) { sendMedicationError(res, e, "GET /api/parent/medication"); }
});

// POST /api/parent/medication — ask the school to give a medicine.
router.post("/api/parent/medication", loadParent, async (req, res) => {
  try {
    const { studentId } = req.body || {};
    if (!studentId || !req.parent.studentIds?.includes(studentId)) {
      return res.status(404).json({ error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" });
    }
    const student = await studentSvc.getOne(studentId);
    if (!student || student.schoolId !== req.parent.schoolId) {
      return res.status(404).json({ error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" });
    }
    const request = await medicationSvc.createRequest(req.body, {
      student: { ...student, studentId: student.studentId || studentId },
      parent:  { userId: req.parent.uid || req.user.userId, name: req.parent.name || req.user.name || "" },
    });
    staffNotif.medicationRequested(request);
    res.status(201).json({ request });
  } catch (e) { sendMedicationError(res, e, "POST /api/parent/medication"); }
});

// POST /api/parent/medication/:id/cancel — stop a request.
router.post("/api/parent/medication/:id/cancel", loadParent, async (req, res) => {
  try {
    const request = await ownRequest(req);
    if (!request) return res.status(404).json({ error: "Request not found." });
    const wasActive = request.status === "active";
    const updated = await medicationSvc.cancelRequest(request.id, {
      schoolId: req.parent.schoolId,
      actor:    { userId: req.parent.uid || req.user.userId, name: req.parent.name || req.user.name || "" },
      reason:   req.body?.reason || "Cancelled by parent",
      side:     "parent",
    });
    if (wasActive) staffNotif.medicationStopped(updated);
    res.json({ request: updated });
  } catch (e) { sendMedicationError(res, e, "POST /api/parent/medication/:id/cancel"); }
});

// GET /api/parent/medication/:id/prescription — the photo the parent sent.
router.get("/api/parent/medication/:id/prescription", loadParent, async (req, res) => {
  try {
    const request = await ownRequest(req);
    if (!request) return res.status(404).json({ error: "Request not found." });
    res.json({ photo: await medicationSvc.getPrescription(request.id) });
  } catch (e) { sendMedicationError(res, e, "GET /api/parent/medication/:id/prescription"); }
});

// ── Parent Chat ────────────────────────────────────────────────────
// One conversation per child with the centre. A parent reads and writes
// only their own linked children's conversations, in their own school.

function sendChatError(res, e, where) {
  if (e && e.name === "ChatError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  return res.status(500).json({ error: "Could not complete the chat request." });
}

const parentUserId = req => req.parent.uid || req.user.userId;

/** The linked child's record, if in the parent's school; null otherwise. */
async function ownChild(req, studentId) {
  if (!studentId || !req.parent.studentIds?.includes(studentId)) return null;
  const student = await studentSvc.getOne(studentId);
  if (!student || student.schoolId !== req.parent.schoolId) return null;
  return { ...student, studentId: student.studentId || studentId };
}
const CHILD_NOT_FOUND = { error: "Child not found or not linked to this account.", code: "CHILD_NOT_FOUND" };

// GET /api/parent/chat/summary — which linked children have unread replies.
router.get("/api/parent/chat/summary", loadParent, async (req, res) => {
  try {
    const found = await chatSvc.threadsForStudents(req.parent.schoolId, req.parent.studentIds, parentUserId(req));
    res.json({ threads: found.map(t => ({ studentId: t.studentId, unread: t.unread, lastMessageAt: t.lastMessageAt, lastText: t.lastText })) });
  } catch (e) { sendChatError(res, e, "GET /api/parent/chat/summary"); }
});

// GET /api/parent/chat?studentId=&before=&since= — the child's conversation (marks it read).
router.get("/api/parent/chat", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (!(await ownChild(req, studentId))) return res.status(404).json(CHILD_NOT_FOUND);
    const { schoolId } = req.parent;
    const thread = await chatSvc.getThread(schoolId, studentId, parentUserId(req));
    if (req.query.since && (!thread || thread.lastMessageAt <= req.query.since)) {
      return res.json({ unchanged: true, thread: thread || null });
    }
    const page = thread ? await chatSvc.listMessages(schoolId, studentId, { before: req.query.before }) : { messages: [], hasMore: false };
    if (thread && !req.query.before) await chatSvc.markRead(schoolId, studentId, { userId: parentUserId(req), side: "parent" });
    res.json({ thread: thread ? { ...thread, unread: false } : null, ...page });
  } catch (e) { sendChatError(res, e, "GET /api/parent/chat"); }
});

// POST /api/parent/chat — { studentId, text, photo } write to the centre.
router.post("/api/parent/chat", loadParent, async (req, res) => {
  try {
    const student = await ownChild(req, req.body?.studentId);
    if (!student) return res.status(404).json(CHILD_NOT_FOUND);
    const { message } = await chatSvc.postMessage(req.body, {
      student,
      sender: { userId: parentUserId(req), name: req.parent.name || req.user.name || "", role: "parent", side: "parent" },
    });
    staffNotif.chatMessageReceived(message, { student });
    res.status(201).json({ message });
  } catch (e) { sendChatError(res, e, "POST /api/parent/chat"); }
});

// GET /api/parent/chat/photo/:messageId — a photo in one of the parent's conversations.
router.get("/api/parent/chat/photo/:messageId", loadParent, async (req, res) => {
  try {
    const photo = await chatSvc.getPhoto(req.params.messageId, {
      schoolId: req.parent.schoolId, studentIds: req.parent.studentIds || [],
    });
    if (photo === null) return res.status(404).json({ error: "Message not found." });
    res.json({ photo });
  } catch (e) { sendChatError(res, e, "GET /api/parent/chat/photo/:messageId"); }
});

// ── Digital Forms & Consent ────────────────────────────────────────
// The school asks for consent (trips, photos, medical care); a parent answers
// and signs for each linked child. The child must be linked to this parent and
// in the parent's school on every route; a form that does not ask that child
// answers 404.

function sendConsentError(res, e, where) {
  if (e && e.name === "ConsentError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  return res.status(500).json({ error: "Could not complete the form request." });
}

/** The linked child, as the consent service reads it, or null. */
async function consentChild(req, studentId) {
  if (!studentId || !req.parent.studentIds?.includes(studentId)) return null;
  return consentSvc.childById(studentId, req.parent.schoolId);
}

// GET /api/parent/consent-forms/summary — how many forms wait on this parent, per child.
router.get("/api/parent/consent-forms/summary", loadParent, async (req, res) => {
  try {
    const children = (await Promise.all((req.parent.studentIds || []).map(id => consentChild(req, id)))).filter(Boolean);
    const lists = await Promise.all(children.map(c => consentSvc.forChild(c, req.parent.schoolId)));
    const perChild = children.map((c, i) => ({
      studentId: c.studentId,
      pending: lists[i].filter(f => f.status === "published" && !f.response).length,
    }));
    res.json({ pending: perChild.reduce((n, c) => n + c.pending, 0), children: perChild });
  } catch (e) { sendConsentError(res, e, "GET /api/parent/consent-forms/summary"); }
});

// GET /api/parent/consent-forms?studentId= — forms that ask this child.
router.get("/api/parent/consent-forms", loadParent, async (req, res) => {
  try {
    const child = await consentChild(req, req.query.studentId || req.parent.studentIds?.[0]);
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    res.json({ forms: await consentSvc.forChild(child, req.parent.schoolId) });
  } catch (e) { sendConsentError(res, e, "GET /api/parent/consent-forms"); }
});

// POST /api/parent/consent-forms/:id/sign — { studentId, decision, answers, signedName, signature }
router.post("/api/parent/consent-forms/:id/sign", loadParent, async (req, res) => {
  try {
    const child = await consentChild(req, req.body?.studentId);
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const result = await consentSvc.sign(req.params.id, req.body || {}, {
      child, schoolId: req.parent.schoolId,
      parent: { userId: parentUserId(req), name: req.parent.name || req.user.name || "" },
    });
    res.json(result);
  } catch (e) { sendConsentError(res, e, "POST /api/parent/consent-forms/:id/sign"); }
});

// ── Lesson Plans & Curriculum ──────────────────────────────────────
// The week's plan for the child's class, once a teacher has shared it, with
// the month's theme. Only a linked child in the parent's school.

// GET /api/parent/lesson-plans?studentId=&week=YYYY-MM-DD
router.get("/api/parent/lesson-plans", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (!studentId || !req.parent.studentIds?.includes(studentId)) return res.status(404).json(CHILD_NOT_FOUND);
    const child = await lessonSvc.childById(studentId, req.parent.schoolId);
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    res.json(await lessonSvc.forParent(child, req.parent.schoolId, req.query.week || ""));
  } catch (e) {
    if (e && e.name === "LessonPlanError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error("[GET /api/parent/lesson-plans]", e?.message);
    res.status(500).json({ error: "Could not load the lesson plan." });
  }
});

// ── Assessments & Progress Reports ─────────────────────────────────
// Published progress reports of a linked child, and each as a PDF. A report
// that is not published, or is another child's, answers 404.

function sendReportError(res, e, where) {
  if (e && e.name === "AssessmentError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  return res.status(500).json({ error: "Could not load the progress report." });
}

function linkedChildId(req, studentId) {
  return studentId && req.parent.studentIds?.includes(studentId) ? studentId : null;
}

// GET /api/parent/progress-reports?studentId=
router.get("/api/parent/progress-reports", loadParent, async (req, res) => {
  try {
    const id = linkedChildId(req, req.query.studentId || req.parent.studentIds?.[0]);
    if (!id || !(await assessSvc.childById(id, req.parent.schoolId))) return res.status(404).json(CHILD_NOT_FOUND);
    res.json({ reports: await assessSvc.publishedFor(id, req.parent.schoolId) });
  } catch (e) { sendReportError(res, e, "GET /api/parent/progress-reports"); }
});

// GET /api/parent/progress-reports/:id/pdf?studentId=
router.get("/api/parent/progress-reports/:id/pdf", loadParent, async (req, res) => {
  try {
    const id = linkedChildId(req, req.query.studentId);
    if (!id) return res.status(404).json(CHILD_NOT_FOUND);
    const report = await assessSvc.publishedReport(req.params.id, id, req.parent.schoolId);
    await require("./assessmentRoutes").sendPdf(res, report, req.parent.schoolId);
  } catch (e) { sendReportError(res, e, "GET /api/parent/progress-reports/:id/pdf"); }
});

// ── Transport ──────────────────────────────────────────────────────
// The child's van: route, driver and attendant, the child's own stop, and
// today's trip (the van's position only while it runs). Only a linked child
// in the parent's school; never another child's name or stop.

// GET /api/parent/transport?studentId=
router.get("/api/parent/transport", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (!studentId || !req.parent.studentIds?.includes(studentId)) return res.status(404).json(CHILD_NOT_FOUND);
    const child = await lessonSvc.childById(studentId, req.parent.schoolId);
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    res.json(await transportSvc.parentView(req.parent.schoolId, child.studentId));
  } catch (e) {
    if (e && e.name === "TransportError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error("[GET /api/parent/transport]", e?.message);
    res.status(500).json({ error: "Could not load the van." });
  }
});

// ── Daycare extra hours ────────────────────────────────────────────
// The child's daycare hours, the school's rule, and each day the child was
// outside them: time, amount, and whether the school has reviewed or billed
// it. Only a linked child in the parent's school.

// GET /api/parent/extra-hours?studentId=
router.get("/api/parent/extra-hours", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (!studentId || !req.parent.studentIds?.includes(studentId)) return res.status(404).json(CHILD_NOT_FOUND);
    const child = await lessonSvc.childById(studentId, req.parent.schoolId);
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    res.json(await require("../services/extraHoursService").parentView(req.parent.schoolId, child.studentId, { className: child.className }));
  } catch (e) {
    console.error("[GET /api/parent/extra-hours]", e?.message);
    res.status(500).json({ error: "Could not load extra hours." });
  }
});

// ── Timetable ──────────────────────────────────────────────────────
// The week as it will run for the child's class: the weekly schedule, with
// that date's change where there is one. Lesson plan activities only once
// the week plan is shared. Only a linked child in the parent's school.

// GET /api/parent/timetable?studentId=&week=YYYY-MM-DD
router.get("/api/parent/timetable", loadParent, async (req, res) => {
  try {
    const studentId = req.query.studentId || req.parent.studentIds?.[0];
    if (!studentId || !req.parent.studentIds?.includes(studentId)) return res.status(404).json(CHILD_NOT_FOUND);
    const child = await lessonSvc.childById(studentId, req.parent.schoolId);
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const cls = await timetableSvc.classOfChild(child, req.parent.schoolId);
    if (!cls) return res.json({ classId: "", className: child.className || "", week: "", days: [], hasTemplate: false });
    res.json(await timetableSvc.weekView(req.parent.schoolId, cls, String(req.query.week || ""), { parent: true }));
  } catch (e) {
    if (e && e.name === "TimetableError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error("[GET /api/parent/timetable]", e?.message);
    res.status(500).json({ error: "Could not load the timetable." });
  }
});

// ── School store ────────────────────────────────────────────────────
// Parents order uniforms, books and kits for a linked child and pay at the
// school office; nothing is charged online or added to the fee bill. Stock
// leaves the shelf only when the office hands the order over.

function sendStoreError(res, e, where) {
  if (e && e.name === "InventoryError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  res.status(500).json({ error: "Could not reach the school store. Please try again." });
}

// GET /api/parent/store — what is for sale, grouped, with how many can be ordered.
router.get("/api/parent/store", loadParent, async (req, res) => {
  try { res.json({ groups: await inventorySvc.storeCatalogue(req.parent.schoolId) }); }
  catch (e) { sendStoreError(res, e, "GET /api/parent/store"); }
});

// GET /api/parent/store/orders — this parent's orders, newest first.
router.get("/api/parent/store/orders", loadParent, async (req, res) => {
  try { res.json({ orders: await inventorySvc.parentOrders(req.parent.schoolId, req.parent.uid) }); }
  catch (e) { sendStoreError(res, e, "GET /api/parent/store/orders"); }
});

// POST /api/parent/store/orders { studentId, lines: [{ itemId, qty }], note }
router.post("/api/parent/store/orders", loadParent, async (req, res) => {
  try {
    const studentId = String(req.body?.studentId || "");
    if (!studentId || !req.parent.studentIds?.includes(studentId)) return res.status(404).json(CHILD_NOT_FOUND);
    const child = await lessonSvc.childById(studentId, req.parent.schoolId);
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const order = await inventorySvc.placeOrder(req.parent.schoolId, {
      parent: req.parent, child, lines: req.body?.lines, note: req.body?.note,
    });
    res.status(201).json({ order });
    // After the reply: a failed alert never fails the order.
    staffNotif.storeOrderPlaced({ ...order, parentName: req.parent.name || "" }, { schoolId: req.parent.schoolId });
  } catch (e) { sendStoreError(res, e, "POST /api/parent/store/orders"); }
});

// POST /api/parent/store/orders/:id/cancel — only their own, placed and unpaid.
router.post("/api/parent/store/orders/:id/cancel", loadParent, async (req, res) => {
  try { res.json({ order: await inventorySvc.parentCancel(req.parent.schoolId, req.parent.uid, req.params.id) }); }
  catch (e) { sendStoreError(res, e, "POST /api/parent/store/orders/:id/cancel"); }
});

// ── Vaccination & growth ───────────────────────────────────────────
// A linked child's vaccines (due dates from the school's schedule) and
// height/weight chart against the WHO lines. A parent marks a dose given,
// with an optional card photo, and the school verifies it; optional doses
// may be skipped. The staff-only growth flag and percentiles are never sent.

function sendHealthError(res, e, where) {
  if (e && e.name === "VaccinationError") return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(`[${where}]`, e?.message);
  res.status(500).json({ error: "Could not load vaccination and growth. Please try again." });
}

async function healthChild(req, studentId) {
  if (!studentId || !req.parent.studentIds?.includes(studentId)) return null;
  return vaccinationSvc.getStudent(studentId, req.parent.schoolId);
}

const parentActor = req => ({ userId: req.parent.uid || req.user.userId, name: req.parent.name || req.user.name || "" });

// GET /api/parent/health?studentId=
router.get("/api/parent/health", loadParent, async (req, res) => {
  try {
    const child = await healthChild(req, String(req.query.studentId || req.parent.studentIds?.[0] || ""));
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    res.json(await vaccinationSvc.childHealth(child, req.parent.schoolId, { staff: false }));
  } catch (e) { sendHealthError(res, e, "GET /api/parent/health"); }
});

// POST /api/parent/health/doses { studentId, code, givenOn, note, photo }
router.post("/api/parent/health/doses", loadParent, async (req, res) => {
  try {
    const child = await healthChild(req, String(req.body?.studentId || ""));
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const { code, givenOn, note, photo } = req.body || {};
    const record = await vaccinationSvc.reportDose(
      { student: child, code: String(code || ""), givenOn: String(givenOn || ""), note, photo },
      { schoolId: req.parent.schoolId, parent: parentActor(req) },
    );
    res.status(201).json({ record });
  } catch (e) { sendHealthError(res, e, "POST /api/parent/health/doses"); }
});

// POST /api/parent/health/card { studentId, doses: [{ code, givenOn }] } — a whole card, for the school to check.
router.post("/api/parent/health/card", loadParent, async (req, res) => {
  try {
    const child = await healthChild(req, String(req.body?.studentId || ""));
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const out = await vaccinationSvc.saveCard(
      { student: child, doses: req.body?.doses, skipped: req.body?.skipped },
      { schoolId: req.parent.schoolId, parent: parentActor(req) },
    );
    res.status(201).json(out);
  } catch (e) { sendHealthError(res, e, "POST /api/parent/health/card"); }
});

// POST /api/parent/health/doses/:code/skip { studentId, reason } — optional doses only.
router.post("/api/parent/health/doses/:code/skip", loadParent, async (req, res) => {
  try {
    const child = await healthChild(req, String(req.body?.studentId || ""));
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const record = await vaccinationSvc.declineDose(
      { student: child, code: req.params.code, reason: req.body?.reason },
      { schoolId: req.parent.schoolId, parent: parentActor(req) },
    );
    res.json({ record });
  } catch (e) { sendHealthError(res, e, "POST /api/parent/health/doses/:code/skip"); }
});

// DELETE /api/parent/health/doses/:code?studentId= — take back their own report or skip.
router.delete("/api/parent/health/doses/:code", loadParent, async (req, res) => {
  try {
    const child = await healthChild(req, String(req.query.studentId || ""));
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    res.json(await vaccinationSvc.withdrawByParent({ student: child, code: req.params.code }, { schoolId: req.parent.schoolId }));
  } catch (e) { sendHealthError(res, e, "DELETE /api/parent/health/doses/:code"); }
});

// GET /api/parent/health/doses/:code/photo?studentId= — the card photo they sent.
router.get("/api/parent/health/doses/:code/photo", loadParent, async (req, res) => {
  try {
    const child = await healthChild(req, String(req.query.studentId || ""));
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const record = await vaccinationSvc.getRecord(`${child.studentId}__${req.params.code}`, req.parent.schoolId);
    if (!record) return res.status(404).json({ error: "Nothing recorded for this dose." });
    res.json({ photo: record.hasPhoto ? await vaccinationSvc.getPhoto(record.id) : "" });
  } catch (e) { sendHealthError(res, e, "GET /api/parent/health/doses/:code/photo"); }
});

// ── Home activities ────────────────────────────────────────────────
// What the class's teacher sent for the week. The family marks one done with
// an optional photo and note, and sees the teacher's heart or reply. Only a
// linked child, and only activities sent to that child's class.

const homeActivity = (where, fn, status = 200) => async (req, res) => {
  try {
    const studentId = String(req.body?.studentId || req.query.studentId || req.parent.studentIds?.[0] || "");
    const child = req.parent.studentIds?.includes(studentId) ? await lessonSvc.childById(studentId, req.parent.schoolId) : null;
    if (!child) return res.status(404).json(CHILD_NOT_FOUND);
    const out = await fn(req, child, req.parent.schoolId, res);
    if (!res.headersSent) res.status(status).json(out);
  } catch (e) {
    if (e && e.name === "HomeActivityError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not load home activities. Please try again." });
  }
};

// GET ?studentId=&week=YYYY-MM-DD
router.get("/api/parent/home-activities", loadParent, homeActivity("GET parent home-activities", (req, child, schoolId) =>
  homeActivitySvc.forParent(child, schoolId, req.query.week)));

// POST /:id/done { studentId, note, photo } — photo left out keeps the one there, "" removes it.
router.post("/api/parent/home-activities/:id/done", loadParent, homeActivity("POST parent home-activities done", async (req, child, schoolId) => ({
  response: await homeActivitySvc.respond(req.params.id, child, req.body || {}, { schoolId, parent: parentActor(req) }),
})));

router.delete("/api/parent/home-activities/:id/done", loadParent, homeActivity("DELETE parent home-activities done", (req, child, schoolId) =>
  homeActivitySvc.undo(req.params.id, child, { schoolId })));

router.get("/api/parent/home-activities/:id/photo", loadParent, homeActivity("GET parent home-activities photo", async (req, child, schoolId) => ({
  photo: await homeActivitySvc.parentPhoto(req.params.id, child, schoolId),
})));

router.get("/api/parent/home-activities/:id/files/:fileId", loadParent, homeActivity("GET parent home-activities file", async (req, child, schoolId, res) => {
  sendFile(res, await homeActivitySvc.parentFile(req.params.id, req.params.fileId, child, schoolId));
}));

router.parentOnly = parentOnly;

module.exports = router;
