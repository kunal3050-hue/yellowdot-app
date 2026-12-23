/**
 * attendanceController.js — Firestore-backed
 *
 * GET  /api/attendance               — list records (date, class filters)
 * POST /api/attendance/mark          — upsert attendance
 * GET  /api/attendance/summary       — live stats for a date
 * GET  /api/attendance/inside        — students currently inside school
 * GET  /api/attendance/history       — historical records (date range filter)
 * POST /api/attendance/qr-scan       — process QR code scan
 * GET  /api/qr/:studentId            — generate QR code PNG data URL
 * GET  /api/qr/batch                 — generate QR codes for all active students
 */

const svc        = require("../services/attendanceService");
const milestones = require("../services/milestoneService");
const gateSvc    = require("../services/parentAttendanceService");
const { schoolToday } = require("../utils/schoolDate");
const studentSvc = require("../services/studentService");
const QRCode     = require("qrcode");
const notif      = require("../services/notificationService");
const { checkTenantAccess } = require("../middleware/tenantRecordAccess");
const { text } = require("../services/notificationText");

const DEFAULT_SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

function resolveCtx(req) {
  return {
    schoolId:    req.user?.schoolId  || DEFAULT_SCHOOL_ID,
    centerId:    req.user?.centerId  || "",
    actorUserId: req.user?.userId    || "system",
  };
}

// ── QR payload format ─────────────────────────────────────────────────
const QR_PREFIX = "YD-";
function makeQRPayload(studentId) { return `${QR_PREFIX}${studentId}`; }
function parseQRPayload(text) {
  if (!text || !text.startsWith(QR_PREFIX)) return null;
  return text.slice(QR_PREFIX.length);
}

function logErr(route, e) { console.error(`[${route}]`, e.message); }

