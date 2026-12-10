/** scripts/lib/hiddenAccess.js — what a built-in role gets beyond its matrix. */
const test   = require("node:test");
const assert = require("node:assert");
const { hiddenAccess } = require("../scripts/lib/hiddenAccess");

const map = { dashboard: ["dashboard"], cctv: ["cctv"], academics: ["academics-classes"] };
const derive = perms => ["profile", ...Object.entries(perms).filter(([, a]) => a.view).flatMap(([m]) => map[m] || [])];

test("lists baseline keys the matrix does not give, with the module that would", () => {
  const r = hiddenAccess({
    roleId: "teacher",
    permissions: { dashboard: { view: true }, cctv: { view: false } },
    staticPerms: { teacher: ["dashboard", "cctv", "academics-classes", "qr-management"] },
    moduleRouteMap: map, deriveRouteKeys: derive,
  });
  assert.deepEqual(r.extras, [
    { key: "academics-classes", grantedBy: ["academics"] },
    { key: "cctv", grantedBy: ["cctv"] },
    { key: "qr-management", grantedBy: [] },
  ]);
});

test("wildcard roles and roles with no baseline have no hidden extras", () => {
  const args = { permissions: {}, staticPerms: { super_admin: ["*"] }, moduleRouteMap: map, deriveRouteKeys: derive };
  assert.deepEqual(hiddenAccess({ ...args, roleId: "super_admin" }).extras, []);
  assert.deepEqual(hiddenAccess({ ...args, roleId: "custom1" }).extras, []);
});
