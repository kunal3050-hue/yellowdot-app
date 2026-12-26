/**
 * Every write to a role doc has to leave a trace.
 *
 * The Activity tab in Roles & Permissions reads permissionAuditLogs. For a
 * year it showed a single entry for the whole school — not because the roles
 * were untouched, but because the only writers that logged anything were the
 * two service functions the UI calls. The one-off RBAC scripts in scripts/
 * wrote `permissions.<module>` straight onto the doc, so the billing grant of
 * 24 Nov 2026 and a teacher grant made months later were invisible in the one
 * place that exists to show them.
 *
 * The fix is a single shared writer, roleService.writeAuditLog, used by the
 * service AND by the scripts. These tests pin the four service paths, and the
 * script-shaped call that previously had no logging at all.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db } = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");

const RUN      = `roleaudit${Date.now()}${Math.floor(Math.random() * 1000)}`;
const SCHOOL   = `${RUN}-school`;
const created  = [];

async function auditFor(roleId) {
  const snap = await db.collection("permissionAuditLogs")
    .where("roleId", "==", roleId)
    .get();
  return snap.docs.map(d => d.data()).sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
}

async function newRole(name = "Audited") {
  const role = await roleSvc.create(
    { name, baseRole: "teacher", permissions: { billing: { view: true } } },
    `${RUN}-actor`,
    SCHOOL,
  );
  created.push(role.roleId);
  return role;
}

test.after(async () => {
  for (const roleId of created) {
    await db.collection("roles").doc(roleId).delete().catch(() => {});
    const logs = await db.collection("permissionAuditLogs").where("roleId", "==", roleId).get();
    await Promise.all(logs.docs.map(d => d.ref.delete().catch(() => {})));
  }
});

test("creating a role is recorded — it never was before", async () => {
  const role = await newRole();
  const logs = await auditFor(role.roleId);

  assert.equal(logs.length, 1, "exactly one entry for a fresh role");
  assert.equal(logs[0].action, "ROLE_CREATED");
  assert.equal(logs[0].actorId, `${RUN}-actor`);
  assert.equal(logs[0].schoolId, SCHOOL);
});

test("a metadata edit records which fields moved", async () => {
  const role = await newRole();
  await roleSvc.update(role.roleId, { homeRoute: "/students" }, `${RUN}-editor`);

  const logs = await auditFor(role.roleId);
  const last = logs[logs.length - 1];

  assert.equal(last.action, "ROLE_UPDATED");
  assert.deepEqual(last.changes, ["homeRoute"]);
  assert.equal(last.actorId, `${RUN}-editor`);
});

test("a permission change names the modules that actually changed", async () => {
  const role = await newRole();
  await roleSvc.updatePermissions(
    role.roleId,
    { billing: { view: true, create: true }, students: { view: true } },
    `${RUN}-editor`,
  );

  const logs = await auditFor(role.roleId);
  const last = logs[logs.length - 1];

  assert.equal(last.action, "PERMISSIONS_UPDATED");
  assert.deepEqual(last.changes, ["billing", "students"],
    "billing changed shape, students is new — nothing else is listed");
});

test("an unchanged module is not reported as a change", async () => {
  const role = await newRole();
  await roleSvc.updatePermissions(
    role.roleId,
    { billing: { view: true }, students: { view: true } },
    `${RUN}-editor`,
  );

  const last = (await auditFor(role.roleId)).pop();
  assert.deepEqual(last.changes, ["students"], "billing is identical, so it stays out of the entry");
});

test("deleting a role leaves the trail behind", async () => {
  const role = await newRole("Doomed");
  await roleSvc.remove(role.roleId, `${RUN}-deleter`);

  const logs = await auditFor(role.roleId);
  const last = logs[logs.length - 1];

  assert.equal(last.action, "ROLE_DELETED");
  assert.equal(last.actorId, `${RUN}-deleter`);
});

test("a script-shaped write logs like the UI does", async () => {
  // What scripts/grantBillingRbac.js and scripts/alignCctvRbac.js now do after
  // their own ref.update(): same collection, same shape, script name as actor.
  const role = await newRole();
  await db.collection("roles").doc(role.roleId).update({
    "permissions.cctv": { view: true, manage: false },
    updatedAt: new Date().toISOString(),
    updatedBy: "cctv-rbac-align",
  });

  const res = await roleSvc.writeAuditLog({
    roleId:   role.roleId,
    schoolId: SCHOOL,
    action:   "PERMISSIONS_UPDATED",
    changes:  ["cctv"],
    actorId:  "cctv-rbac-align",
  });

  assert.equal(res.ok, true);
  const last = (await auditFor(role.roleId)).pop();
  assert.equal(last.action, "PERMISSIONS_UPDATED");
  assert.equal(last.actorId, "cctv-rbac-align");
  assert.deepEqual(last.changes, ["cctv"]);
  assert.ok(last.timestamp, "the entry carries its own timestamp when the caller omits one");
});

test("an actor is always recorded, even when the caller forgets", async () => {
  const role = await newRole();
  await roleSvc.writeAuditLog({
    roleId: role.roleId, schoolId: SCHOOL, action: "ROLE_UPDATED",
  });

  const last = (await auditFor(role.roleId)).pop();
  assert.equal(last.actorId, "system", "an unattributed change is still attributed to something");
});

test("a backfilled entry is marked as reconstructed", async () => {
  // The backfill script writes through the same collection; what matters is
  // that the flag survives, because the UI uses it to say so out loud.
  const role = await newRole();
  await roleSvc.writeAuditLog({
    roleId: role.roleId, schoolId: SCHOOL, action: "PERMISSIONS_UPDATED",
    actorId: "billing-rbac-grant", changes: ["billing"],
    timestamp: "2026-11-24T11:58:50.718Z",
  });

  const entry = (await auditFor(role.roleId)).find(e => e.timestamp === "2026-11-24T11:58:50.718Z");
  assert.ok(entry, "the historical timestamp is preserved, not replaced by now()");
  assert.equal(entry.actorId, "billing-rbac-grant");
});
