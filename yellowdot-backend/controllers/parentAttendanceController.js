/**
 * parentAttendanceController.js — Firestore-backed
 *
 * POST /api/parent-attendance                  — save a parent check-in/out record
 * GET  /api/parent-attendance                  — list records (?date=&studentId=&gate=)
 * GET  /api/parent-attendance/validate-gate    — validate gate QR code
 *
 * QR format:  YD-{BRANCH}-GATE-{N}   e.g. YD-SEAWOODS-GATE-1
 */

const svc   = require("../services/parentAttendanceService");
const notif = require("../services/notificationService");
const studentSvc    = require("../services/studentService");
const historySvc    = require("../services/pickupHistoryService");
const { authoriseRelease, ReleaseDenied } = require("../services/pickupReleaseService");
const { checkTenantAccess } = require("../middleware/tenantRecordAccess");
const { photoTooLarge }     = require("../utils/photo");
const { text } = require("../services/notificationText");
const schoolRules = require("../services/schoolRulesService");

const DEFAULT_SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

function resolveCtx(req) {
  return {
    schoolId:    req.user?.schoolId  || DEFAULT_SCHOOL_ID,
    centerId:    req.user?.centerId  || "",
    actorUserId: req.user?.userId    || "system",
  };
}

// ── Gate QR parser ────────────────────────────────────────────────
function parseGateQR(raw) {
  if (!raw || !raw.startsWith("YD-")) return null;
  const parts = raw.split("-");
  if (parts.length < 4) return null;
  const branch = parts[1].toUpperCase();
  const gate   = parts.slice(2).join("-").toUpperCase();
  return { branch, gate, label: `${branch} / ${gate}`, raw };
}

// ── GET /api/parent-attendance/validate-gate?qr= ─────────────────

function validateGate(req, res) {
  const { qr } = req.query;
  const parsed = parseGateQR(qr);
  if (!parsed) {
    return res.status(400).json({
      success: false,
      error:   "Invalid gate QR code. Expected format: YD-BRANCH-GATE-N",
    });
  }
  res.json({ success: true, gate: parsed });
}

// ── GET /api/parent-attendance ────────────────────────────────────

