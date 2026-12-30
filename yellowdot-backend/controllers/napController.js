/**
 * napController.js — Firestore-backed
 *
 * GET  /naps/active       — students asleep now, and recent naps nobody ended
 * GET  /naps/present      — ids of the students in school now
 * GET  /naps/history      — nap log (date / studentId filters)
 * GET  /naps/stats/today  — summary stats for a date
 * POST /naps/start        — start naps for one or more students
 * POST /naps/undo         — take back naps started a moment ago
 * POST /naps/wakeup       — end a nap
 */

const svc   = require("../services/napService");
const notif = require("../services/notificationService");
const { text } = require("../services/notificationText");
const schoolRules = require("../services/schoolRulesService");
const students   = require("../services/studentService");
const attendance = require("../services/attendanceService");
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

// Tell the family about a nap, unless the school keeps the nap log to itself.
function notifyNap(studentId, schoolId, payload) {
  notif.notifyAsync(async () => {
    if ((await schoolRules.getParentViews(schoolId)).naps) await notif.fireForStudent(studentId, schoolId, payload);
  });
}

function logErr(route, e) { console.error(`[${route}]`, e.message); }

function sendErr(res, route, e) {
  if (e instanceof svc.NapError) return res.status(e.status).json({ success: false, message: e.message, code: e.code });
  logErr(route, e);
  return res.status(500).json({ success: false, error: e.message });
}

// The parent hears once the nap can no longer be undone, and only if it still runs.
function tellNapStarted(nap) {
  setTimeout(() => notif.notifyAsync(async () => {
    if (!(await svc.isRunning(nap.napId))) return;
    notifyNap(nap.studentId, nap.schoolId, {
      type:     notif.TYPES.NAP_STARTED,
      childId:  nap.studentId,
      ...text("napStarted", { name: nap.studentName, time: nap.startTime }),
      deepLink: "/parent-daily-care",
    });
  }), svc.undoWindow.ms).unref();
}

// GET /naps/active?date=
async function getActiveNaps(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const naps = await svc.getActiveNaps(
      req.query.date || null,
      { schoolId, centerId: bypassCenter ? undefined : centerId }
    );
    res.json(naps);
  } catch (e) {
    logErr("GET /naps/active", e);
    res.status(500).json({ error: "Failed to fetch active naps.", details: e.message });
  }
}

// GET /naps/history?date=&studentId=&limit=
async function getNapHistory(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const { date, studentId, limit } = req.query;
    const naps = await svc.getNapHistory({
      date, studentId, limit,
      schoolId,
      centerId: bypassCenter ? undefined : centerId,
    });
    res.json(naps);
  } catch (e) {
    logErr("GET /naps/history", e);
    res.status(500).json({ error: "Failed to fetch nap history.", details: e.message });
  }
}

// GET /naps/stats/today?date=
async function getTodayStats(req, res) {
  try {
    const { schoolId, centerId } = resolveCtx(req);
    const bypassCenter = ["developer", "super_admin", "admin"].includes(req.user?.role);
    const stats = await svc.getTodayStats(
      req.query.date || null,
      { schoolId, centerId: bypassCenter ? undefined : centerId }
    );
    res.json({
      currentlySleeping:  stats.active,
      totalNapsToday:     stats.totalNaps,
      avgDurationMinutes: stats.avgMinutes,
      completedNaps:      stats.completed,
      totalMinutes:       stats.totalMinutes,
    });
  } catch (e) {
    logErr("GET /naps/stats/today", e);
    res.status(500).json({ error: "Failed to fetch stats.", details: e.message });
  }
}

// GET /naps/present
async function getPresent(req, res) {
  try {
    const { schoolId } = resolveCtx(req);
    const inside = await attendance.getStudentsInside(schoolToday(), { schoolId });
    res.json({ studentIds: inside.map(r => r.studentId) });
  } catch (e) {
    logErr("GET /naps/present", e);
    res.status(500).json({ error: "Failed to fetch who is in school." });
  }
}

