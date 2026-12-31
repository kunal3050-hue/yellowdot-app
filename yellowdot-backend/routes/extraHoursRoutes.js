/**
 * extraHoursRoutes.js — Daycare extra hours billing · staff API (desktop only)
 * ─────────────────────────────────────────────────────────────────────────────
 *   GET  /api/extra-hours/meta                     rule, classes to pick from, abilities
 *   PUT  /api/extra-hours/settings                 save the rule                          (edit)
 *   GET  /api/extra-hours/children                 daycare children and their hours
 *   PUT  /api/extra-hours/children/:studentId      { mode: "timing", start, end } | { mode: "total", minutes } | { reset: true }  (edit)
 *   GET  /api/extra-hours/charges                  ?from&to&status&studentId → rows + totals
 *   POST /api/extra-hours/charges/:id/approve      { amount?, note? }                     (approve)
 *   POST /api/extra-hours/charges/:id/waive        { note }                               (approve)
 *   POST /api/extra-hours/charges/:id/reopen                                              (approve)
 *   POST /api/extra-hours/charges/approve-many     { ids }                                (approve)
 *   POST /api/extra-hours/recalculate              { from, to }                           (edit)
 *   GET  /api/extra-hours/charges/export           ?from&to&status as CSV                 (export)
 *
 * Every route needs a staff account holding the "extra-hours" page
 * (extra_hours.view: admin, center_owner, center_admin). Each write checks its
 * action on the role's extra_hours module. Another school's charge is a 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc = require("../services/extraHoursService");
const { toCsv } = require("../services/reportCenterService");

const BASE = "/api/extra-hours";
router.use(BASE, authenticate, blockUnknown, staffOnly, authorizeRoute("extra-hours"));

const MODULE = "extra_hours";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;
const abilities = req => Object.fromEntries(["edit", "approve", "export"].map(a => [a, can(req, a)]));
const WORDS = { edit: "change the extra hours rule or a child's hours", approve: "approve or waive extra hours", export: "download extra hours" };

function need(req, action) {
  if (!can(req, action)) throw new svc.ExtraHoursError(`Your role cannot ${WORDS[action]}.`, 403, "FORBIDDEN");
}
const schoolOf = req => req.user.schoolId;
const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    if (e && e.name === "ExtraHoursError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the extra hours request." });
  }
};

async function classNames(schoolId) {
  try {
    return (await require("../services/classService").listActive(schoolId)).map(c => c.name);
  } catch { return []; }
}

router.get(`${BASE}/meta`, handle("GET extra-hours/meta", async req => ({
  settings: await svc.getSettings(schoolOf(req)),
  classes: await classNames(schoolOf(req)),
  statuses: svc.STATUSES,
  abilities: abilities(req),
})));

router.put(`${BASE}/settings`, handle("PUT extra-hours/settings", async req => {
  need(req, "edit");
  return { settings: await svc.saveSettings(schoolOf(req), req.body || {}, actorOf(req)) };
}));

router.get(`${BASE}/children`, handle("GET extra-hours/children", async req => ({
  children: await svc.listChildren(schoolOf(req)),
})));

router.put(`${BASE}/children/:studentId`, handle("PUT extra-hours/child", async req => {
  need(req, "edit");
  return svc.setChildHours(schoolOf(req), req.params.studentId, req.body || {}, actorOf(req));
}));

const filters = req => ({
  from: req.query.from || undefined, to: req.query.to || undefined,
  status: req.query.status || undefined, studentId: req.query.studentId || undefined,
});

// Before /charges/:id so "export" is never read as an id.
router.get(`${BASE}/charges/export`, handle("GET extra-hours/export", async (req, res) => {
  need(req, "export");
  const rows = (await svc.listCharges(schoolOf(req), filters(req))).map(r => ({
    ...r, setBy: r.hoursMode === "total" ? "Total hours" : "Timing", hoursADay: Math.round(r.scheduledMinutes / 0.6) / 100,
  }));
  const csv = toCsv(rows, [
    ["date", "Date"], ["studentName", "Child"], ["class", "Class"],
    ["setBy", "Hours set by"], ["scheduledStart", "Hours from"], ["scheduledEnd", "Hours to"], ["hoursADay", "Hours a day"],
    ["inTime", "Checked in"], ["outTime", "Checked out"],
    ["extraMinutes", "Extra (min)"], ["blocks", "Blocks"], ["computedAmount", "Computed"],
    ["amount", "Charged"], ["status", "Status"], ["invoiceNumber", "Invoice"], ["reviewNote", "Note"],
  ]);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="extra-hours-${req.query.from || "all"}-${req.query.to || ""}.csv"`);
  res.send(csv);
}));

router.get(`${BASE}/charges`, handle("GET extra-hours/charges", async req => {
  const rows = await svc.listCharges(schoolOf(req), filters(req));
  return { rows, summary: svc.summarise(rows) };
}));

router.post(`${BASE}/charges/approve-many`, handle("POST extra-hours/approve-many", async req => {
  need(req, "approve");
  return svc.approveMany(schoolOf(req), req.body?.ids, actorOf(req));
}));

for (const action of ["approve", "waive", "reopen"]) {
  router.post(`${BASE}/charges/:id/${action}`, handle(`POST extra-hours/${action}`, async req => {
    need(req, "approve");
    return { charge: await svc.review(schoolOf(req), req.params.id, action, req.body || {}, actorOf(req)) };
  }));
}

router.post(`${BASE}/recalculate`, handle("POST extra-hours/recalculate", async req => {
  need(req, "edit");
  const r = await svc.scanRange(schoolOf(req), req.body?.from, req.body?.to);
  svc.notifyNew(schoolOf(req), r.created);
  return { days: r.days, created: r.created.length, updated: r.updated, cleared: r.cleared };
}));

module.exports = router;
