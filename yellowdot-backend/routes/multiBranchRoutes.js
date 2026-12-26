/**
 * multiBranchRoutes.js — Multi-branch dashboard (owners, desktop only)
 * ─────────────────────────────────────────────────────────────────────
 *   GET    /api/multi-branch?month=YYYY-MM         — every centre this owner runs, side by side
 *   GET    /api/multi-branch/export?month=YYYY-MM  — the same as CSV                       (export)
 *
 *   Platform console (super_admin / developer only):
 *   GET    /api/centre-groups                      — every group
 *   POST   /api/centre-groups                      — { name, schoolIds[], ownerEmails[] }
 *   PUT    /api/centre-groups/:id                  — replace name, schools, owners
 *   DELETE /api/centre-groups/:id
 *
 * The dashboard needs the "multi-branch" page (multi_branch.view: center_owner).
 * It reads other schools ONLY through centreGroupService.schoolsFor — a group
 * the platform made that names both the caller's email and the school they are
 * signed in to. With no group it shows the caller's own centre alone. Nothing
 * here writes school data.
 *
 * "Desktop only" is the frontend's call; the API is the same for any caller.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const groups = require("../services/centreGroupService");
const svc    = require("../services/multiBranchService");
const { toCsv } = require("../services/reportCenterService");

router.use("/api/multi-branch", authenticate, blockUnknown, staffOnly, authorizeRoute("multi-branch"));
router.use("/api/centre-groups", authenticate, authorize("super_admin", "developer"));

const MODULE = "multi_branch";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;
const str = v => (typeof v === "string" ? v : undefined);
const actorOf = req => req.user.accountId || req.user.userId || "system";

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    if (e && (e.name === "MultiBranchError" || e.name === "CentreGroupError")) {
      return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    }
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ success: false, error: "Could not complete the request. Please try again." });
  }
};

// ── Dashboard ────────────────────────────────────────────────────────────────

router.get("/api/multi-branch/export", handle("GET multi-branch/export", async (req, res) => {
  if (!can(req, "export")) {
    return res.status(403).json({ success: false, error: "Your role cannot download this dashboard.", code: "FORBIDDEN" });
  }
  const { schoolIds } = await groups.schoolsFor(req.user);
  const d = await svc.dashboard(schoolIds, { month: str(req.query.month) });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="centres-${d.month}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(toCsv(svc.csvRows(d), svc.CSV_COLS));
}));

router.get("/api/multi-branch", handle("GET multi-branch", async req => {
  const { schoolIds, groups: linked } = await groups.schoolsFor(req.user);
  const d = await svc.dashboard(schoolIds, { month: str(req.query.month) });
  return { success: true, ...d, home: req.user.schoolId, groups: linked, can: { export: can(req, "export") } };
}));

// ── Platform console: centre groups ─────────────────────────────────────────

router.get("/api/centre-groups", handle("GET centre-groups", async () => ({
  success: true, groups: await groups.list(),
})));

router.post("/api/centre-groups", handle("POST centre-groups", async (req, res) => {
  const group = await groups.create(req.body || {}, { actorId: actorOf(req) });
  res.status(201);
  return { success: true, group };
}));

router.put("/api/centre-groups/:id", handle("PUT centre-groups", async req => ({
  success: true, group: await groups.update(req.params.id, req.body || {}, { actorId: actorOf(req) }),
})));

router.delete("/api/centre-groups/:id", handle("DELETE centre-groups", async req => ({
  success: true, ...(await groups.remove(req.params.id)),
})));

module.exports = router;
