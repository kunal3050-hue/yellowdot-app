/**
 * leaveAttendanceAccess.test.js — who can read whose leave and attendance
 *
 * Every built-in staff role now holds staff-leave and staff-attendance (the
 * self-service keys, config/hrRoleDefaults.js). Before, those keys opened the
 * whole school's leave requests, balances, calendar and reports, and every
 * attendance row, and let anyone file or cancel leave in a colleague's name.
 *
 * Asserted here:
 *   1. School-wide views need the manager key.
 *   2. A non-manager's list reads are pinned to their own staff record,
 *      whatever staffId they ask for.
 *   3. Someone else's request or month is a 404; filing for someone else
 *      files for yourself.
 *   4. Managers keep everyone.
 */
const test   = require("node:test");
const assert = require("node:assert");
const leaveRouter = require("../routes/leaveRoutes");
const attRouter   = require("../routes/staffAttendanceRoutes");
const leaveSvc = require("../services/leaveService");
const attSvc   = require("../services/staffAttendanceService");
const staffSvc = require("../services/staffService");

function mockRes() {
  return { _status: 200, status(c) { this._status = c; return this; }, json(b) { this.body = b; return this; } };
}
function layer(router, path, method) {
  const l = router.stack.find(x => x.route && x.route.path === path && x.route.methods[method]);
  assert.ok(l, `no ${method} ${path}`);
  return l;
}
async function run(router, path, method, req) {
  const res = mockRes();
  const handles = layer(router, path, method).route.stack.map(l => l.handle).slice(1);
  let i = 0, reached = false;
  async function next() {
    if (i >= handles.length) { reached = true; return; }
    const h = handles[i++]; let called = false;
    const p = h(req, res, () => { called = true; });
    if (p && p.then) await p;
    if (called) await next();
  }
  await next();
  return { res, reached };
}

const ME = { staffId: "stf-me", linkedUserId: "u-teacher", schoolId: "s1" };
const TEACHER = { role: "teacher", userId: "u-teacher", schoolId: "s1", permissions: ["staff-leave", "staff-attendance"] };
const MANAGER = { role: "center_admin", userId: "u-ca", schoolId: "s1",
  permissions: ["staff-leave", "staff-leave-approve", "staff-attendance", "staff-attendance-manage"] };

function stub(t, obj, name, fn) { t.mock.method(obj, name, fn); }

test("school-wide leave and attendance views need the manager key", async () => {
  for (const [r, p] of [[leaveRouter, "/api/leave-calendar"], [leaveRouter, "/api/leave-reports"],
    [attRouter, "/api/staff-attendance/today"], [attRouter, "/api/staff-attendance/dashboard"],
    [attRouter, "/api/staff-attendance/reports/daily"], [attRouter, "/api/staff-attendance/reports/monthly"]]) {
    const { res, reached } = await run(r, p, "get", { user: TEACHER, query: {}, params: {} });
    assert.equal(res._status, 403, p);
    assert.equal(reached, false, p);
  }
});

test("a teacher's leave requests, balances and dashboard are their own", async (t) => {
  stub(t, staffSvc, "getForUser", async () => ME);
  const seen = [];
  stub(t, leaveSvc, "listRequests", async (q) => { seen.push(q); return []; });
  stub(t, leaveSvc, "getBalancesForStaff", async (q) => { seen.push(q); return []; });
  stub(t, leaveSvc, "dashboard", async (q) => { seen.push(q); return {}; });
  await run(leaveRouter, "/api/leave-requests", "get", { user: TEACHER, query: { staffId: "stf-other" }, params: {} });
  await run(leaveRouter, "/api/leave-dashboard", "get", { user: TEACHER, query: {}, params: {} });
  await run(leaveRouter, "/api/leave-balances", "get", { user: TEACHER, query: {}, params: {} });
  assert.deepEqual(seen.map(q => q.staffId), ["stf-me", "stf-me", "stf-me"]);

  const other = await run(leaveRouter, "/api/leave-balances/staff/:staffId", "get", { user: TEACHER, query: {}, params: { staffId: "stf-other" } });
  assert.equal(other.res._status, 404);
});

test("someone else's leave request is a 404 to read or cancel", async (t) => {
  stub(t, staffSvc, "getForUser", async () => ME);
  stub(t, leaveSvc, "getRequest", async () => ({ requestId: "r1", staffId: "stf-other", schoolId: "s1" }));
  let cancelled = false;
  stub(t, leaveSvc, "cancelRequest", async () => { cancelled = true; return {}; });
  const g = await run(leaveRouter, "/api/leave-requests/:id", "get", { user: TEACHER, query: {}, params: { id: "r1" } });
  const c = await run(leaveRouter, "/api/leave-requests/:id/cancel", "post", { user: TEACHER, query: {}, params: { id: "r1" }, body: {} });
  assert.equal(g.res._status, 404);
  assert.equal(c.res._status, 404);
  assert.equal(cancelled, false);
});

test("filing leave for a colleague files it for yourself; approvers may file for others", async (t) => {
  stub(t, staffSvc, "getForUser", async () => ME);
  const filed = [];
  stub(t, leaveSvc, "createRequest", async (b) => { filed.push(b.staffId); return { staffId: b.staffId }; });
  await run(leaveRouter, "/api/leave-requests", "post", { user: TEACHER, query: {}, params: {}, body: { staffId: "stf-other" } });
  await run(leaveRouter, "/api/leave-requests", "post", { user: MANAGER, query: {}, params: {}, body: { staffId: "stf-other" } });
  assert.deepEqual(filed, ["stf-me", "stf-other"]);
});

test("attendance rows and months: own for a teacher, anyone for a manager", async (t) => {
  stub(t, staffSvc, "getForUser", async () => ME);
  stub(t, staffSvc, "getOne", async (id) => ({ staffId: id, schoolId: "s1", linkedUserId: id === "stf-me" ? "u-teacher" : "u-x" }));
  const asked = [];
  stub(t, attSvc, "getAll", async (q) => { asked.push(q.staffId); return []; });
  stub(t, attSvc, "getForStaffMonth", async () => []);

  await run(attRouter, "/api/staff-attendance", "get", { user: TEACHER, query: { staffId: "stf-other" }, params: {} });
  await run(attRouter, "/api/staff-attendance", "get", { user: MANAGER, query: {}, params: {} });
  assert.deepEqual(asked, ["stf-me", undefined]);

  const mine  = await run(attRouter, "/api/staff-attendance/staff/:staffId/month", "get", { user: TEACHER, query: {}, params: { staffId: "stf-me" } });
  const other = await run(attRouter, "/api/staff-attendance/staff/:staffId/month", "get", { user: TEACHER, query: {}, params: { staffId: "stf-other" } });
  const mgr   = await run(attRouter, "/api/staff-attendance/staff/:staffId/month", "get", { user: MANAGER, query: {}, params: { staffId: "stf-other" } });
  assert.equal(mine.res._status, 200);
  assert.equal(other.res._status, 404);
  assert.equal(mgr.res._status, 200);
});
