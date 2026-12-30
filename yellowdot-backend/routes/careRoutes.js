/**
 * careRoutes.js — Care & Hygiene API
 *
 * Staff only. Correcting and removing entries also needs the role's "edit" tick.
 * See controllers/careController.js for each route.
 */

const express = require("express");
const router  = express.Router();
const ctrl    = require("../controllers/careController");
const { authenticate, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");

function mayEdit(req, res, next) {
  const m = req.user.roleMatrix || {};
  if (isBypassRole(req.user.role) || m._bypass === true || m.care_hygiene?.edit === true) return next();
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
