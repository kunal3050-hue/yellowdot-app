/**
 * leaveController.js — HTTP handlers for Leave Management
 */

const svc       = require("../services/leaveService");
const staffSvc  = require("../services/staffService");
const staffNotif = require("../services/staffNotificationService");
const { checkTenantAccess } = require("../middleware/tenantRecordAccess");
const { isBypassRole } = require("../config/permissionsBackend");

// ── Who may see whose leave ────────────────────────────────────────
//
// staff-leave is the self-service key (my balances, apply, my requests) and
// every built-in staff role holds it. The reads below used to return the
// whole school to anyone with it — every request with its reason, every
// balance, the calendar and reports — and anyone could file or cancel a
// request in a colleague's name. Approvers (staff-leave-approve) still see
// and act on everyone; everyone else is pinned to their own staff record.

function _managesLeave(req) {
  if (isBypassRole(req.user?.role)) return true;
  const perms = req.user?.permissions || [];
  return perms.includes("*") || perms.includes("staff-leave-approve");
}

/** { manager: true } | { manager: false, staffId } | null (no staff record). */
async function _scope(req) {
  if (_managesLeave(req)) return { manager: true };
  const own = await staffSvc.getForUser(req.user, _ctx(req).schoolId);
  return own ? { manager: false, staffId: own.staffId } : null;
}

const _noStaff = res => res.status(404).json({ success: false, error: "No staff record linked to your login." });

function _ctx(req) {
  return {
    schoolId:    req.user?.schoolId || process.env.SCHOOL_ID || "yd-main",
    tenantId:    req.user?.schoolId || process.env.SCHOOL_ID || "yd-main",
    centerId:    req.query?.centerId || req.user?.centerId || "",
    actorUserId: req.user?.userId   || "system",
    actorName:   req.user?.name     || req.user?.email || "Staff",
  };
}

function _err(res, route, err) {
  let code = 500;
  if (err.code === "VALIDATION") code = 400;
  if (err.code === "DUPLICATE")  code = 409;
  if (err.code === "IN_USE")     code = 409;
  console.error(`[${route}]`, err.message);
  res.status(code).json({ success: false, error: err.message || "Server error." });
}

// ── Types ────────────────────────────────────────────────────────

async function listTypes(req, res) {
  try {
    const { schoolId, tenantId } = _ctx(req);
    const rows = await svc.listTypes({ schoolId, tenantId, active: req.query.active });
    res.json({ success: true, leaveTypes: rows });
  } catch (err) { _err(res, "GET /api/leave-types", err); }
}

async function createType(req, res) {
  try {
    const { schoolId, tenantId, actorUserId } = _ctx(req);
    const t = await svc.createType(req.body, { schoolId, tenantId, actorUserId });
    res.status(201).json({ success: true, leaveType: t });
  } catch (err) { _err(res, "POST /api/leave-types", err); }
}

async function updateType(req, res) {
  try {
    const existing = await svc.getType(req.params.id);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Leave type not found." });
    }
    const { actorUserId } = _ctx(req);
    const t = await svc.updateType(req.params.id, req.body, { actorUserId });
    if (!t) return res.status(404).json({ success: false, error: "Leave type not found." });
    res.json({ success: true, leaveType: t });
  } catch (err) { _err(res, "PUT /api/leave-types/:id", err); }
}

async function removeType(req, res) {
  try {
    const existing = await svc.getType(req.params.id);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Leave type not found." });
    }
    const ok = await svc.removeType(req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: "Leave type not found." });
    res.json({ success: true });
  } catch (err) { _err(res, "DELETE /api/leave-types/:id", err); }
}

// ── Balances ─────────────────────────────────────────────────────

async function listBalances(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const year = req.query.year || new Date().getFullYear();
    let staffId = req.params.staffId || req.query.staffId;
    const scope = await _scope(req);
    if (!scope) return _noStaff(res);
    if (!scope.manager) {
      if (staffId && staffId !== scope.staffId) return res.status(404).json({ success: false, error: "Not found." });
      staffId = scope.staffId;
    }
    if (!staffId) return res.status(400).json({ success: false, error: "staffId required." });
    const rows = await svc.getBalancesForStaff({ schoolId, staffId, year });
    res.json({ success: true, balances: rows });
  } catch (err) { _err(res, "GET /api/leave-balances", err); }
}

async function myBalances(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const staff = await staffSvc.getForUser(req.user, schoolId);
    if (!staff) return res.status(404).json({ success: false, error: "No staff record linked to your login." });
    const year = req.query.year || new Date().getFullYear();
    const rows = await svc.getBalancesForStaff({ schoolId, staffId: staff.staffId, year });
    res.json({ success: true, balances: rows, staff });
  } catch (err) { _err(res, "GET /api/leave-balances/me", err); }
}

// ── Requests ─────────────────────────────────────────────────────

async function listRequests(req, res) {
  try {
    const { schoolId, centerId } = _ctx(req);
    const { status, fromDate, toDate, includeDeleted } = req.query;
    const scope = await _scope(req);
    if (!scope) return _noStaff(res);
    // A non-approver's own requests, whatever staffId they ask for.
    const staffId = scope.manager ? req.query.staffId : scope.staffId;
    const rows = await svc.listRequests({
      schoolId, centerId: scope.manager ? centerId : "", staffId, status, fromDate, toDate,
      includeDeleted: scope.manager ? includeDeleted : undefined,
    });
    res.json({ success: true, requests: rows });
  } catch (err) { _err(res, "GET /api/leave-requests", err); }
}

