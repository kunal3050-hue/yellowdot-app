const test   = require("node:test");
const assert = require("node:assert");
const { planVisibleAccess, applyVisibleAccess, deriveKeys } = require("../services/accessVisibility");
const roleSvc = require("../services/roleService");

const MAP = {
  big:   ["a", "b", "c", "d"],
  ab:    ["a", "b"],
  cd:    ["c", "d"],
  e:     ["e"],
  e2:    ["e", "f"],
  academics: ["a", "b", "c", "d"],   // legacy, never ticked
};

test("ticks the smallest module that fits and never widens", () => {
  const p = planVisibleAccess({ permissions: {}, hiddenKeys: ["a", "b", "e"], moduleRouteMap: MAP });
  assert.deepEqual(p.add, ["ab", "e"]);
  assert.deepEqual(p.uncovered, []);
});

test("reports a page it cannot give without widening", () => {
  const p = planVisibleAccess({ permissions: {}, hiddenKeys: ["a"], moduleRouteMap: MAP });
  assert.deepEqual(p.add, []);
  assert.deepEqual(p.uncovered, ["a"], "ab would also give b");
});

test("a module switched off but granted through the hidden list is ticked back on", () => {
  const p = planVisibleAccess({ permissions: { e: { view: false, manage: true } }, hiddenKeys: ["e"], moduleRouteMap: MAP });
  assert.deepEqual(p.add, ["e"]);
  assert.deepEqual(applyVisibleAccess({ e: { view: false, manage: true } }, p.add), { e: { view: true, manage: true } });
});

test("new schools' built-in roles already tick every page they always had", () => {
  for (const r of roleSvc.SYSTEM_ROLES) {
    const hidden = roleSvc.STATIC_ROLE_PERMS[r.roleId];
    if (!hidden || ["parent", "platform_admin"].includes(r.roleId)) continue;
    const keys = deriveKeys(r.permissions, roleSvc.MODULE_ROUTE_MAP);
    const missing = hidden.filter(k => !keys.has(k));
    assert.deepEqual(missing, [], `${r.roleId} would lose ${missing.join(", ")} without the hidden list`);
  }
});

test("teachers get Classes & Batches but not the allocation pages", () => {
  const t = roleSvc.SYSTEM_ROLES.find(r => r.roleId === "teacher");
  const keys = deriveKeys(t.permissions, roleSvc.MODULE_ROUTE_MAP);
  assert.ok(keys.has("academics-classes") && keys.has("academics-batches"));
  assert.ok(!keys.has("academics-teacher-allocation") && !keys.has("academics-classroom-allocation"));
});