async function getParentAttendance(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const role         = req.user?.role;
    const bypassCenter = ["developer", "super_admin", "admin"].includes(role);
    const { date, gate, class: cls } = req.query;
    let { studentId }  = req.query;

    // Parents may only query their own child's records — ignore any
    // studentId in the query and force it to their linked child.
    if (role === "parent") {
      const linkedId = req.user.student?.studentId;
      if (!linkedId) {
        return res.status(403).json({ success: false, error: "No student linked to this parent account." });
      }
      studentId = linkedId;
      if (!(await schoolRules.getParentViews(schoolId)).attendance) {
        return res.json({ success: true, count: 0, entries: [] });
      }
    }

    const entries = await svc.getAll({
      date, studentId, gate, class: cls,
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });
    res.json({ success: true, count: entries.length, entries });
  } catch (e) {
    console.error("[GET /api/parent-attendance]", e.message);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /api/parent-attendance ───────────────────────────────────

async function createParentAttendance(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const role = req.user?.role;
    const {
      action, gate, faceDetected, gps, pickupPersonId, pickupRequestId,
    } = req.body || {};
    let { studentId, studentName, parentName, relation, selfieImage } = req.body || {};

    // Parents may only check in/out their own linked child.
    if (role === "parent") {
      const linkedId = req.user.student?.studentId;
      if (!linkedId) {
        return res.status(403).json({ success: false, error: "No student linked to this parent account." });
      }
      if (studentId && studentId !== linkedId) {
        return res.status(403).json({ success: false, error: "You can only check in/out your own child." });
      }
      studentId = linkedId; // enforce — never trust body for parents
    }

    if (!studentId)   return res.status(400).json({ success: false, error: "studentId required." });
    if (!studentName) return res.status(400).json({ success: false, error: "studentName required." });
    if (!action || !["Check_In", "Check_Out"].includes(action)) {
      return res.status(400).json({ success: false, error: "action must be Check_In or Check_Out." });
    }

    // Security rule: parents can only Check_In — check-out is staff/admin only
    if (role === "parent" && action === "Check_Out") {
      return res.status(403).json({
        success: false,
        error: "Check-out can only be performed by school staff. Please speak to a staff member at the gate.",
      });
    }

    // The child's own record decides the school, the name and the class.
    const student = await studentSvc.getOne(studentId);
    if (!checkTenantAccess(req, student).allowed) {
      return res.status(404).json({ success: false, error: "Student not found." });
    }
    studentName = student.studentName || studentName;

    let release = null;
    if (action === "Check_Out") {
      release = await authoriseRelease({
        studentId, pickupPersonId, pickupRequestId,
        claimedName: parentName, schoolId, actorUserId,
      });
      parentName  = release.name;
      relation    = release.relation;
      selfieImage = release.photo || "staff-checkout";
    } else {
      if (!parentName) return res.status(400).json({ success: false, error: "parentName required." });
      if (!selfieImage) {
        return res.status(400).json({ success: false, error: "selfieImage required (face selfie is mandatory)." });
      }
      if (faceDetected !== "true" && faceDetected !== true) {
        return res.status(400).json({ success: false, error: "Face must be detected before submitting." });
      }
      if (photoTooLarge(selfieImage)) {
        return res.status(413).json({ success: false, error: "That photo is too large. Please retake it." });
      }
    }

    const selfieStr = typeof selfieImage === "string" ? selfieImage : "";

    const event = {
        studentId,
        studentName,
        studentClass:     student.class || "",
        parentName,
        relation:         relation || "Guardian",
        action,
        gate:             gate || "",
        selfieImage:      selfieStr,
        faceDetected:     "true",
        attendanceMethod: "Parent_QR",
        gps:              gps || "unavailable",
    };

    let entry;
    try {
      entry = await svc.record(event, { schoolId, centerId, actorUserId });
    } catch (err) {
      if (release) {
        await release.undo().catch(e => console.error("[parent-att] approval not restored:", e.message));
      }
      throw err;
    }

    // Pickup History, written with the handover instead of by a second call
    // from the phone that could fail after the child had already left. Older
    // builds send no id and still make that second call themselves.
    if (release && (pickupPersonId || pickupRequestId)) {
      try {
        await historySvc.record({
          studentId, studentName, pickupName: parentName, relation,
          selfieUrl: release.photo || "", approvalStatus: release.approvalStatus,
          verifiedBy: req.user?.name || actorUserId,
        }, { schoolId, centerId, actorUserId });
      } catch (err) {
        console.error(`[parent-att] ${entry.entryId} saved, but Pickup History was not: ${err.message}`);
      }
    }

    console.log(
      `[parent-att] ${action}  student=${studentName}(${studentId})` +
      `  parent=${parentName}  gate=${gate}  gps=${gps}`
    );

    // Fire parent notification — fire-and-forget, never blocks the 200 response
    const istTime = new Date().toLocaleTimeString("en-IN", {
      hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
    });
    if (action === "Check_In") {
      notif.notifyAsync(() => notif.fireForStudent(studentId, schoolId, {
        type:     notif.TYPES.CHILD_CHECKED_IN,
        ...text("checkedIn", { name: studentName, time: istTime }),
        deepLink: "/parent-attendance",
        childId:  studentId,
      }));
    } else if (action === "Check_Out") {
      notif.notifyAsync(() => notif.fireForStudent(studentId, schoolId, {
        type:     notif.TYPES.CHILD_CHECKED_OUT,
        ...text("checkedOut", { name: studentName, time: istTime, by: parentName }),
        deepLink: "/parent-attendance",
        childId:  studentId,
      }));
    }

    res.json({
      success: true,
      message: `${action.replace("_", " ")} recorded for ${studentName}.`,
      entry:   { ...entry, selfieImage: "<<stored>>" },
    });
  } catch (e) {
    if (e instanceof ReleaseDenied) {
      return res.status(e.status).json({ success: false, error: e.message, code: "RELEASE_DENIED" });
    }
    console.error("[POST /api/parent-attendance]", e.message);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /api/parent-attendance/:entryId/undo ─────────────────────
// Staff only (see the route). The family has already been told the child
// arrived, so undoing has to tell them otherwise.

async function undoCheckIn(req, res) {
  try {
    const { schoolId, actorUserId } = resolveCtx(req);
    const event = await svc.undoCheckIn(req.params.entryId, { schoolId, actorUserId });
    notif.notifyAsync(() => notif.fireForStudent(event.studentId, schoolId, {
      type:     notif.TYPES.CHILD_CHECKED_IN,
      ...text("checkInCorrection", { name: event.studentName }),
      deepLink: "/parent-attendance",
      childId:  event.studentId,
    }));
    res.json({ success: true });
  } catch (e) {
    if (e instanceof svc.UndoRefused) return res.status(e.status).json({ success: false, error: e.message });
    console.error("[POST /api/parent-attendance/undo]", e.message);
    res.status(500).json({ success: false, error: "Could not undo the check-in." });
  }
}

module.exports = { validateGate, getParentAttendance, createParentAttendance, undoCheckIn };
