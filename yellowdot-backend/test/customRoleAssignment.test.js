/**
 * Custom roles can be given to people.
 *
 * A custom role is "based on" a built-in staff role. A login holding it keeps
 * role = the base (so every authorize("admin", ...) check, firestore.rules and
 * ROLE_HOME behave as before) and gains roleId = the custom role, whose matrix
 * supplies the permissions. The dangerous direction is a roleId that names
 * something it should not — a built-in role, another school's role — so those
 * must resolve to NO permissions, never to the role they name.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db } = require("../firebaseAdmin");
const roleSvc  = require("../services/roleService");
const staffSvc = require("../services/staffService");
const { _syncLoginRole } = require("../controllers/staffController");

const RUN = `crole${Date.now()}${Math.floor(Math.random() * 1000)}`;
const S1 = `${RUN}-s1`;
const S2 = `${RUN}-s2`;
const MATRIX = { staff_payroll: { view: true } };

let custom;       // Senior Teacher, school 1, based on teacher
let otherSchool;  // school 2
let legacy;       // custom role created before base roles existed

test.before(async () => {
  custom      = await roleSvc.create({ name: "Senior Teacher", baseRole: "teacher", permissions: MATRIX }, "t", S1);
  otherSchool = await roleSvc.create({ name: "Elsewhere", baseRole: "teacher", permissions: MATRIX }, "t", S2);
  const ref = db.collection("roles").doc(`${RUN}-legacy`);
  await ref.set({ roleId: ref.id, schoolId: S1, name: "Old Custom", isSystem: false, isActive: true, permissions: {} });
  legacy = { roleId: ref.id };
});

test("creating a custom role requires a valid base role", async () => {
  await assert.rejects(roleSvc.create({ name: "No base" }, "t", S1), e => e.code === "VALIDATION");
  await assert.rejects(roleSvc.create({ name: "Bad base", baseRole: "super_admin" }, "t", S1), e => e.code === "VALIDATION");
  await assert.rejects(roleSvc.create({ name: "Parent base", baseRole: "parent" }, "t", S1), e => e.code === "VALIDATION");
  assert.equal(custom.baseRole, "teacher");
});

test("a base role can be set once on an older role, never changed", async () => {
  const set = await roleSvc.update(legacy.roleId, { baseRole: "reception" }, "t");
  assert.equal(set.baseRole, "reception");
  await assert.rejects(roleSvc.update(legacy.roleId, { baseRole: "admin" }, "t"), e => e.code === "VALIDATION");
  await assert.rejects(roleSvc.update(custom.roleId, { baseRole: "admin" }, "t"), e => e.code === "VALIDATION");
});

test("resolveAssignable: built-in roles, and only usable custom roles of the same school", async () => {
  assert.deepEqual(await roleSvc.resolveAssignable("teacher", S1), { roleId: "teacher", baseRole: "teacher", custom: false });
  const r = await roleSvc.resolveAssignable(custom.roleId, S1);
  assert.equal(r.custom, true);
  assert.equal(r.baseRole, "teacher");
  assert.equal(await roleSvc.resolveAssignable(otherSchool.roleId, S1), null, "another school's role");
  assert.equal(await roleSvc.resolveAssignable("super_admin", S1), null);
  assert.equal(await roleSvc.resolveAssignable("nope", S1), null);
});

test("an archived custom role cannot be newly assigned", async () => {
  const archived = await roleSvc.create({ name: "Archived", baseRole: "teacher" }, "t", S1);
  await roleSvc.update(archived.roleId, { isActive: false }, "t");
  assert.equal(await roleSvc.resolveAssignable(archived.roleId, S1), null);
});

test("getLoginAccess: a valid custom role gives that role's permissions", async () => {
  const a = await roleSvc.getLoginAccess("teacher", custom.roleId, S1);
  assert.equal(a.roleId, custom.roleId);
  assert.deepEqual([...a.permissions].sort(), [...roleSvc.deriveRouteKeys(MATRIX)].sort());
  assert.deepEqual(a.roleMatrix.staff_payroll, { view: true });
});

test("getLoginAccess: no roleId means the base role, as before", async () => {
  const a = await roleSvc.getLoginAccess("teacher", "", S1);
  assert.deepEqual(a.permissions, await roleSvc.getPermissionsForRole("teacher", S1));
});

test("getLoginAccess fails closed for a roleId that should not apply", async () => {
  // naming a built-in role is not a way to get its permissions
  assert.deepEqual((await roleSvc.getLoginAccess("teacher", "admin", S1)).permissions, []);
  // another school's custom role
  assert.deepEqual((await roleSvc.getLoginAccess("teacher", otherSchool.roleId, S1)).permissions, []);
  // base role does not match the login's role
  assert.deepEqual((await roleSvc.getLoginAccess("accountant", custom.roleId, S1)).permissions, []);
  // a role that does not exist
  assert.deepEqual((await roleSvc.getLoginAccess("teacher", `${RUN}-gone`, S1)).permissions, []);
});

test("employees store a custom role of their school, and nothing else unknown", async () => {
  const mk = role => staffSvc.create({ firstName: "C", lastName: `${RUN}${Math.random()}`, role, schoolId: S1 }, { schoolId: S1, actorUserId: "t" });
  const a = await mk(custom.roleId);
  assert.equal((await staffSvc.getOne(a.staffId)).role, custom.roleId);
  const b = await mk(otherSchool.roleId);
  assert.equal((await staffSvc.getOne(b.staffId)).role, "");
  await staffSvc.update(b.staffId, { role: custom.roleId }, { actorUserId: "t" });
  assert.equal((await staffSvc.getOne(b.staffId)).role, custom.roleId);
  await staffSvc.update(b.staffId, { role: "super_admin" }, { actorUserId: "t" });
  assert.equal((await staffSvc.getOne(b.staffId)).role, "");
});

test("the login gets the base role plus roleId, and loses roleId when moved back", async () => {
  const uid = `${RUN}-login`;
  await db.collection("users").doc(uid).set({ userId: uid, role: "teacher", schoolId: S1 });
  const staff = { staffId: `${RUN}-st`, schoolId: S1, linkedUserId: uid, role: custom.roleId };
  await _syncLoginRole(staff, "t");
  let u = (await db.collection("users").doc(uid).get()).data();
  assert.equal(u.role, "teacher");
  assert.equal(u.roleId, custom.roleId);

  await _syncLoginRole({ ...staff, role: "accountant" }, "t");
  u = (await db.collection("users").doc(uid).get()).data();
  assert.equal(u.role, "accountant");
  assert.equal(u.roleId, "");
});

test("a custom role held by someone cannot be deleted", async () => {
  const held = await roleSvc.create({ name: "Held", baseRole: "teacher" }, "t", S1);
  await db.collection("users").doc(`${RUN}-holder`).set({ role: "teacher", roleId: held.roleId, schoolId: S1 });
  await assert.rejects(roleSvc.remove(held.roleId, "t"), /Reassign/);
  const free = await roleSvc.create({ name: "Free", baseRole: "teacher" }, "t", S1);
  assert.equal(await roleSvc.remove(free.roleId, "t"), true);
});
