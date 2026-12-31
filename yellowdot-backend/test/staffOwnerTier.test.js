/**
 * Centre admins add and edit staff, but the owner tier's roles and logins stay
 * with the owner tier: no making yourself an owner, no taking an owner's login.
 */
const test   = require("node:test");
const assert = require("node:assert");

const fb = require("../firebaseAdmin");
const { db } = fb;
const ctrl = require("../controllers/staffController");
const { SYSTEM_ROLES } = require("../services/roleService");
const { plan } = require("../scripts/grantStaffManagementRbac");

const RUN = `tier${Date.now()}${Math.floor(Math.random() * 1000)}`;
const SCHOOL = `${RUN}-s1`;
const id = x => `${RUN}-${x}`;

function req(role, { method = "POST", staffId, body = {} } = {}) {
  return { method, params: staffId ? { staffId: id(staffId) } : {}, body, query: {},
    user: { userId: "u1", role, schoolId: SCHOOL, permissions: ["staff-management"] } };
}
/** 200 when the guard lets the request through. */
function run(handler, r) {
  return new Promise((resolve, reject) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(body) { resolve({ code: this.code, body }); } };
    Promise.resolve(handler(r, res, () => resolve({ code: 200 }))).catch(reject);
  });
}
const guard = async (...a) => (await run(ctrl.guardOwnerTier, req(...a))).code;

test.before(async () => {
  const staff = (x, d) => db.collection("staff").doc(id(x)).set({ staffId: id(x), schoolId: SCHOOL, firstName: x, lastName: "X", role: "", ...d });
  const login = (x, role) => db.collection("users").doc(id(x)).set({ schoolId: SCHOOL, role, email: `${x}@x.test`, name: x });
  await Promise.all([
    staff("tara", { role: "teacher" }), staff("chandra", { role: "center_admin" }), staff("omar", { role: "center_owner" }),
    staff("blank", { linkedUserId: id("owner-login") }),
    login("owner-login", "center_owner"), login("free-owner", "center_owner"),
    db.collection("roles").doc(id("deputy")).set({ schoolId: SCHOOL, name: "Deputy", baseRole: "admin", isSystem: false, isActive: true }),
  ]);
});

test("a centre admin adds staff, but not into the owner tier", async () => {
  assert.equal(await guard("center_admin", { body: { role: "teacher" } }), 200);
  assert.equal(await guard("center_admin", { body: {} }), 200);
  for (const role of ["center_owner", "admin", " admin ", id("deputy")]) assert.equal(await guard("center_admin", { body: { role } }), 403, role);
});

test("a centre admin cannot promote themselves, or change an owner's role", async () => {
  assert.equal(await guard("center_admin", { method: "PUT", staffId: "chandra", body: { role: "center_owner" } }), 403);
  assert.equal(await guard("center_admin", { method: "PUT", staffId: "omar", body: { role: "teacher" } }), 403);
  assert.equal(await guard("center_admin", { method: "PUT", staffId: "blank", body: { role: "teacher" } }), 403);
});

test("ordinary edits still work, an owner's phone number included", async () => {
  assert.equal(await guard("center_admin", { method: "PUT", staffId: "omar", body: { role: "center_owner", mobile: "9" } }), 200);
  assert.equal(await guard("center_admin", { method: "PUT", staffId: "tara", body: { role: "accountant" } }), 200);
});

test("deleting or acting on the login of an owner is refused", async () => {
  assert.equal(await guard("center_admin", { method: "DELETE", staffId: "omar" }), 403);
  assert.equal(await guard("center_admin", { staffId: "blank", body: { disabled: true } }), 403);
  assert.equal(await guard("center_admin", { staffId: "tara" }), 200);
});

test("an owner's login cannot be linked to, or invited through, another record", async () => {
  fb.auth.getUserByEmail = async () => ({ uid: id("free-owner") });
  await db.collection("staff").doc(id("tara")).update({ email: "free-owner@x.test" });
  assert.equal((await run(ctrl.linkUser, req("center_admin", { staffId: "tara", body: { uid: id("free-owner") } }))).code, 403);
  assert.equal((await run(ctrl.invite, req("center_admin", { staffId: "tara" }))).code, 403);
});

test("the logins API follows the same rule", async () => {
  const go = async (userId, body = {}) => (await run(ctrl.guardOwnerLogin, { ...req("center_admin", { body }), params: userId ? { userId: id(userId) } : {} })).code;
  await db.collection("users").doc(id("tara-login")).set({ schoolId: SCHOOL, role: "teacher" });
  assert.equal(await go("tara-login", { role: "accountant" }), 200);
  assert.equal(await go("tara-login", { role: "center_owner" }), 403);
  assert.equal(await go("free-owner", { status: "inactive" }), 403);
  assert.equal(await go(null, { role: "admin" }), 403);
});

test("the owner tier is not limited", async () => {
  for (const role of ["center_owner", "admin", "super_admin"]) assert.equal(await guard(role, { body: { role: "center_owner" } }), 200);
});

test("the role list leaves out what a centre admin cannot give", async () => {
  const ids = async role => (await run(ctrl.assignableRoles, req(role))).body.roles.map(r => r.id);
  assert.deepEqual(await ids("center_admin"), ["accountant", "center_admin", "reception", "teacher"]);
  assert.ok((await ids("center_owner")).includes(id("deputy")));
});

test("the grant switches on a missing or all-off key, and nothing else", () => {
  const off = { view: false, create: false };
  const rows = plan([
    { id: "a", roleId: "center_owner", permissions: {} },
    { id: "b", roleId: "center_admin", permissions: { staff_management: off } },
    { id: "c", roleId: "center_admin", permissions: { staff_management: { view: true, create: false } } },
    { id: "d", roleId: "admin", permissions: {} }, { id: "e", roleId: "teacher", permissions: {} },
  ], SYSTEM_ROLES);
  assert.deepEqual(rows.map(r => [r.id, r.change]), [["a", true], ["b", true], ["c", false]]);
  assert.ok(rows.every(r => r.want.view && r.want.create && r.want.edit));
});