// POST /naps/start  { studentIds: [], startTime? }
// An app opened before this release sends one student_id instead.
async function startNap(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const { studentIds, studentId, student_id, startTime } = req.body || {};
    const many = Array.isArray(studentIds);
    const ids  = [...new Set(many ? studentIds : [studentId || student_id])].filter(id => typeof id === "string" && id && !id.includes("/"));
    if (!ids.length || ids.length > MAX_CHILDREN) {
      return res.status(400).json({ success: false, message: "Choose the children who are asleep." });
    }

    const found = (await Promise.all(ids.map(id => students.getOne(id)))).filter(s => s && s.schoolId === schoolId);
    if (found.length !== ids.length) return res.status(404).json({ success: false, message: "Student not found." });

    const naps = (await Promise.all(found.map(s => svc.startNap({
      studentId: s.studentId, studentName: s.studentName, class: s.class,
      centerId: centerId || s.centerId || "", startTime, schoolId, actorUserId,
    })))).filter(Boolean);
    naps.forEach(tellNapStarted);

    if (!many) {
      const [nap] = naps;
      if (!nap) return res.status(409).json({ success: false, message: "This child is already asleep.", code: "ALREADY_ASLEEP" });
      return res.json({ success: true, message: `${nap.studentName}'s nap started.`, nap_id: nap.napId, napId: nap.napId, start_time: nap.startTime, nap });
    }
    res.json({ success: true, naps, alreadyAsleep: ids.length - naps.length });
  } catch (e) {
    sendErr(res, "POST /naps/start", e);
  }
}

// POST /naps/undo  { napIds: [] }
async function undoStart(req, res) {
  try {
    const { schoolId, actorUserId } = resolveCtx(req);
    const ids = [...new Set(Array.isArray(req.body?.napIds) ? req.body.napIds : [])].filter(id => typeof id === "string" && id && !id.includes("/"));
    if (!ids.length || ids.length > MAX_CHILDREN) return res.status(400).json({ success: false, message: "napIds is required." });
    const done = await Promise.all(ids.map(id => svc.undoStart(id, { schoolId, actorUserId })));
    if (!done.every(Boolean)) return res.status(409).json({ success: false, message: "It is too late to undo.", code: "TOO_LATE" });
    res.json({ success: true });
  } catch (e) {
    sendErr(res, "POST /naps/undo", e);
  }
}

// POST /naps/wakeup  { nap_id | napId, mood?, notes?, startTime?, endTime? }
async function wakeUp(req, res) {
  try {
    const { schoolId, actorUserId } = resolveCtx(req);
    const { mood = "", notes = "", startTime, endTime } = req.body || {};
    const napId = req.body?.napId || req.body?.nap_id;
    if (typeof napId !== "string" || !napId || napId.includes("/")) return res.status(400).json({ success: false, message: "napId is required." });

    const nap = await svc.wakeUp(napId, { schoolId, updatedBy: actorUserId, mood, notes, startTime, endTime });
    if (!nap) return res.status(404).json({ success: false, message: "Nap not found." });

    // Filling in a nap from an earlier day is for the record, not news.
    if (nap.date === schoolToday()) notifyNap(nap.studentId, nap.schoolId, {
      type:     notif.TYPES.NAP_ENDED,
      childId:  nap.studentId,
      ...text("napEnded", {
        name: nap.studentName || nap.studentId, from: nap.startTime, to: nap.endTime,
        minutes: nap.duration || undefined, _variant: nap.duration ? "duration" : undefined,
      }),
      deepLink: "/parent-daily-care",
    });

    res.json({
      success:          true,
      message:          "Nap completed.",
      end_time:         nap.endTime,
      duration_minutes: nap.duration,
      nap,
    });
  } catch (e) {
    sendErr(res, "POST /naps/wakeup", e);
  }
}

module.exports = { getActiveNaps, getNapHistory, getTodayStats, getPresent, startNap, undoStart, wakeUp };
