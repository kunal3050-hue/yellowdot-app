/**
 * foodConsumptionController.js — Firestore-backed
 *
 * GET  /api/food-consumption?date=&class=  — read entries with filters
 * GET  /api/food-consumption/allergies     — { studentId: allergy text } for the serving list
 * GET  /api/food-consumption/present?date= — ids of the children who came that day
 * POST /api/food-consumption               — upsert a consumption entry
 * PUT  /api/food-consumption               — alias for POST (same upsert)
 * DELETE /api/food-consumption?date=&studentId=&mealType= — clear one entry
 */

const svc   = require("../services/foodConsumptionService");
const studentSvc = require("../services/studentService");
const medicalSvc = require("../services/studentMedicalService");
const attendance = require("../services/attendanceService");
const { schoolToday } = require("../utils/schoolDate");
const notif = require("../services/notificationService");
const { text } = require("../services/notificationText");

const DEFAULT_SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

function resolveCtx(req) {
  return {
    schoolId:    req.user?.schoolId  || DEFAULT_SCHOOL_ID,
    centerId:    req.user?.centerId  || "",
    actorUserId: req.user?.userId    || "system",
  };
}

/** The centre a caller is held to; undefined for roles that span centres. */
function centreScope(req) {
  const spansCentres = ["developer", "super_admin", "admin"].includes(req.user?.role);
  return spansCentres ? undefined : resolveCtx(req).centerId;
}

function logErr(route, e) { console.error(`[${route}]`, e.message); }

// ── GET /api/food-consumption ─────────────────────────────────────

async function getConsumption(req, res) {
  try {
    const { schoolId } = resolveCtx(req);
    const { date, class: cls, studentId } = req.query;
    const entries = await svc.getConsumption({
      date, class: cls, studentId,
      schoolId,
      centerId: centreScope(req),
    });
    res.json(entries);
  } catch (e) {
    logErr("GET /api/food-consumption", e);
    res.status(500).json({ error: "Failed to fetch consumption data.", details: e.message });
  }
}

// ── GET /api/food-consumption/allergies ───────────────────────────

async function getAllergies(req, res) {
  try {
    const { schoolId } = resolveCtx(req);
    const students = await studentSvc.getAll({ schoolId, centerId: centreScope(req) });
    const allergies = await medicalSvc.allergiesFor(students.map(s => s.studentId));
    res.json({ success: true, allergies });
  } catch (e) {
    logErr("GET /api/food-consumption/allergies", e);
    res.status(500).json({ success: false, error: "Could not load allergies." });
  }
}

// ── GET /api/food-consumption/present?date= ───────────────────────
// Everyone who came, not only those still here: breakfast is often written up
// after a child has gone home, and past days can be corrected.

async function getPresent(req, res) {
  try {
    const { schoolId } = resolveCtx(req);
    const { entries } = await attendance.getAttendance({ date: String(req.query.date || schoolToday()), schoolId });
    const came = entries.filter(r => ["Present", "Late"].includes(r.status));
    res.json({ studentIds: came.map(r => r.studentId) });
  } catch (e) {
    logErr("GET /api/food-consumption/present", e);
    res.status(500).json({ success: false, error: "Could not load who came to school." });
  }
}

// The parent hears once staff have had time to undo, and only what is still
// recorded then. A later save of the same entry has its own timer.
function tellParentLater(saved) {
  setTimeout(() => notif.notifyAsync(async () => {
    const entry = await svc.currentEntry(saved.entryId);
    if (!entry || entry.updatedAt !== saved.updatedAt) return;
    const amount = Number(entry.quantity) > 0 ? `${entry.quantity}${entry.unit ? " " + entry.unit : ""}` : "";
    const told   = `${entry.status} ${amount}`.trim();
    if (told === entry.told) return;   // changed and changed back
    const name = entry.studentName || entry.studentId;
    const meal = entry.mealType || "Meal";
    await notif.fireForStudent(entry.studentId, entry.schoolId, {
      type:     notif.TYPES.FOOD_CONSUMPTION,
      childId:  entry.studentId,
      ...(entry.status === "Ate" && amount
        ? text("mealAmount", { name, meal, amount })
        : text("mealStatus", { name, meal, status: entry.status })),
      deepLink: "/parent-daily-care",
    });
    await svc.markTold(entry.entryId, told);
  }), svc.tellAfter.ms).unref();
}

// ── POST /api/food-consumption ────────────────────────────────────
// Body: { date, student_id|studentId, student_name|studentName, class,
//         meal_type|mealType, food_item|foodItem, quantity, unit,
//         status, notes, updated_by|updatedBy }

async function saveConsumption(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const b = req.body || {};

    const date      = b.date;
    const studentId = b.studentId   || b.student_id;
    const mealType  = b.mealType    || b.meal_type;

    console.log(`[food-consumption POST] date=${date} studentId=${studentId} mealType=${mealType} qty=${b.quantity}`);

    if (!date || !studentId || !mealType) {
      console.warn("[food-consumption POST] Missing required fields:", { date, studentId, mealType });
      return res.status(400).json({
        success: false,
        message: "date, studentId (or student_id) and mealType (or meal_type) are required.",
      });
    }

    const qty            = b.quantity ?? 0;
    const resolvedStatus = b.status || (Number(qty) > 0 ? "Ate" : "Didn't Eat");

    const entry = await svc.upsertConsumption(
      {
        date,
        studentId,
        studentName: b.studentName  || b.student_name  || "",
        class:       b.class        || b.student_class  || "",
        mealType,
        foodItem:    b.foodItem     || b.food_item      || "",
        quantity:    String(qty),
        unit:        b.unit         || "",
        status:      resolvedStatus,
        notes:       b.notes        || "",
        updatedBy:   b.updatedBy    || b.updated_by     || actorUserId,
      },
      { schoolId, centerId, actorUserId }
    );

    tellParentLater(entry);

    res.json({ success: true, message: "Consumption saved.", entryId: entry.entryId, entry });
  } catch (e) {
    logErr("POST /api/food-consumption", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// PUT is the same upsert
const updateConsumption = saveConsumption;

// ── DELETE /api/food-consumption ──────────────────────────────────

async function clearConsumption(req, res) {
  try {
    const { schoolId, actorUserId } = resolveCtx(req);
    const { date, studentId, mealType } = req.query;
    if (![date, studentId, mealType].every(v => typeof v === "string" && v)) {
      return res.status(400).json({ success: false, message: "date, studentId and mealType are required." });
    }
    const cleared = await svc.clearConsumption({ date, studentId, mealType, schoolId, centerId: centreScope(req) });
    console.log(`[food-consumption DELETE] ${date} ${studentId} ${mealType} cleared=${cleared} by=${actorUserId}`);
    res.json({ success: true, cleared });
  } catch (e) {
    logErr("DELETE /api/food-consumption", e);
    res.status(500).json({ success: false, message: "Could not clear this entry." });
  }
}

module.exports = { getConsumption, getAllergies, getPresent, saveConsumption, updateConsumption, clearConsumption };
