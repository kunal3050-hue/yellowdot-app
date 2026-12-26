/**
 * The rules scripts/linkStaffToLogins.js uses to link employees to logins.
 * A wrong link hands one person's payslips and reviews to another, so every
 * case that is not a clean one-to-one email match must be reported, not linked.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { planLinks } = require("../scripts/lib/staffLoginLinks");

const emp   = (id, email, extra = {}) => ({ id, name: id, email, schoolId: "s1", role: "teacher", ...extra });
const login = (id, email, extra = {}) => ({ id, email, schoolId: "s1", role: "teacher", ...extra });
const ids   = rows => rows.map(r => r.staffId).sort();

test("links an unlinked employee to the one login with its email, case-insensitively", () => {
  const p = planLinks({ staff: [emp("e1", " Asha@School.test ")], users: [login("u1", "asha@school.test")] });
  assert.deepEqual(p.links.map(l => [l.staffId, l.uid]), [["e1", "u1"]]);
});

test("never proposes an employee that is already linked", () => {
  const p = planLinks({ staff: [emp("e1", "a@x.test", { linkedUserId: "u1" })], users: [login("u1", "a@x.test")] });
  assert.equal(p.links.length, 0);
});

test("ignores deleted employees", () => {
  const p = planLinks({ staff: [emp("e1", "a@x.test", { deletedAt: "2026-01-01" })], users: [login("u1", "a@x.test")] });
  assert.equal(p.links.length, 0);
  assert.equal(p.noLogin.length, 0);
});

test("does not link across schools", () => {
  const p = planLinks({ staff: [emp("e1", "a@x.test")], users: [login("u1", "a@x.test", { schoolId: "s2" })] });
  assert.equal(p.links.length, 0);
  assert.deepEqual(ids(p.noLogin), ["e1"]);
});

test("two logins with one email: ambiguous, not linked", () => {
  const p = planLinks({ staff: [emp("e1", "a@x.test")], users: [login("u1", "a@x.test"), login("u2", "A@x.test")] });
  assert.equal(p.links.length, 0);
  assert.deepEqual(ids(p.ambiguous), ["e1"]);
});

test("two employees with one login's email: neither is linked", () => {
  const p = planLinks({ staff: [emp("e1", "a@x.test"), emp("e2", "a@x.test")], users: [login("u1", "a@x.test")] });
  assert.equal(p.links.length, 0);
  assert.deepEqual(ids(p.ambiguous), ["e1", "e2"]);
});

test("a login already linked to another employee is not reused", () => {
  const p = planLinks({
    staff: [emp("e1", "old@x.test", { linkedUserId: "u1" }), emp("e2", "a@x.test")],
    users: [login("u1", "a@x.test")],
  });
  assert.equal(p.links.length, 0);
  assert.deepEqual(ids(p.blocked), ["e2"]);
});

test("parent, developer and super_admin logins are never linked", () => {
  for (const role of ["parent", "developer", "super_admin"]) {
    const p = planLinks({ staff: [emp("e1", "a@x.test")], users: [login("u1", "a@x.test", { role })] });
    assert.equal(p.links.length, 0, role);
    assert.deepEqual(ids(p.blocked), ["e1"], role);
  }
});

test("Google mirrors are never link targets", () => {
  const p = planLinks({ staff: [emp("e1", "a@x.test")], users: [login("g1", "a@x.test", { aliasOf: "u1" })] });
  assert.equal(p.links.length, 0);
});

test("an employee with no email is reported, not guessed", () => {
  const p = planLinks({ staff: [emp("e1", "")], users: [login("u1", "a@x.test")] });
  assert.deepEqual(ids(p.noLogin), ["e1"]);
});

test("reports broken existing links: missing login, mirror, other school, shared login", () => {
  const p = planLinks({
    staff: [
      emp("e1", "", { linkedUserId: "gone" }),
      emp("e2", "", { linkedUserId: "g1" }),
      emp("e3", "", { linkedUserId: "u3" }),
      emp("e4", "", { linkedUserId: "u4" }),
      emp("e5", "", { linkedUserId: "u4" }),
    ],
    users: [login("g1", "", { aliasOf: "u0" }), login("u3", "c@x.test", { schoolId: "s2" }), login("u4", "d@x.test")],
  });
  const why = p.brokenLinks.map(b => `${b.staffId}: ${b.why}`).join("\n");
  assert.match(why, /e1: linked login does not exist/);
  assert.match(why, /e2: linked to a Google mirror; the original login is u0/);
  assert.match(why, /e3: login belongs to school s2/);
  assert.match(why, /e4, e5: one login linked to several employees/);
});

test("reports role differences for existing and proposed links, but not for bypass logins", () => {
  const p = planLinks({
    staff: [
      emp("e1", "a@x.test", { role: "" }),
      emp("e2", "", { role: "teacher", linkedUserId: "u2" }),
      emp("e3", "", { role: "", linkedUserId: "u3" }),
    ],
    users: [login("u1", "a@x.test", { role: "accountant" }), login("u2", "b@x.test", { role: "reception" }),
            login("u3", "c@x.test", { role: "super_admin" })],
  });
  assert.deepEqual(ids(p.roleMismatches), ["e1", "e2"]);
});

test("lists logins that have no employee, excluding parents and mirrors", () => {
  const p = planLinks({
    staff: [emp("e1", "a@x.test")],
    users: [login("u1", "a@x.test"), login("u2", "b@x.test"), login("p1", "p@x.test", { role: "parent" }),
            login("g1", "", { aliasOf: "u2" })],
  });
  assert.deepEqual(p.loginsWithoutEmployee.map(u => u.uid), ["u2"]);
});
