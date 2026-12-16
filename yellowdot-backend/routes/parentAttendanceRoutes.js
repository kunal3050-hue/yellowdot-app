const express          = require("express");
const router           = express.Router();
const { authenticate, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const {
  validateGate,
  getParentAttendance,
  createParentAttendance,
  undoCheckIn,
} = require("../controllers/parentAttendanceController");

// Path-scoped: this router is mounted at app root via app.use(router), so a
// path-less router.use() would run for EVERY request (incl. /api/parent/*),
// causing redundant token verification. Scope to this router's own prefix.
router.use("/api/parent-attendance", authenticate, blockUnknown);

// Validate gate QR before starting workflow
router.get ("/api/parent-attendance/validate-gate", validateGate);

// Core CRUD
router.get ("/api/parent-attendance", getParentAttendance);   // ?date=&studentId=&gate=
router.post("/api/parent-attendance", createParentAttendance);
router.post("/api/parent-attendance/:entryId/undo", staffOnly, undoCheckIn);

module.exports = router;
