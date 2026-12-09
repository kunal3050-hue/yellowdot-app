/**
 * The backfill reconstructs history, so the rule that matters is restraint:
 * it must never assert a change the surviving data does not evidence.
 *
 * These run on the pure rules in scripts/lib/roleAuditBackfill.js — no
 * Firestore, no credentials — which is also how the production plan is
 * produced without pointing a local process at the live project.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { fromRoleDoc, fromBackup, plan } = require("../scripts/lib/roleAuditBackfill");

const SCHOOL = "ydseawoods";

test("a script's grant is credited to the script, with the module it granted", () => {
  const e = fromRoleDoc({
    roleId: "accountant", updatedAt: "2026-11-24T11:58:50.718Z",
    updatedBy: "billing-rbac-grant", isActive: true,
    permissions: { dashboard: { view: true }, billing: { view: true } },
  }, SCHOOL);

  assert.equal(e.action, "PERMISSIONS_UPDATED");
  assert.equal(e.actorId, "billing-rbac-grant");
  assert.equal(e.timestamp, "2026-11-24T11:58:50.718Z", "the historical time, not now()");
  assert.deepEqual(e.changes, ["billing"]);
  assert.equal(e.backfilled, true);
});

test("a removal names no module, because nothing survives to point at", () => {
  // parent lost cctv in the May 2026 alignment. The doc cannot evidence which
  // key went, so the entry must not guess one.
  const e = fromRoleDoc({
    roleId: "parent", updatedAt: "2026-05-31T10:56:58.519Z",
    updatedBy: "cctv-rbac-align", isActive: true,
    permissions: { dashboard: { view: true } },
  }, SCHOOL);

  assert.deepEqual(e.changes, [], "no module is claimed");
  assert.equal(e.action, "PERMISSIONS_UPDATED");
});

test("the ghosted role is a metadata change, not a permission change", () => {
  const e = fromRoleDoc({
    roleId: "cctv_viewer", updatedAt: "2026-05-31T10:56:58.519Z",
    updatedBy: "cctv-rbac-align", isActive: false, permissions: {},
  }, SCHOOL);

  assert.equal(e.action, "ROLE_UPDATED");
  assert.deepEqual(e.changes, ["isActive"]);
});

test("an ad-hoc write is credited a module only when the doc holds that key", () => {
  const withKey = fromRoleDoc({
    roleId: "teacher", updatedAt: "2026-12-09T03:54:36.359Z",
    updatedBy: "ops: grant teacher observations for Child Journey in Care",
    isActive: true, permissions: { observations: { view: true } },
  }, SCHOOL);
  assert.deepEqual(withKey.changes, ["observations"]);

  const withoutKey = fromRoleDoc({
    roleId: "teacher", updatedAt: "2026-12-09T03:54:36.359Z",
    updatedBy: "ops: grant teacher observations for Child Journey in Care",
    isActive: true, permissions: { dashboard: { view: true } },
  }, SCHOOL);
  assert.deepEqual(withoutKey.changes, [], "the sentence alone is not evidence");
});

test("a uid actor is flagged as needing a name", () => {
  const e = fromRoleDoc({
    roleId: "super_admin", updatedAt: "2026-07-23T08:41:34.817Z",
    updatedBy: "rgtWvXjBSNdLVjlLJFyJprR0Zp92", isActive: true, permissions: {},
  }, SCHOOL);
  assert.match(e.note, /user id only/);
});

test("a role with no updatedAt yields nothing at all", () => {
  assert.equal(fromRoleDoc({ roleId: "orphan", updatedBy: "someone" }, SCHOOL), null);
});

test("a backup for another tenant is ignored", () => {
  const data = { schoolId: "demo-school", takenAt: "2026-11-24T10:23:00.919Z",
                 module: "billing", roles: { accountant: { roleId: "accountant" } } };
  assert.deepEqual(fromBackup(data, "roles-backup-billing-demo-school.json", SCHOOL), []);
});

test("an entry already in the log is skipped, so re-running is a no-op", () => {
  const entries = [
    { roleId: "accountant", timestamp: "2026-11-24T11:58:50.718Z" },
    { roleId: "accountant", timestamp: "2026-05-20T09:39:28.479Z" },
  ];
  const { keep, skip } = plan(entries, { accountant: ["2026-05-20T09:39:28.479Z"] });

  assert.equal(keep.length, 1);
  assert.equal(keep[0].timestamp, "2026-11-24T11:58:50.718Z");
  assert.equal(skip.length, 1, "the real May entry is left exactly as it is");
});

test("two identical candidates in one run collapse to one entry", () => {
  const dup = { roleId: "admin", timestamp: "2026-11-24T11:58:50.718Z" };
  const { keep } = plan([dup, { ...dup }], {});
  assert.equal(keep.length, 1);
});
