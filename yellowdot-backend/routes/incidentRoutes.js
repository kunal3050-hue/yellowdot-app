/**
 * incidentRoutes.js — Incident / Accident Report endpoints
 * ──────────────────────────────────────────────────────────
 * All routes require a valid Firebase token (authenticate middleware).
 *
 *   GET    /api/incidents                       — list + filter
 *   GET    /api/incidents/dashboard             — stats for dashboard
 *   GET    /api/incidents/staff                 — list staff users (for witness selector)
 *   POST   /api/incidents                       — create report
 *   GET    /api/incidents/:id                   — get single report
 *   PUT    /api/incidents/:id                   — update report
 *   DELETE /api/incidents/:id                   — delete report
 *   PATCH  /api/incidents/:id/status            — change status
 *   GET    /api/incidents/:id/audit             — audit log
 *   GET    /api/incidents/:id/acknowledgement   — get ack
 */

const express  = require("express");
const router   = express.Router();
const incSvc   = require("../services/incidentService");
const userSvc  = require("../services/userService");
const { authenticate, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const notif    = require("../services/notificationService");
const staffNotif = require("../services/staffNotificationService");
const studentSvc = require("../services/studentService");
const { checkIncidentAccess } = require("../middleware/incidentAccess");
const { text } = require("../services/notificationText");

// Staff-only end to end: blockUnknown + staffOnly reject "unknown" and
// "parent" roles at the door. Parents get incident data exclusively through
// the dedicated, already ownership-scoped /api/parent/incidents* routes in
// parentRoutes.js -- never through these staff-side routes.
router.use("/api/incidents", authenticate, blockUnknown, staffOnly);

// ── Helpers ────────────────────────────────────────────────────────

async function notifyParentForStudent(studentId, schoolId, type, { title, message, template, deepLink }) {
  try {
    notif.notifyAsync(() =>
      notif.fireForStudent(studentId, schoolId, { type, title, message, template, deepLink })
    );
  } catch { /* non-critical */ }
}

/** A report with what the parent answered, their note included. */
const withAck = (incident, ack) => ({
  ...incident,
  acknowledged:         !!ack,
  acknowledgedAt:       ack?.acknowledgedAt || null,
  acknowledgementNotes: ack?.acknowledgementNotes || "",
});

const VALID_SEVERITIES = ["low", "medium", "high", "critical"];

/**
 * Resolve a student for an incident, scoped to the caller's school.
 * Returns null when the student doesn't exist OR belongs to another tenant
 * (both surface as the same 400 so IDs can't be probed across schools).
 */
async function resolveStudentForSchool(studentId, schoolId) {
  if (!studentId) return null;
  const student = await studentSvc.getOne(studentId);
  if (!student || student.schoolId !== schoolId) return null;
  return student;
}

// ── Dashboard stats ────────────────────────────────────────────────

router.get("/api/incidents/dashboard", async (req, res) => {
  try {
    const stats = await incSvc.getDashboardStats({ schoolId: req.user.schoolId });
    res.json({ stats });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Staff list (for witness selector) ─────────────────────────────

router.get("/api/incidents/staff", async (req, res) => {
  try {
    // userService exposes getAll (there is no listUsers — calling it threw,
    // so this endpoint always 500'd and the witness selector never rendered).
    const users = await userSvc.getAll({ schoolId: req.user.schoolId, status: "active" });
    // Only what the witness selector needs — no emails/phones to every staff role.
    const staff = users
      .filter(u => u.role !== "parent" && u.role !== "unknown" && u.name)
      .map(u => ({ userId: u.userId, name: u.name, role: u.role }));
    res.json({ staff });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── List incidents ─────────────────────────────────────────────────

router.get("/api/incidents", async (req, res) => {
  try {
    const { studentId, classId, severity, status, dateFrom, dateTo } = req.query;
    const incidents = await incSvc.getIncidents({ schoolId: req.user.schoolId, studentId, classId, severity, status, dateFrom, dateTo });

    // Attach acknowledgement info
    const enriched = await Promise.all(incidents.map(async inc => {
      const ack = await incSvc.getAcknowledgement(inc.id);
      return withAck(inc, ack);
    }));

    res.json({ incidents: enriched });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Create incident ────────────────────────────────────────────────

router.post("/api/incidents", async (req, res) => {
  try {
    const { studentId, incidentType, severity, incidentDate, location, description, actionTaken } = req.body;
    if (!studentId || !incidentType || !incidentDate || !location || !description || !actionTaken) {
      return res.status(400).json({ error: "studentId, incidentType, incidentDate, location, description, actionTaken are required" });
    }
    if (severity && !VALID_SEVERITIES.includes(severity)) {
      return res.status(400).json({ error: "Invalid severity" });
    }

    const student = await resolveStudentForSchool(studentId, req.user.schoolId);
    if (!student) return res.status(400).json({ error: "Student not found" });

    const incident = await incSvc.createIncident(
      { ...req.body, studentName: student.studentName, classId: student.class || "" },
      { schoolId: req.user.schoolId, actorUserId: req.user?.userId },
    );

    if (incident.notifyParent) {
      const isCritical = incident.severity === "critical";

      notifyParentForStudent(studentId, req.user.schoolId, isCritical ? notif.TYPES.CRITICAL_INCIDENT : notif.TYPES.INCIDENT_REPORTED, {
        ...text(isCritical ? "incidentCritical" : "incidentReported", { incidentType: incident.incidentType, date: incident.incidentDate }),
        deepLink: "/parent-incidents",
      });
    }

    staffNotif.incidentReported(incident, { centerId: student.centerId, actor: req.user });

    res.status(201).json({ incident });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Get single incident ────────────────────────────────────────────

router.get("/api/incidents/:id", async (req, res) => {
  try {
    const incident = await incSvc.getIncident(req.params.id);
    if (!checkIncidentAccess(req, incident).allowed) return res.status(404).json({ error: "Incident not found" });

    const ack = await incSvc.getAcknowledgement(req.params.id);
    res.json({ incident: withAck(incident, ack) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Update incident ────────────────────────────────────────────────

router.put("/api/incidents/:id", async (req, res) => {
  try {
    const existing = await incSvc.getIncident(req.params.id);
    if (!checkIncidentAccess(req, existing).allowed) return res.status(404).json({ error: "Incident not found" });

    if (req.body.severity !== undefined && !VALID_SEVERITIES.includes(req.body.severity)) {
      return res.status(400).json({ error: "Invalid severity" });
    }

    const patch = { ...req.body };
    // Re-assigning the report to a different child (e.g. wrong child picked)
    // used to be silently dropped. Allow it, tenant-checked, and keep the
    // denormalised name/class in step.
    if (patch.studentId !== undefined && patch.studentId !== existing.studentId) {
      const student = await resolveStudentForSchool(patch.studentId, req.user.schoolId);
      if (!student) return res.status(400).json({ error: "Student not found" });
      patch.studentName = student.studentName;
      patch.classId     = student.class || "";
    } else {
      delete patch.studentId;
      delete patch.studentName;
    }

    const incident = await incSvc.updateIncident(req.params.id, patch, { actorUserId: req.user?.userId });
    if (!incident) return res.status(404).json({ error: "Incident not found" });

    if (incident.notifyParent) {
      notifyParentForStudent(incident.studentId, req.user.schoolId, notif.TYPES.INCIDENT_UPDATED, {
        ...text("incidentUpdated", { incidentType: incident.incidentType }),
        deepLink: "/parent-incidents",
      });
    }

    res.json({ incident });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Delete incident ────────────────────────────────────────────────

router.delete("/api/incidents/:id", async (req, res) => {
  try {
    const existing = await incSvc.getIncident(req.params.id);
    if (!checkIncidentAccess(req, existing).allowed) return res.status(404).json({ error: "Incident not found" });

    await incSvc.deleteIncident(req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Update status ──────────────────────────────────────────────────

router.patch("/api/incidents/:id/status", async (req, res) => {
  try {
    const existing = await incSvc.getIncident(req.params.id);
    if (!checkIncidentAccess(req, existing).allowed) return res.status(404).json({ error: "Incident not found" });

    const { status } = req.body;
    await incSvc.updateStatus(req.params.id, status, { actorUserId: req.user?.userId });
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ── Audit log ──────────────────────────────────────────────────────

router.get("/api/incidents/:id/audit", async (req, res) => {
  try {
    const existing = await incSvc.getIncident(req.params.id);
    if (!checkIncidentAccess(req, existing).allowed) return res.status(404).json({ error: "Incident not found" });

    // The log keeps user ids; the report's history shows staff by name.
    const [logs, users] = await Promise.all([
      incSvc.getAuditLog(req.params.id),
      userSvc.getAll({ schoolId: req.user.schoolId }),
    ]);
    const names = new Map(users.filter(u => u.role !== "parent").map(u => [u.userId, u.name]));
    res.json({ logs: logs.map(l => ({ ...l, changedByName: names.get(l.changedBy) || "" })) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Acknowledgement (staff read) ───────────────────────────────────

router.get("/api/incidents/:id/acknowledgement", async (req, res) => {
  try {
    const existing = await incSvc.getIncident(req.params.id);
    if (!checkIncidentAccess(req, existing).allowed) return res.status(404).json({ error: "Incident not found" });

    const ack = await incSvc.getAcknowledgement(req.params.id);
    res.json({ acknowledgement: ack });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