// ════════════════════════════════════════════════════════════════════
// GET /api/attendance?date=&class=
// ════════════════════════════════════════════════════════════════════
async function getAttendance(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { date, class: cls, studentId } = req.query;
    // One child with no date means that child's history; otherwise it is today.
    const targetDate = date || (studentId ? undefined : schoolToday());
    const result = await svc.getAttendance({
      date: targetDate,
      class: cls || undefined,
      studentId: studentId || undefined,
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });
    // getAttendance returns { entries } or an array — normalise
    const entries = Array.isArray(result) ? result : (result.entries || []);
    if (studentId) entries.sort((a, b) => b.date.localeCompare(a.date));
    res.json({ success: true, date: targetDate || "", entries });
  } catch (e) {
    logErr("GET /api/attendance", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ════════════════════════════════════════════════════════════════════
// POST /api/attendance/mark
// ════════════════════════════════════════════════════════════════════
async function markAttendance(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const {
      studentId, studentName, class: studentClass,
      batchId, batchCode, teacherId,
      status, date, checkIn, checkOut, attendanceMethod, center, markedBy,
    } = req.body || {};

    if (!studentId) return res.status(400).json({ success: false, error: "studentId is required." });
    if (!status)    return res.status(400).json({ success: false, error: "status is required." });
    if (!["Present", "Absent", "Late"].includes(status)) {
      return res.status(400).json({ success: false, error: "status must be Present, Absent, or Late." });
    }

    const entry = await svc.markAttendance({
      studentId, studentName, class: studentClass,
      batchId, batchCode, teacherId,
      status, date, method: attendanceMethod,
      center:   center   || centerId || "",
      centerId: centerId || center   || "",
      markedBy: markedBy || actorUserId,
      schoolId,
    });

    notif.notifyAsync(() => notif.fireForStudent(studentId, schoolId, {
      type:     notif.TYPES.ATTENDANCE_MARKED,
      childId:  studentId,
      ...(status === "Present"
        ? text("attendancePresent", { name: studentName || studentId })
        : text("attendanceOther", { name: studentName || studentId, status })),
      deepLink: "/parent-attendance",
    }));

    // First Day / 30 / 100 Days. Fire-and-forget: never fails or slows the mark.
    milestones.onAttendanceMarked({ studentId, schoolId, status, date: entry.date });

    res.json({ success: true, message: "Attendance saved.", entry });
  } catch (e) {
    logErr("POST /api/attendance/mark", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /api/attendance/summary?date=&class=
// ════════════════════════════════════════════════════════════════════
async function getSummary(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { date, class: cls } = req.query;
    const targetDate   = date || schoolToday();
    const resolvedCId  = bypassCenter ? undefined : centerId;

    const summary = await svc.getAttendanceSummary(targetDate, { schoolId, centerId: resolvedCId });

    // If class filter requested, re-compute from raw records
    if (cls && cls !== "All") {
      const result  = await svc.getAttendance({ date: targetDate, class: cls, schoolId, centerId: resolvedCId });
      const entries = Array.isArray(result) ? result : (result.entries || []);
      const filtered = {
        date:      targetDate,
        total:     entries.length,
        present:   entries.filter(r => r.status === "Present").length,
        absent:    entries.filter(r => r.status === "Absent").length,
        late:      entries.filter(r => r.status === "Late").length,
        inside:    entries.filter(r => r.checkIn && !r.checkOut && r.status !== "Absent").length,
        qrScanned: entries.filter(r => r.method === "QR").length,
      };
      return res.json({ success: true, date: targetDate, summary: filtered });
    }

    res.json({ success: true, date: targetDate, summary: { ...summary, inside: 0, qrScanned: 0 } });
  } catch (e) {
    logErr("GET /api/attendance/summary", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /api/attendance/inside?date=&class=
// ════════════════════════════════════════════════════════════════════
async function getInsideNow(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { date, class: cls } = req.query;
    const targetDate = date || schoolToday();
    let inside = await svc.getStudentsInside(targetDate, {
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });
    if (cls && cls !== "All") inside = inside.filter(e => e.class === cls);
    res.json({ success: true, date: targetDate, count: inside.length, students: inside });
  } catch (e) {
    logErr("GET /api/attendance/inside", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /api/attendance/history?from=&to=&class=&studentId=
// ════════════════════════════════════════════════════════════════════
async function getHistory(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { from, to, class: cls, studentId } = req.query;
    let entries = await svc.getAttendanceHistory({
      from, to, studentId,
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });
    if (cls && cls !== "All") entries = entries.filter(e => e.class === cls);
    res.json({ success: true, count: entries.length, entries });
  } catch (e) {
    logErr("GET /api/attendance/history", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ════════════════════════════════════════════════════════════════════
// POST /api/attendance/qr-scan
// ════════════════════════════════════════════════════════════════════
async function processQRScan(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const { qrData } = req.body || {};
    if (!qrData) return res.status(400).json({ success: false, error: "qrData is required." });

    const studentId = parseQRPayload(qrData.trim());
    if (!studentId) {
      return res.status(400).json({
        success: false,
        error: "Invalid QR code. Not a Yellow Dot attendance code.",
      });
    }

    // Look up student from Firestore
    const student = await studentSvc.getOne(studentId);
    if (!checkTenantAccess(req, student).allowed) {
      return res.status(404).json({
        success: false,
        error: `Student '${studentId}' not found in the system.`,
      });
    }

    // A badge says who the child is, never who is taking them. So a scan can
    // bring a child in, but it can never let one out: the second scan of the
    // day used to check the child out with no collector recorded at all.
    const today = await svc.getEntry(svc.buildEntryId(schoolToday(), student.studentId));
    const here  = today && today.status !== "Absent" && today.checkIn;
    const who   = {
      studentId: student.studentId, studentName: student.studentName,
      id: student.studentId, name: student.studentName, class: student.class,
    };

    if (here && today.checkOut) {
      return res.json({
        success: true, action: "already_out", student: who, entry: today,
        message: `${student.studentName} has already been checked in and out today.`,
      });
    }
    if (here) {
      return res.json({
        success: true, action: "choose_collector", student: who, entry: today,
        message: `${student.studentName} is here. Choose who is collecting.`,
      });
    }

    const event = await gateSvc.record({
      studentId:    student.studentId,
      studentName:  student.studentName,
      studentClass: student.class || "",
      parentName:   "QR badge",
      relation:     "Staff",
      action:       "Check_In",
      selfieImage:  "staff-checkin",
      faceDetected: "true",
      attendanceMethod: "QR",
    }, { schoolId, centerId: student.centerId || centerId, actorUserId });

    const at = new Date(event.createdAt).toLocaleTimeString("en-IN", {
      hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
    });
    notif.notifyAsync(() => notif.fireForStudent(student.studentId, schoolId, {
      type:     notif.TYPES.CHILD_CHECKED_IN,
      childId:  student.studentId,
      ...text("checkedIn", { name: student.studentName, time: at }),
      deepLink: "/parent-attendance",
    }));

    res.json({
      success: true, action: "checkin", student: who,
      entry: { ...event, selfieImage: "<<stored>>" },
      message: `${student.studentName} checked in at ${at}.`,
    });
  } catch (e) {
    logErr("POST /api/attendance/qr-scan", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /api/qr/:studentId — generate QR code for one student
// ════════════════════════════════════════════════════════════════════
async function generateStudentQR(req, res) {
  try {
    const { studentId } = req.params;
    const student = await studentSvc.getOne(studentId);
    if (!student || !checkTenantAccess(req, student).allowed) {
      return res.status(404).json({ success: false, error: "Student not found." });
    }

    const payload    = makeQRPayload(studentId);
    const qrDataUrl  = await QRCode.toDataURL(payload, {
      width: 300, margin: 2,
      color: { dark: "#04114B", light: "#FFFFFF" },
      errorCorrectionLevel: "M",
    });

    res.json({
      success:     true,
      studentId:   student.studentId,
      studentName: student.studentName,
      class:       student.class,
      qrPayload:   payload,
      qrDataUrl,
    });
  } catch (e) {
    logErr("GET /api/qr/:studentId", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /api/qr/batch?class= — generate QR codes for all active students
// ════════════════════════════════════════════════════════════════════
async function generateBatchQR(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { class: cls } = req.query;

    let students = await studentSvc.getAll({
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });

    students = students.filter(s => (s.status || s.Status) === "Active");
    if (cls && cls !== "All") students = students.filter(s => (s.class || s.Class) === cls);

    const results = await Promise.all(
      students.map(async s => {
        const payload   = makeQRPayload(s.studentId || s.Student_ID);
        const qrDataUrl = await QRCode.toDataURL(payload, {
          width: 200, margin: 1,
          color: { dark: "#04114B", light: "#FFFFFF" },
          errorCorrectionLevel: "M",
        });
        return {
          id:    s.studentId || s.Student_ID,
          name:  s.studentName || s.Student_Name,
          class: s.class || s.Class,
          qrPayload: payload,
          qrDataUrl,
        };
      })
    );

    res.json({ success: true, count: results.length, students: results });
  } catch (e) {
    logErr("GET /api/qr/batch", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

module.exports = {
  getAttendance,
  markAttendance,
  getSummary,
  getInsideNow,
  getHistory,
  processQRScan,
  generateStudentQR,
  generateBatchQR,
};