async function getRequest(req, res) {
  try {
    const r = await svc.getRequest(req.params.id);
    if (!r || !checkTenantAccess(req, r).allowed) return res.status(404).json({ success: false, error: "Leave request not found." });
    const scope = await _scope(req);
    if (!scope || (!scope.manager && r.staffId !== scope.staffId)) {
      return res.status(404).json({ success: false, error: "Leave request not found." });
    }
    res.json({ success: true, request: r });
  } catch (err) { _err(res, "GET /api/leave-requests/:id", err); }
}

async function createRequest(req, res) {
  try {
    const ctx = _ctx(req);
    let staffId = req.body?.staffId;
    // Only approvers may file for someone else; everyone else files for themselves.
    if (!_managesLeave(req)) staffId = "";
    // Self-apply support: if no staffId provided, look up via linked user
    if (!staffId) {
      const staff = await staffSvc.getForUser(req.user, ctx.schoolId);
      if (!staff) return res.status(400).json({ success: false, error: "staffId is required (or link this user to a staff record)." });
      staffId = staff.staffId;
    }
    const r = await svc.createRequest({ ...req.body, staffId }, ctx);
    staffNotif.leaveRequested(r, { actor: req.user });
    res.status(201).json({ success: true, request: r });
  } catch (err) { _err(res, "POST /api/leave-requests", err); }
}

async function approveRequest(req, res) {
  try {
    const existing = await svc.getRequest(req.params.id);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Leave request not found." });
    }
    const ctx = _ctx(req);
    const r = await svc.decideRequest(req.params.id, {
      decision: "approved",
      comment:  req.body?.comment || "",
      approverId: ctx.actorUserId,
      approverName: ctx.actorName,
    });
    if (!r) return res.status(404).json({ success: false, error: "Leave request not found." });
    staffNotif.leaveDecided(r, { actor: req.user });
    res.json({ success: true, request: r });
  } catch (err) { _err(res, "POST /api/leave-requests/:id/approve", err); }
}

async function rejectRequest(req, res) {
  try {
    const existing = await svc.getRequest(req.params.id);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Leave request not found." });
    }
    const ctx = _ctx(req);
    const r = await svc.decideRequest(req.params.id, {
      decision: "rejected",
      comment:  req.body?.comment || "",
      approverId: ctx.actorUserId,
      approverName: ctx.actorName,
    });
    if (!r) return res.status(404).json({ success: false, error: "Leave request not found." });
    staffNotif.leaveDecided(r, { actor: req.user });
    res.json({ success: true, request: r });
  } catch (err) { _err(res, "POST /api/leave-requests/:id/reject", err); }
}

async function cancelRequest(req, res) {
  try {
    const existing = await svc.getRequest(req.params.id);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Leave request not found." });
    }
    const scope = await _scope(req);
    if (!scope || (!scope.manager && existing.staffId !== scope.staffId)) {
      return res.status(404).json({ success: false, error: "Leave request not found." });
    }
    const ctx = _ctx(req);
    const r = await svc.cancelRequest(req.params.id, { actorUserId: ctx.actorUserId });
    if (!r) return res.status(404).json({ success: false, error: "Leave request not found." });
    staffNotif.leaveDecided(r, { actor: req.user });
    res.json({ success: true, request: r });
  } catch (err) { _err(res, "POST /api/leave-requests/:id/cancel", err); }
}

async function removeRequest(req, res) {
  try {
    const existing = await svc.getRequest(req.params.id);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Leave request not found." });
    }
    const ctx = _ctx(req);
    const ok = await svc.removeRequest(req.params.id, { actorUserId: ctx.actorUserId });
    if (!ok) return res.status(404).json({ success: false, error: "Leave request not found." });
    res.json({ success: true });
  } catch (err) { _err(res, "DELETE /api/leave-requests/:id", err); }
}

// ── Aggregates ───────────────────────────────────────────────────

async function calendar(req, res) {
  try {
    const { schoolId, centerId } = _ctx(req);
    const { fromDate, toDate } = req.query;
    const data = await svc.calendarFeed({ schoolId, centerId, fromDate, toDate });
    res.json({ success: true, ...data });
  } catch (err) { _err(res, "GET /api/leave-calendar", err); }
}

async function dashboard(req, res) {
  try {
    const { schoolId, centerId } = _ctx(req);
    const scope = await _scope(req);
    if (!scope) return _noStaff(res);
    const data = scope.manager
      ? await svc.dashboard({ schoolId, centerId })
      : await svc.dashboard({ schoolId, staffId: scope.staffId });
    res.json({ success: true, ...data });
  } catch (err) { _err(res, "GET /api/leave-dashboard", err); }
}

async function report(req, res) {
  try {
    const { schoolId, centerId } = _ctx(req);
    const data = await svc.leaveReport({ schoolId, centerId, year: req.query.year });
    res.json({ success: true, ...data });
  } catch (err) { _err(res, "GET /api/leave-reports", err); }
}

module.exports = {
  listTypes, createType, updateType, removeType,
  listBalances, myBalances,
  listRequests, getRequest, createRequest,
  approveRequest, rejectRequest, cancelRequest, removeRequest,
  calendar, dashboard, report,
};
