/**
 * releaseAccess.test.js — Staged Release Dashboard · route authorization
 *
 * Promoting or rolling back a module changes what every tenant runs, so
 * those two writes are developer-only. super_admin can still READ release
 * state. The trap this guards against: `authorize` lets every bypass role
 * through any list, so authorize('developer') would quietly admit
 * super_admin. The writes must use developerOnly instead.
 */

const test   = require("node:test");
const assert = require("node:assert");
const router = require("../routes/releaseRoutes");
const { developerOnly } = router;

function allRoutes() {
  return router.stack
    .filter(l => l.route)
    .flatMap(l => Object.keys(l.route.methods)
      .filter(m => l.route.methods[m])
      .map(method => ({
        key:   `${method.toUpperCase()} ${l.route.path}`,
        names: l.route.stack.map(s => s.handle.name),
      })));
}

/** Run a middleware against a fake request; report next() or the status. */
function run(mw, user) {
  let status = null;
  let passed = false;
  const res = { status(c) { status = c; return this; }, json() { return this; } };
  mw({ user }, res, () => { passed = true; });
  return passed ? "next" : status;
}

const WRITES = ["POST /api/releases/promote", "POST /api/releases/rollback"];
const READS  = ["GET /api/releases/modules", "GET /api/releases/audit"];

test("every release route requires authentication", () => {
  const unauth = allRoutes().filter(r => !r.names.includes("authenticate")).map(r => r.key);
  assert.deepEqual(unauth, []);
});

test("promote and rollback are guarded by developerOnly, not authorize", () => {
  const routes = allRoutes();
  for (const key of WRITES) {
    const r = routes.find(x => x.key === key);
    assert.ok(r, `missing ${key}`);
    assert.ok(r.names.includes("developerOnly"), `${key} lacks developerOnly`);
  }
});

test("reads stay open to super_admin (guarded by authorize, not developerOnly)", () => {
  const routes = allRoutes();
  for (const key of READS) {
    const r = routes.find(x => x.key === key);
    assert.ok(r, `missing ${key}`);
    assert.ok(!r.names.includes("developerOnly"), `${key} should not be developer-only`);
  }
});

test("developerOnly admits developer and refuses everyone else, super_admin included", () => {
  assert.equal(run(developerOnly, { role: "developer" }), "next");
  for (const role of ["super_admin", "platform_admin", "admin", "center_owner", "center_admin", "teacher", "parent"]) {
    assert.equal(run(developerOnly, { role }), 403, `${role} should be refused`);
  }
  assert.equal(run(developerOnly, undefined), 401);
});
