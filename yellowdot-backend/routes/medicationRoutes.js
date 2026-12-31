/**
 * medicationRoutes.js — Medication Log · staff API
 *
 *   GET  /api/medication/today?date=              — doses due that day, with outcomes
 *   GET  /api/medication/requests?status=         — the school's requests
 *   GET  /api/medication/requests/:id/prescription — the prescription photo
 *   POST /api/medication/doses                    — record a dose given / skipped
 *   POST /api/medication/doses/:doseId/undo       — withdraw today's record of a dose
 *   POST /api/medication/doses/:doseId/undo-now   — take back a dose recorded a moment ago
 *   POST /api/medication/requests/:id/cancel      — stop a request (admin tier)
 *
 * Parents ask for medicine through /api/parent/medication* in parentRoutes.js,
 * never through these routes.
 *
 * Every route needs a staff account holding the "medication" module. Recording
 * a dose is classroom work; stopping a parent's request is not, so cancel is
 * kept to the admin tier. A record made by mistake can be withdrawn the same
 * day by whoever recorded it, or by the admin tier.
 */

const express = require("express");
const router  = express.Router();
const svc     = require("../services/medicationService");
const medical = require("../services/studentMedicalService");
const notif   = require("../services/notificationService");
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { schoolToday } = require("../utils/schoolDate");
const { isBypassRole } = require("../config/permissionsBackend");
const { text } = require("../services/notificationText");

const CANCEL_ROLES = ["admin", "center_admin", "center_owner"];

router.use("/api/medication", authenticate, blockUnknown, staffOnly, authorizeRoute("medication"));

// Withdrawing someone else's dose record is an admin-tier decision.
const canUndoAny = req => CANCEL_ROLES.includes(req.user.role) || isBypassRole(req.user.role);

const actorOf = req => ({ userId: req.user.accountId || req.user.userId, name: req.user.name || "" });

function sendError(res, err, where) {
  if (err && err.name === "MedicationError") {
    return res.status(err.status).json({ error: err.message, code: err.code, ...(err.dose ? { dose: err.dose } : {}) });
  }
  console.error(`[${where}]`, err?.message);
  return res.status(500).json({ error: "Could not complete the medication request." });
}

function fmt12(time) {
  const [h, m] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

// { studentId: "penicillin" }. A failed read fails the page: a missing warning
// would look the same as a child with no allergy.
const allergiesOf = requests => medical.allergiesFor([...new Set(requests.map(r => r.studentId).filter(Boolean))]);

// The parent hears once the dose can no longer be taken back, and only if it still stands.
function tellDose(dose, request) {
  const given = dose.status === "given";
  setTimeout(() => notif.notifyAsync(async () => {
    if (!(await svc.isStillRecorded(dose.id, dose.recordedAt))) return;
    await notif.fireForStudent(request.studentId, request.schoolId, {
      type:     given ? notif.TYPES.MEDICATION_GIVEN : notif.TYPES.MEDICATION_SKIPPED,
      childId:  request.studentId,
      ...text(given ? "medGiven" : "medSkipped", {
        medicine: request.medicineName, name: request.studentName || "", dosage: request.dosage,
        time: fmt12(dose.time), note: dose.note, _variant: given && dose.note ? "note" : undefined,
      }),
      deepLink: "/parent-medication",
    });
  }), svc.undoWindow.ms).unref();
}

router.get("/api/medication/today", async (req, res) => {
  try {
    const date = req.query.date || schoolToday();
    const today = schoolToday();
    const me = actorOf(req).userId;
    const undoAny = canUndoAny(req);
    const rows = (await svc.dueOn(req.user.schoolId, date)).map(({ dose, ...row }) => {
      if (!dose) return { ...row, dose: null, canUndo: false };
      const { recordedBy, ...shown } = dose;
      return { ...row, dose: shown, canUndo: dose.date === today && (undoAny || recordedBy === me) };
    });
    res.json({ date, today, rows, allergies: await allergiesOf(rows.map(r => r.request)) });
  } catch (e) { sendError(res, e, "GET /api/medication/today"); }
});

router.get("/api/medication/requests", async (req, res) => {
  try {
    const status = ["active", "cancelled"].includes(req.query.status) ? req.query.status : undefined;
    const requests = await svc.listForSchool(req.user.schoolId, { status });
    const today = schoolToday();
    const current = requests.filter(r => r.status === "active" && r.endDate >= today);
    res.json({ requests, allergies: await allergiesOf(current) });
  } catch (e) { sendError(res, e, "GET /api/medication/requests"); }
});

router.get("/api/medication/requests/:id/prescription", async (req, res) => {
  try {
    const request = await svc.getRequest(req.params.id);
    if (!request || request.schoolId !== req.user.schoolId) return res.status(404).json({ error: "Request not found." });
    res.json({ photo: await svc.getPrescription(request.id) });
  } catch (e) { sendError(res, e, "GET /api/medication/requests/:id/prescription"); }
});

router.post("/api/medication/doses", async (req, res) => {
  try {
    const { requestId, date, time, status, note, givenAt } = req.body || {};
    const { dose, request } = await svc.recordDose(
      { requestId, date: date || schoolToday(), time, status, note, givenAt },
      { schoolId: req.user.schoolId, actor: actorOf(req) },
    );
    tellDose(dose, request);
    res.status(201).json({ dose });
  } catch (e) { sendError(res, e, "POST /api/medication/doses"); }
});

router.post("/api/medication/doses/:doseId/undo-now", async (req, res) => {
  try {
    const undone = await svc.undoJustNow(req.params.doseId, { schoolId: req.user.schoolId, actor: actorOf(req) });
    if (!undone) return res.status(409).json({ error: "It is too late to undo.", code: "TOO_LATE" });
    res.json({ undone });
  } catch (e) { sendError(res, e, "POST /api/medication/doses/:doseId/undo-now"); }
});

router.post("/api/medication/doses/:doseId/undo", async (req, res) => {
  try {
    const { undo, studentId, parentKnows } = await svc.undoDose(req.params.doseId, {
      schoolId:   req.user.schoolId,
      actor:      actorOf(req),
      reason:     req.body?.reason,
      canUndoAny: canUndoAny(req),
    });
    // Withdrawn before they heard of it: a correction would only puzzle them.
    if (parentKnows) notif.notifyAsync(() => notif.fireForStudent(studentId, req.user.schoolId, {
      type:     notif.TYPES.MEDICATION_CORRECTED,
      childId:  studentId,
      ...text("medCorrected", {
        medicine: undo.medicineName, time: fmt12(undo.time), reason: undo.reason,
        _variant: undo.previousStatus === "given" ? "given" : undefined,
      }),
      deepLink: "/parent-medication",
    }));
    res.json({ undo });
  } catch (e) { sendError(res, e, "POST /api/medication/doses/:doseId/undo"); }
});

router.post("/api/medication/requests/:id/cancel", authorize(...CANCEL_ROLES), async (req, res) => {
  try {
    const request = await svc.cancelRequest(req.params.id, {
      schoolId: req.user.schoolId, actor: actorOf(req), reason: req.body?.reason,
    });
    notif.notifyAsync(() => notif.fireForStudent(request.studentId, req.user.schoolId, {
      type:     notif.TYPES.MEDICATION_CANCELLED,
      childId:  request.studentId,
      ...text("medCancelled", { medicine: request.medicineName, name: request.studentName, reason: request.cancelReason, _variant: request.cancelReason ? "reason" : undefined }),
      deepLink: "/parent-medication",
    }));
    res.json({ request });
  } catch (e) { sendError(res, e, "POST /api/medication/requests/:id/cancel"); }
});

module.exports = router;
