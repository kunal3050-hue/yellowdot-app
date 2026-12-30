/**
 * careController.js — Care & Hygiene
 *
 * POST   /api/care          — log the same thing for one or more children
 * POST   /api/care/undo     — take back entries made a moment ago
 * PATCH  /api/care/:logId   — correct an entry
 * DELETE /api/care/:logId   — remove an entry
 * GET    /api/care/present  — ids of the students in school now, and whether everyone may correct entries
 * GET    /api/care/history  — child-wise / classroom history
 * GET    /api/care/summary  — daily summary by type + student
 */

const svc   = require("../services/careService");
const notif = require("../services/notificationService");
const { text } = require("../services/notificationText");
const students   = require("../services/studentService");
const attendance = require("../services/attendanceService");
const { everyoneCanCorrectCare } = require("../services/schoolRulesService");
const { schoolToday } = require("../utils/schoolDate");

const MAX_CHILDREN = 100;

const DEFAULT_SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

function resolveCtx(req) {
  return {
    schoolId:    req.user?.schoolId  || DEFAULT_SCHOOL_ID,
    centerId:    req.user?.centerId  || "",
    actorUserId: req.user?.userId    || "system",
  };
}

function logErr(route, e) { console.error(`[${route}]`, e.message); }

function sendErr(res, route, e) {
  if (e instanceof svc.CareError) return res.status(e.status).json({ success: false, error: e.message, code: e.code });
  logErr(route, e);
  return res.status(500).json({ success: false, error: e.message });
}

const idList = list => [...new Set(Array.isArray(list) ? list : [])].filter(id => typeof id === "string" && id && !id.includes("/"));

// The parent hears once the entry can no longer be undone, as it reads by then.
function tellParent({ logId }) {
  setTimeout(() => notif.notifyAsync(async () => {
    const entry = await svc.getEntry(logId);
    if (!entry) return;
    await notif.fireForStudent(entry.studentId, entry.schoolId, {
      type:     notif.TYPES.CARE_LOGGED,
      childId:  entry.studentId,
      ...text(entry.type === "Water Refilled" ? "careWater" : "careLogged", {
        name: entry.studentName || entry.studentId, care: entry.type, emoji: svc.CARE_EMOJI[entry.type],
        note: entry.notes, _variant: entry.notes ? "note" : undefined,
      }),
      deepLink: "/parent-care",
    });
  }), svc.undoWindow.ms).unref();
}

// POST /api/care  { studentIds: [], type, notes?, loggedAt? }
// An app opened before this release sends one studentId instead.
async function logCare(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const { studentIds, studentId, type, notes, loggedAt } = req.body || {};
    const ids = idList(Array.isArray(studentIds) ? studentIds : [studentId]);
    if (!ids.length || ids.length > MAX_CHILDREN) {
      return res.status(400).json({ success: false, error: "Choose the children first." });
    }
    const children = (await Promise.all(ids.map(id => students.getOne(id)))).filter(s => s && s.schoolId === schoolId);
    if (children.length !== ids.length) return res.status(404).json({ success: false, error: "Student not found." });

    const entries = await svc.logCare({
      children, type, notes, loggedAt, centerId, schoolId,
      loggedBy: actorUserId, loggedByName: req.user?.name || "",
    });
    entries.forEach(tellParent);
    res.json({ success: true, message: "Care event logged.", entries, entry: entries[0] });
  } catch (e) {
    sendErr(res, "POST /api/care", e);
  }
}

// POST /api/care/undo  { logIds: [] }
async function undoCare(req, res) {
  try {
    const { schoolId, actorUserId } = resolveCtx(req);
    const ids = idList(req.body?.logIds);
    if (!ids.length || ids.length > MAX_CHILDREN) return res.status(400).json({ success: false, error: "logIds is required." });
    if (!(await svc.undoCare(ids, { schoolId, actorUserId }))) {
      return res.status(409).json({ success: false, error: "It is too late to undo.", code: "TOO_LATE" });
    }
    res.json({ success: true });
  } catch (e) {
    sendErr(res, "POST /api/care/undo", e);
  }
}

// PATCH /api/care/:logId  { type?, notes?, loggedAt? }
async function updateCare(req, res) {
  try {
    const { schoolId, actorUserId } = resolveCtx(req);
    const { type, notes, loggedAt } = req.body || {};
    const entry = await svc.updateCare(req.params.logId, { type, notes, loggedAt }, { schoolId, updatedBy: actorUserId });
    if (!entry) return res.status(404).json({ success: false, error: "Entry not found.", code: "NOT_FOUND" });
    res.json({ success: true, entry });
  } catch (e) {
    sendErr(res, "PATCH /api/care/:logId", e);
  }
}

// DELETE /api/care/:logId
async function removeCare(req, res) {
  try {
    const { schoolId } = resolveCtx(req);
    if (!(await svc.removeCare(req.params.logId, { schoolId }))) {
      return res.status(404).json({ success: false, error: "Entry not found.", code: "NOT_FOUND" });
    }
    res.json({ success: true });
  } catch (e) {
    sendErr(res, "DELETE /api/care/:logId", e);
  }
}

// GET /api/care/present
async function getPresent(req, res) {
  try {
    const { schoolId } = resolveCtx(req);
    const [inside, everyoneCanCorrect] = await Promise.all([
      attendance.getStudentsInside(schoolToday(), { schoolId }),
      everyoneCanCorrectCare(schoolId),
    ]);
    res.json({ studentIds: inside.map(r => r.studentId), everyoneCanCorrect });
  } catch (e) {
    sendErr(res, "GET /api/care/present", e);
  }
}

// GET /api/care/history?studentId=&date=&from=&to=&type=&limit=
async function getCareHistory(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { studentId, date, from, to, type, limit } = req.query;

    const records = await svc.getCareHistory({
      studentId, date, from, to, type, limit,
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });

    res.json({ success: true, count: records.length, records });
  } catch (e) {
    logErr("GET /api/care/history", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// GET /api/care/summary?date=
async function getDailySummary(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { date } = req.query;

    const summary = await svc.getDailySummary({
      date,
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });

    res.json({ success: true, summary });
  } catch (e) {
    logErr("GET /api/care/summary", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

module.exports = { logCare, undoCare, updateCare, removeCare, getPresent, getCareHistory, getDailySummary };
