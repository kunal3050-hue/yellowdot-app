/**
 * rolesPerSchool.test.js — each school has its own copy of the built-in roles
 *
 * There used to be one roles/teacher for everyone, owned by the first school:
 * its edits changed what teachers could open at every school, and any other
 * school's Roles page was empty. Runs against the emulator.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const svc    = require("../services/roleService");
const routes = require("../routes/roleRoutes");

const RUN = `rps-${Date.now()}`;
const A = `${RUN}-a`, B = `${RUN}-b`, FIRST = `${RUN}-first`;
const canOpen = async (school, module) => (await svc.getRoleMatrix("teacher", school))[module]?.view === true;

test("a school with no role documents yet works on the built-in defaults", async () => {
  const wanted = svc.SYSTEM_ROLES.find(r => r.roleId === "teacher").permissions;
  assert.deepEqual(await svc.getRoleMatrix("teacher", `${RUN}-new`), wanted);
});

test("every school gets the full set, under the plain role ids", async () => {
  await svc.seedDefaultRoles(A);
  await svc.seedDefaultRoles(B);
  await svc.seedDefaultRoles(B);   // running it again adds nothing
  const ids = svc.SYSTEM_ROLES.map(r => r.roleId).sort();
  for (const s of [A, B]) assert.deepEqual((await svc.getAll(s)).map(r => r.roleId).sort(), ids);
});

test("a new school's owner and principal can add staff; teachers cannot", async () => {
  for (const [role, may] of [["admin", true], ["center_owner", true], ["teacher", false]]) {
    assert.equal((await svc.getPermissionsForRole(role, A)).includes("staff-management"), may, role);
  }
});

test("changing a role at one school leaves the other school's alone", async () => {
  assert.equal(await canOpen(A, "medication"), true);
  assert.equal(await canOpen(B, "medication"), true);
  const role = await svc.getOne("teacher", A);
  const saved = await svc.updatePermissions("teacher", { ...role.permissions, medication: { view: false } }, "u", A);
  assert.equal(saved.roleId, "teacher");
  await svc.update("teacher", { description: "Class teachers" }, "u", A);

  assert.equal(await canOpen(A, "medication"), false, "applies at once at the school that changed it");
  svc.invalidateCacheAll();
  assert.equal(await canOpen(A, "medication"), false);
  assert.equal(await canOpen(B, "medication"), true);
  assert.notEqual((await svc.getOne("teacher", B)).description, "Class teachers");
  assert.ok(!(await svc.getPermissionsForRole("teacher", A)).includes("medication"));
  assert.ok((await svc.getPermissionsForRole("teacher", B)).includes("medication"));
});

test("the first school's older documents belong to it alone, and are not copied", async () => {
  const ref = db.collection("roles").doc("teacher");
  const before = (await ref.get()).data();
  try {
    await ref.set({ roleId: "teacher", schoolId: FIRST, isSystem: true, name: "Teacher", permissions: { dashboard: { view: true } } });
    svc.invalidateCacheAll();
    assert.deepEqual(await svc.getRoleMatrix("teacher", FIRST), { dashboard: { view: true } });
    assert.equal(await canOpen(B, "medication"), true, "it does not answer for another school");

    await svc.seedDefaultRoles(FIRST);
    assert.equal((await svc.getAll(FIRST)).filter(r => r.roleId === "teacher").length, 1);
    await svc.updatePermissions("teacher", { cctv: { view: true } }, "u", FIRST);
    assert.deepEqual((await ref.get()).data().permissions, { cctv: { view: true } }, "edits land on the same document");
    assert.equal(await canOpen(B, "medication"), true);
  } finally {
    if (before) await ref.set(before); else await ref.delete();
    svc.invalidateCacheAll();
  }
});

function call(method, path, user, body = {}, params = {}) {
  const layer = routes.stack.find(l => l.route?.path === path && l.route.methods[method]);
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  return layer.route.stack.at(-1).handle({ user, body, params, query: {} }, res).then(() => res);
}

test("the Roles page: lists, saves and opens this school's own roles only", async () => {
  const C = `${RUN}-c`;
  const admin = { role: "admin", schoolId: C, userId: "u", permissions: [], roleMatrix: {} };
  // A custom role first: the built-in ones must still appear.
  const custom = await svc.create({ name: "Helper", baseRole: "teacher" }, "u", C);
  const list = await call("get", "/api/roles", admin);
  assert.equal(list.body.roles.length, svc.SYSTEM_ROLES.length + 1);

  const put = await call("put", "/api/roles/:roleId/permissions", admin, { permissions: { cctv: { view: true } } }, { roleId: "teacher" });
  assert.equal(put.code, 200);
  assert.equal(await canOpen(C, "cctv"), true);
  assert.equal(await canOpen(B, "medication"), true);

  // Another school's roles are "not found", by custom id or by stored id.
  const other = { ...admin, schoolId: B };
  for (const roleId of [custom.roleId, `${C}__teacher`]) {
    assert.equal((await call("get", "/api/roles/:roleId", other, {}, { roleId })).code, 404, roleId);
    assert.equal((await call("put", "/api/roles/:roleId/permissions", other, { permissions: {} }, { roleId })).code, 404, roleId);
  }
  assert.deepEqual((await svc.getLoginAccess("teacher", `${C}__teacher`, B)).permissions, []);
});
