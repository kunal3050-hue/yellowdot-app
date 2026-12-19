/**
 * medicationRoutes.js — Medication Log · staff API
 *
 *   GET  /api/medication/today?date=              — doses due that day, with outcomes
 *   GET  /api/medication/requests?status=         — the school's requests
 *   GET  /api/medication/requests/:id/prescription — the prescription photo
 *   POST /api/medication/doses                    — record a dose given / skipped
 *   POST /api/medication/requests/:id/cancel      — stop a request (admin tier)
 *
 * Parents ask for medicine through /api/parent/medication* in parentRoutes.js,
 * never through these routes.
 *
 * Every route needs a staff account holding the "medication" module. Recording
 * a dose is classroom work; stopping a parent's request is not, so cancel is
 * kept to the admin tier.
 */

const express = require("express");
const router  = express.Router();
const svc     = require("../services/medicationService");
const notif   = require("../services/notificationService");
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { schoolToday } = require("../utils/schoolDate");

const CANCEL_ROLES = ["admin", "center_admin", "center_owner"];

router.use("/api/medication", authenticate, blockUnknown, staffOnly, authorizeRoute("medication"));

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

router.get("/api/medication/today", async (req, res) => {
  try {
    const date = req.query.date || schoolToday();
    const rows = await svc.dueOn(req.user.schoolId, date);
    res.json({ date, today: schoolToday(), rows });
  } catch (e) { sendError(res, e, "GET /api/medication/today"); }
});

router.get("/api/medication/requests", async (req, res) => {
  try {
    const status = ["active", "cancelled"].includes(req.query.status) ? req.query.status : undefined;
    const requests = await svc.listForSchool(req.user.schoolId, { status });
    res.json({ requests });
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
    const { requestId, date, time, status, note } = req.body || {};
    const { dose, request } = await svc.recordDose(
      { requestId, date: date || schoolToday(), time, status, note },
      { schoolId: req.user.schoolId, actor: actorOf(req) },
    );

    const given = dose.status === "given";
    notif.notifyAsync(() => notif.fireForStudent(request.studentId, req.user.schoolId, {
      type:     given ? notif.TYPES.MEDICATION_GIVEN : notif.TYPES.MEDICATION_SKIPPED,
      childId:  request.studentId,
      title:    given
        ? `💊 ${request.medicineName} given to ${request.studentName || "your child"}`
        : `💊 ${request.medicineName} not given`,
      message:  given
        ? `${request.dosage} at ${fmt12(dose.time)} dose${dose.note ? ` · ${dose.note}` : ""}.`
        : `The ${fmt12(dose.time)} dose was not given: ${dose.note}`,
      deepLink: "/parent-medication",
    }));

    res.status(201).json({ dose });
  } catch (e) { sendError(res, e, "POST /api/medication/doses"); }
});

router.post("/api/medication/requests/:id/cancel", authorize(...CANCEL_ROLES), async (req, res) => {
  try {
    const request = await svc.cancelRequest(req.params.id, {
      schoolId: req.user.schoolId, actor: actorOf(req), reason: req.body?.reason,
    });
    notif.notifyAsync(() => notif.fireForStudent(request.studentId, req.user.schoolId, {
      type:     notif.TYPES.MEDICATION_CANCELLED,
      childId:  request.studentId,
      title:    `💊 ${request.medicineName} stopped by the school`,
      message:  request.cancelReason || "No more doses will be given from this request.",
      deepLink: "/parent-medication",
    }));
    res.json({ request });
  } catch (e) { sendError(res, e, "POST /api/medication/requests/:id/cancel"); }
});

module.exports = router;
