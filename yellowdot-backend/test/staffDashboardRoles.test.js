/**
 * Staff Overview: Teachers / Non-Teaching come from the employee's role
 * (designations were removed), and the recent-activity feed says whose
 * record each event is about.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db }      = require("../firebaseAdmin");
const roleSvc     = require("../services/roleService");
const staffSvc    = require("../services/staffService");
const timelineSvc = require("../services/employeeTimelineService");

const RUN = `sdash${Date.now()}${Math.floor(Math.random() * 1000)}`;
const S1 = `${RUN}-s1`;
const S2 = `${RUN}-s2`;

async function staff(id, fields) {
  await db.collection("staff").doc(id).set({
    staffId: id, schoolId: S1, active: true, employmentStatus: "active",
    firstName: id, lastName: "", displayName: id, ...fields,
  });
}

test.before(async () => {
  const senior = await roleSvc.create({ name: "Senior Teacher", baseRole: "teacher", permissions: {} }, "t", S1);
  await staff(`${RUN}-t1`, { role: "teacher" });
  await staff(`${RUN}-t2`, { role: senior.roleId });
  await staff(`${RUN}-a1`, { role: "admin" });
  await staff(`${RUN}-r1`, { role: "reception" });
  await staff(`${RUN}-n1`, { role: "" });
  await staff(`${RUN}-old`, { role: "", category: "support" });
  await staff(`${RUN}-x1`, { schoolId: S2, displayName: "Other School" });
});

test("teachers and non-teaching are counted from the role; a custom role counts as its base", async () => {
  const s = await staffSvc.dashboardStats({ schoolId: S1 });
  assert.equal(s.total, 6);
  assert.equal(s.teachers, 2);
  assert.equal(s.nonTeaching, 3);            // admin, reception, stored "support"
  assert.equal(s.byCategory.unassigned, 1);  // no role and nothing stored
});

test("recent activity carries the employee's name, never another school's", async () => {
  await timelineSvc.log(`${RUN}-t1`, { type: "STAFF_UPDATED", description: "Profile updated", schoolId: S1 });
  await timelineSvc.log(`${RUN}-x1`, { type: "STAFF_UPDATED", description: "Profile updated", schoolId: S1 });
  await timelineSvc.log(`${RUN}-gone`, { type: "STAFF_UPDATED", description: "Profile updated", schoolId: S1 });
  const events = await timelineSvc.getRecent({ schoolId: S1, limit: 10 });
  const by = Object.fromEntries(events.map(e => [e.staffId, e.staffName]));
  assert.equal(by[`${RUN}-t1`], `${RUN}-t1`);
  assert.equal(by[`${RUN}-x1`], "");
  assert.equal(by[`${RUN}-gone`], "");
});
