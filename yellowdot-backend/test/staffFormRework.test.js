/**
 * Add Employee rework: contact checks, reporting manager by employee, police
 * verification, login fields ignored on ordinary saves, and the department /
 * designation seed no longer doubling when two lists load at once.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const staffSvc = require("../services/staffService");
const desigSvc = require("../services/designationService");

const S = `sfr${Date.now()}`;
const opts = { schoolId: S, actorUserId: "t" };
const base = (n, extra = {}) => ({ firstName: "Test", lastName: `P${n}`, mobile: `98765${String(n).padStart(5, "0")}`, ...extra });

test("bad email or mobile is refused on create", async () => {
  await assert.rejects(staffSvc.create(base(1, { email: "not-an-email" }), opts), e => e.code === "VALIDATION");
  await assert.rejects(staffSvc.create(base(2, { mobile: "12ab" }), opts), e => e.code === "VALIDATION");
});

test("login link can't be set from the form; manager is resolved by employee", async () => {
  const mgr = await staffSvc.create(base(3), opts);
  await db.collection("staff").doc(mgr.staffId).update({ linkedUserId: "uid-mgr" });

  const emp = await staffSvc.create(base(4, { linkedUserId: "uid-stolen", loginStatus: "active",
    reportingManagerStaffId: mgr.staffId, reportingManagerId: "typed-in",
    policeVerification: { status: "applied", date: "2026-12-01" }, qualification: "B.Ed" }), opts);
  const s = (await staffSvc.getOne(emp.staffId));
  assert.equal(s.linkedUserId, "");
  assert.equal(s.loginStatus, "not_linked");
  assert.equal(s.reportingManagerStaffId, mgr.staffId);
  assert.equal(s.reportingManagerId, "uid-mgr", "team scope matches the manager's login");
  assert.equal(s.reportingManager, "Test P3");
  assert.deepEqual(s.policeVerification, { status: "applied", date: "2026-12-01" });
  assert.equal(s.qualification, "B.Ed");

  await staffSvc.update(emp.staffId, { linkedUserId: "uid-stolen", loginStatus: "active" }, opts);
  assert.equal((await staffSvc.getOne(emp.staffId)).linkedUserId, "");

  await assert.rejects(staffSvc.update(emp.staffId, { reportingManagerStaffId: emp.staffId }, opts), e => e.code === "VALIDATION");
  await assert.rejects(staffSvc.update(emp.staffId, { policeVerification: { status: "maybe" } }, opts), e => e.code === "VALIDATION");
});

test("an older record with an odd mobile still saves other changes", async () => {
  const r = await staffSvc.create(base(5), opts);
  await db.collection("staff").doc(r.staffId).update({ mobile: "ext 12" });
  await staffSvc.update(r.staffId, { mobile: "ext 12", city: "Navi Mumbai" }, opts);
  assert.equal((await staffSvc.getOne(r.staffId)).city, "Navi Mumbai");
});

test("two lists loading at once seed departments and designations only once", async () => {
  const school = `seed${Date.now()}`;
  await Promise.all([desigSvc._seedDefaults(school, school), desigSvc._seedDefaults(school, school), desigSvc.getAll({ schoolId: school })]);
  for (const c of ["departments", "designations"]) {
    const names = (await db.collection(c).where("schoolId", "==", school).get()).docs.map(d => d.data().name);
    assert.ok(names.length > 0, c);
    assert.equal(new Set(names).size, names.length, `${c} has duplicates`);
  }
});
