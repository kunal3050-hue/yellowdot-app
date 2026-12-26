/**
 * payrollRoutes.js — Payroll REST API
 *
 * Components / Structures / Staff Salary (admin/center-owner only):
 *   /api/salary-components, /api/salary-structures, /api/staff-salary/:staffId
 *
 * Runs:
 *   GET    /api/payroll-runs            list
 *   POST   /api/payroll-runs/process    { year, month } — creates/refreshes a run + its payslips
 *   POST   /api/payroll-runs/:id/lock   lock for the period
 *   POST   /api/payroll-runs/:id/reopen unlock
 *   GET    /api/payroll-runs/bank-report?runId
 *
 * Payslips:
 *   GET    /api/payslips                ?runId&year&month&staffId
 *   GET    /api/payslips/me             current user's payslip history
 *   GET    /api/payslips/:id            single
 *   GET    /api/payslips/:id/pdf        rendered PDF
 *
 * Who can read what:
 *   staff-payroll (VIEW) is the self-service key — teachers hold it so they can
 *   see their own pay. It must never unlock anyone else's. So every read that
 *   returns the whole school (components, structures, salaries, runs, bank
 *   report, the payslip list) needs staff-payroll-process (PROCESS). The only
 *   VIEW reads are /api/payslips/me and a single payslip by id, and the
 *   controller allows those only for the payslip's owner or a manager.
 */

const express = require("express");
const router  = express.Router();
const ctrl    = require("../controllers/payrollController");
const { authenticate, authorizeRoute, staffOnly } = require("../middleware/authMiddleware");

const VIEW    = "staff-payroll";
const PROCESS = "staff-payroll-process";

const canView    = [authenticate, staffOnly, authorizeRoute(VIEW)];
const canProcess = [authenticate, staffOnly, authorizeRoute(PROCESS)];
// School-wide reads. Same guard as writes; named separately so it reads as a
// deliberate choice, not a copy-paste slip.
const canReadAll = canProcess;

// Components
router.get   ("/api/salary-components",       ...canReadAll, ctrl.listComponents);
router.post  ("/api/salary-components",       ...canProcess, ctrl.createComponent);
router.put   ("/api/salary-components/:id",   ...canProcess, ctrl.updateComponent);
router.delete("/api/salary-components/:id",   ...canProcess, ctrl.removeComponent);

// Structures
router.get   ("/api/salary-structures",       ...canReadAll, ctrl.listStructures);
router.post  ("/api/salary-structures",       ...canProcess, ctrl.createStructure);
router.put   ("/api/salary-structures/:id",   ...canProcess, ctrl.updateStructure);
router.delete("/api/salary-structures/:id",   ...canProcess, ctrl.removeStructure);

// Staff salary
router.get   ("/api/staff-salary",                  ...canReadAll, ctrl.listStaffSalary);
router.get   ("/api/staff-salary/:staffId",         ...canReadAll, ctrl.getStaffSalary);
router.put   ("/api/staff-salary/:staffId",         ...canProcess, ctrl.upsertStaffSalary);
router.delete("/api/staff-salary/:staffId",         ...canProcess, ctrl.removeStaffSalary);

// Runs — literal paths before :param routes
router.get ("/api/payroll-runs",                 ...canReadAll, ctrl.listRuns);
router.get ("/api/payroll-runs/bank-report",     ...canReadAll, ctrl.bankTransferReport);
router.post("/api/payroll-runs/process",         ...canProcess, ctrl.processRun);
router.get ("/api/payroll-runs/:id",             ...canReadAll, ctrl.getRun);
router.post("/api/payroll-runs/:id/lock",        ...canProcess, ctrl.lockRun);
router.post("/api/payroll-runs/:id/reopen",      ...canProcess, ctrl.reopenRun);

// Payslips
router.get("/api/payslips/me",        authenticate, staffOnly, ctrl.myPayslips);
router.get("/api/payslips",           ...canReadAll, ctrl.listPayslips);
router.get("/api/payslips/:id",       ...canView,   ctrl.getPayslip);
router.get("/api/payslips/:id/pdf",   ...canView,   ctrl.payslipPdf);

module.exports = router;
