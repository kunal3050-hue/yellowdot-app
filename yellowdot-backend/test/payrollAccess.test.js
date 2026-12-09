/**
 * payrollAccess.test.js — Payroll · who can read whose pay
 *
 * staff-payroll is the self-service key: teachers hold it (permissionsBackend
 * ROLE_PERMISSIONS.teacher) so they can see their own payslips. Until this
 * test, every payroll read was guarded by that key alone, so a teacher could
 * list every payslip, salary, run and bank report in the school.
 *
 * Asserted here:
 *   1. Every school-wide read needs staff-payroll-process.
 *   2. /api/payslips/me stays open to any staff member.
 *   3. A single payslip (and its PDF) is visible to its owner or a manager,
 *      and to nobody else — 404, so ids are not confirmed to exist.
 */

const test   = require("node:test");
const assert = require("node:assert");
const router = require("../routes/payrollRoutes");
const svc      = require("../services/payrollService");
const staffSvc = require("../services/staffService");

// ── Harness (same shape as certificateAccess.test.js) ────────────────────────

function mockRes() {
  return {
    _status: 200,
    headers: {},
    status(c)        { this._status = c; return this; },
    json(b)          { this.body = b; return this; },
    setHeader(k, v)  { this.headers[k] = v; },
  };
}

function findRouteLayer(path, method) {
  const layer = router.stack.find(l => l.route && l.route.path === path && l.route.methods[method]);
  assert.ok(layer, `no ${method.toUpperCase()} ${path} on the payroll router`);
  return layer;
}

/** Run the chain with `authenticate` skipped; req.user stands in for it. */
async function runChain(layer, req) {
  const res = mockRes();
  const handles = layer.route.stack.map(l => l.handle).slice(1);
  let i = 0;
  let reachedHandler = false;
  async function dispatch() {
    if (i >= handles.length) { reachedHandler = true; return; }
    const handle = handles[i++];
    let calledNext = false;
    const maybe = handle(req, res, () => { calledNext = true; });
    if (maybe && typeof maybe.then === "function") await maybe;
    if (calledNext) await dispatch();
  }
  await dispatch();
  return { res, reachedHandler };
}

const TEACHER = { role: "teacher", userId: "u-teacher", permissions: ["staff-payroll"] };
const MANAGER = { role: "admin",   userId: "u-admin",   permissions: ["staff-payroll", "staff-payroll-process"] };

function reqFor(user, extra = {}) {
  return {
    user: { schoolId: "school-a", centerId: "centre-1", ...user },
    params: {}, query: {}, body: {}, ...extra,
  };
}

async function withStubs(stubs, fn) {
  const saved = [];
  for (const [obj, name, impl] of stubs) { saved.push([obj, name, obj[name]]); obj[name] = impl; }
  try { return await fn(); }
  finally { for (const [obj, name, orig] of saved) obj[name] = orig; }
}

// ── 1. School-wide reads ─────────────────────────────────────────────────────

const SCHOOL_WIDE_READS = [
  ["/api/salary-components",          "listComponents",     async () => []],
  ["/api/salary-structures",          "listStructures",     async () => []],
  ["/api/staff-salary",               "listStaffSalary",    async () => []],
  ["/api/staff-salary/:staffId",      "getStaffSalary",     async () => ({ staffId: "s-1" })],
  ["/api/payroll-runs",               "listRuns",           async () => []],
  ["/api/payroll-runs/bank-report",   "bankTransferReport", async () => ({ rows: [], total: 0 })],
  ["/api/payroll-runs/:id",           "getRun",             async () => ({ runId: "r-1", schoolId: "school-a" })],
  ["/api/payslips",                   "listPayslips",       async () => []],
];

test("a teacher cannot read any school-wide payroll data", async () => {
  for (const [path] of SCHOOL_WIDE_READS) {
    const { res, reachedHandler } = await runChain(findRouteLayer(path, "get"), reqFor(TEACHER, { params: { id: "r-1", staffId: "s-1" } }));
    assert.equal(res._status, 403, `teacher must get 403 on GET ${path}`);
    assert.equal(reachedHandler, false, `GET ${path} reached its handler for a teacher`);
  }
});

test("a payroll manager still reaches every school-wide read", async () => {
  for (const [path] of SCHOOL_WIDE_READS) {
    // Only the guards are under test; stop at the handler rather than run it.
    const layer = findRouteLayer(path, "get");
    const guards = { route: { stack: layer.route.stack.slice(0, -1) } };
    const { res, reachedHandler } = await runChain(guards, reqFor(MANAGER));
    assert.equal(res._status, 200, `manager blocked on GET ${path}`);
    assert.equal(reachedHandler, true, `manager did not get past the guards on GET ${path}`);
  }
});

// ── 2. Self-service ──────────────────────────────────────────────────────────

test("/api/payslips/me is open to a teacher and returns only their own", async () => {
  const layer = findRouteLayer("/api/payslips/me", "get");
  let askedFor = null;
  await withStubs([
    [staffSvc, "getByLinkedUserId", async () => ({ staffId: "s-teacher" })],
    [svc,      "myPayslips",        async ({ staffId }) => { askedFor = staffId; return []; }],
  ], async () => {
    const { res } = await runChain(layer, reqFor(TEACHER));
    assert.equal(res._status, 200);
    assert.equal(askedFor, "s-teacher");
  });
});

// ── 3. Single payslip ────────────────────────────────────────────────────────

const OWN   = { payslipId: "p-own",   staffId: "s-teacher", schoolId: "school-a", tenantId: "school-a" };
const OTHER = { payslipId: "p-other", staffId: "s-someone", schoolId: "school-a", tenantId: "school-a" };

for (const path of ["/api/payslips/:id"]) {
  test(`GET ${path}: owner and manager see it, another teacher gets 404`, async () => {
    const layer = findRouteLayer(path, "get");
    await withStubs([
      [staffSvc, "getByLinkedUserId", async () => ({ staffId: "s-teacher" })],
      [svc,      "getPayslip",        async (id) => (id === "p-own" ? OWN : OTHER)],
    ], async () => {
      const own = await runChain(layer, reqFor(TEACHER, { params: { id: "p-own" } }));
      assert.equal(own.res._status, 200, "a teacher must see their own payslip");

      const other = await runChain(layer, reqFor(TEACHER, { params: { id: "p-other" } }));
      assert.equal(other.res._status, 404, "a teacher must not see a colleague's payslip");

      const mgr = await runChain(layer, reqFor(MANAGER, { params: { id: "p-other" } }));
      assert.equal(mgr.res._status, 200, "a manager must see any payslip in the school");
    });
  });
}

test("GET /api/payslips/:id/pdf refuses a colleague's payslip before rendering", async () => {
  const layer = findRouteLayer("/api/payslips/:id/pdf", "get");
  await withStubs([
    [staffSvc, "getByLinkedUserId", async () => ({ staffId: "s-teacher" })],
    [svc,      "getPayslip",        async () => OTHER],
  ], async () => {
    const { res } = await runChain(layer, reqFor(TEACHER, { params: { id: "p-other" } }));
    assert.equal(res._status, 404);
    assert.equal(res.headers["Content-Type"], undefined, "the PDF must not start streaming");
  });
});

test("a teacher with no linked staff record sees no payslip", async () => {
  const layer = findRouteLayer("/api/payslips/:id", "get");
  await withStubs([
    [staffSvc, "getByLinkedUserId", async () => null],
    [svc,      "getPayslip",        async () => OWN],
  ], async () => {
    const { res } = await runChain(layer, reqFor(TEACHER, { params: { id: "p-own" } }));
    assert.equal(res._status, 404);
  });
});
