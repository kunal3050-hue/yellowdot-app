/**
 * Phase 5 and 6 of connecting staff to roles:
 *   • a role's "Staff assigned" and member list come from employee records
 *     (the stored usersCount was never maintained);
 *   • built-in roles carry default Staff HR access, the same in SYSTEM_ROLES
 *     and in the add-only top-up used for existing schools.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db } = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");
const { HR_ROLE_DEFAULTS } = require("../config/hrRoleDefaults");
const { planHrTopUp, applyHrTopUp } = require("../scripts/lib/hrDefaultsPlan");

const keysFor = roleId => new Set(roleSvc.deriveRouteKeys(roleSvc.SYSTEM_ROLES.find(r => r.roleId === roleId).permissions));

test("managers of an HR area can open it; others only their own", () => {
  const expect = {
    admin:        ["staff-attendance-manage", "staff-leave-approve", "staff-payroll-process", "staff-performance-manage"],
    center_owner: ["staff-attendance-manage", "staff-leave-approve", "staff-payroll-process", "staff-performance-manage"],
    center_admin: ["staff-attendance-manage", "staff-leave-approve", "staff-performance-manage"],
    accountant:   ["staff-payroll-process"],
    teacher:      [],
    reception:    [],
  };
  const MANAGE = ["staff-attendance-manage", "staff-leave-approve", "staff-payroll-process", "staff-performance-manage"];
  for (const [role, manages] of Object.entries(expect)) {
    const k = keysFor(role);
    for (const self of ["staff-attendance", "staff-leave", "staff-payroll", "staff-performance"]) {
      assert.ok(k.has(self), `${role} should see their own ${self}`);
    }
    for (const m of MANAGE) assert.equal(k.has(m), manages.includes(m), `${role} ${m}`);
  }
});

test("every SYSTEM_ROLES entry with HR defaults actually carries them", () => {
  for (const [role, mods] of Object.entries(HR_ROLE_DEFAULTS)) {
    const perms = roleSvc.SYSTEM_ROLES.find(r => r.roleId === role).permissions;
    for (const m of Object.keys(mods)) assert.equal(perms[m]?.view, true, `${role}.${m}`);
  }
});

test("the top-up separates missing from switched-off and never lowers", () => {
  const perms = { staff_payroll: { view: false }, staff_leave: { view: true }, students: { view: true } };
  const { missing, off } = planHrTopUp("teacher", perms);
  assert.deepEqual(missing.sort(), ["staff_attendance", "staff_performance"]);
  assert.deepEqual(off, ["staff_payroll"]);
  const out = applyHrTopUp(perms, missing);
  assert.equal(out.staff_attendance.view, true);
  assert.equal(out.staff_payroll.view, false, "switched-off stays off unless asked");
  assert.deepEqual(out.students, { view: true });
  assert.deepEqual(planHrTopUp("custom-xyz", perms), { missing: [], off: [] }, "custom roles are untouched");
});

test("staffByRole counts live employees per role, skipping deleted and blank", async () => {
  const S = `hrm${Date.now()}`;
  const put = (id, d) => db.collection("staff").doc(`${S}-${id}`).set({ schoolId: S, ...d });
  await Promise.all([
    put("a", { role: "teacher", firstName: "Asha", lastName: "K", email: "a@x.test", loginStatus: "active" }),
    put("b", { role: "teacher", displayName: "Bina" }),
    put("c", { role: "teacher", displayName: "Gone", deletedAt: "2026-01-01" }),
    put("d", { role: "", displayName: "No role" }),
    put("e", { role: "accountant", displayName: "Esha" }),
  ]);
  const by = await roleSvc.staffByRole(S);
  assert.deepEqual(by.get("teacher").map(m => m.name), ["Asha K", "Bina"]);
  assert.equal(by.get("teacher")[0].loginStatus, "active");
  assert.equal(by.get("accountant").length, 1);
  assert.equal(by.has(""), false);
});
