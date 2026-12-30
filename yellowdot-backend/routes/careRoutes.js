/**
 * careRoutes.js — Care & Hygiene API
 *
 * Staff only. Correcting and removing entries also needs the role's "edit" tick,
 * unless the school lets everyone who can open the page do it (Settings).
 * See controllers/careController.js for each route.
 */

const express = require("express");
const router  = express.Router();
const ctrl    = require("../controllers/careController");
const { authenticate, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const { everyoneCanCorrectCare } = require("../services/schoolRulesService");

async function mayEdit(req, res, next) {
  const m = req.user.roleMatrix || {};
  if (isBypassRole(req.user.role) || m._bypass === true || m.care_hygiene?.edit === true) return next();
  try {
    if (m.care_hygiene?.view === true && await everyoneCanCorrectCare(req.user.schoolId)) return next();
  } catch (e) {
    console.error("[care mayEdit]", e.message);
    return res.status(500).json({ success: false, error: "Could not check who may change care entries." });
  }
  return res.status(403).json({ success: false, error: "Your role cannot change care entries.", code: "FORBIDDEN" });
}

// All care staff routes require auth + staff role
router.use("/api/care", authenticate, staffOnly);

router.post("/api/care",         ctrl.logCare);
router.post("/api/care/undo",    ctrl.undoCare);
router.get( "/api/care/present", ctrl.getPresent);
router.get( "/api/care/history", ctrl.getCareHistory);
router.get( "/api/care/summary", ctrl.getDailySummary);
router.patch( "/api/care/:logId", mayEdit, ctrl.updateCare);
router.delete("/api/care/:logId", mayEdit, ctrl.removeCare);

module.exports = router;
