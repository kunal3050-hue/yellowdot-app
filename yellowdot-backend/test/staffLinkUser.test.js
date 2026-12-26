/**
 * Link user may only connect an employee to a login that is really theirs to
 * have: same school, a staff login (not parent / platform), not a Google
 * mirror, not already someone else's. It used to accept any Firebase uid.
 */
const test   = require("node:test");
const assert = require("node:assert");

const fb = require("../firebaseAdmin");
const { db } = fb;
const ctrl = require("../controllers/staffController");

const RUN = `lnk${Date.now()}${Math.floor(Math.random() * 1000)}`;
const SCHOOL = `${RUN}-s1`;
const OTHER  = `${RUN}-s2`;

// Auth is not what is under test; every uid "exists" and is enabled.
fb.auth.getUser = async uid => ({ uid, email: `${uid}@x.test`, disabled: false });

function call(handler, { params = {}, body = {}, schoolId = SCHOOL } = {}) {
  const req = { params, body, query: {}, user: { userId: "admin-1", role: "admin", schoolId, permissions: ["staff-management"] } };
  return new Promise((resolve, reject) => {
    const res = {
      code: 200,
      status(c) { this.code = c; return this; },
      json(b) { resolve({ code: this.code, body: b }); return this; },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

const login = (id, data) => db.collection("users").doc(`${RUN}-${id}`).set({ schoolId: SCHOOL, role: "teacher", email: `${id}@x.test`, name: id, ...data });
const staff = (id, data) => db.collection("staff").doc(`${RUN}-${id}`).set({ staffId: `${RUN}-${id}`, schoolId: SCHOOL, firstName: id, lastName: "X", role: "", ...data });
const link  = (s, u) => call(ctrl.linkUser, { params: { staffId: `${RUN}-${s}` }, body: { uid: `${RUN}-${u}` } });

test.before(async () => {
  await Promise.all([
    login("ok", { role: "accountant" }),
    login("other-school", { schoolId: OTHER }),
    login("parent", { role: "parent" }),
    login("super", { role: "super_admin" }),
    login("mirror", { aliasOf: `${RUN}-ok`, email: "" }),
    login("taken", {}),
    staff("e1", {}), staff("e2", { role: "teacher" }), staff("holder", { linkedUserId: `${RUN}-taken` }),
  ]);
});

test("links a same-school staff login, and a blank employee role takes the login's", async () => {
  const r = await link("e1", "ok");
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.equal(r.body.staff.linkedUserId, `${RUN}-ok`);
  assert.equal(r.body.staff.loginStatus, "active");
  assert.equal(r.body.staff.role, "accountant");
});

test("refuses a login from another school, as if it did not exist", async () => {
  assert.equal((await link("e2", "other-school")).code, 404);
});

test("refuses a login that does not exist", async () => {
  assert.equal((await link("e2", "nobody")).code, 404);
});

test("refuses parent and platform logins", async () => {
  assert.equal((await link("e2", "parent")).code, 400);
  assert.equal((await link("e2", "super")).code, 400);
});

test("refuses a Google mirror", async () => {
  assert.equal((await link("e2", "mirror")).code, 400);
});

test("refuses a login already linked to another employee", async () => {
  assert.equal((await link("e2", "taken")).code, 409);
});

test("an employee's existing role is not overwritten by the login's", async () => {
  await login("acct2", { role: "accountant" });
  const r = await link("e2", "acct2");
  assert.equal(r.code, 200);
  assert.equal(r.body.staff.role, "teacher");
});

test("linkable-logins lists only free staff logins of the caller's school", async () => {
  await login("free", { name: "Free Person" });
  const r = await call(ctrl.linkableLogins);
  const uids = r.body.logins.map(l => l.uid);
  assert.ok(uids.includes(`${RUN}-free`));
  for (const bad of ["other-school", "parent", "super", "mirror", "taken", "ok", "acct2"]) {
    assert.ok(!uids.includes(`${RUN}-${bad}`), `${bad} should not be offered`);
  }
});

test("assignable-roles offers the six staff roles, never parent or platform roles", async () => {
  const r = await call(ctrl.assignableRoles);
  const ids = r.body.roles.map(x => x.id).sort();
  assert.deepEqual(ids, ["accountant", "admin", "center_admin", "center_owner", "reception", "teacher"]);
  for (const x of r.body.roles) assert.ok(x.name, `${x.id} needs a display name`);
});
