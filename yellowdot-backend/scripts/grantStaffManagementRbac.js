/**
 * grantStaffManagementRbac.js — one-off: let centre owners and centre admins add staff
 * ─────────────────────────────────────────────────────────────────────────────
 * Employees (staff_management) is in roleService.SYSTEM_ROLES for these roles,
 * but `seedDefaultRoles()` never changes a role document that already exists.
 * Schools seeded earlier have no key for it, or every action switched off, so
 * the Staff page and "Add staff" on the phone stay hidden.
 *
 * Unlike the other grant scripts, a key with every action off is turned on:
 * the owner asked for this access by name (2027-01-01). A key with any action
 * on is left exactly as it is. Other roles, `admin` included, are not touched.
 *
 * Dry run by default; `--confirm` applies. Before-images go to backups/, and
 * each change gets an audit row.
 *
 *   SCHOOL_ID=ydseawoods node scripts/grantStaffManagementRbac.js [--confirm]
 *
 * In production the backup lands in /app/backups and dies with the container:
 * docker cp it to /opt/yd/backups.
 */
require("dotenv").config();
const fs   = require("fs");
const path = require("path");

const MODULE = "staff_management";
const ROLES  = ["center_owner", "center_admin"];
const ACTOR  = "staff-management-rbac-grant";

const on  = v => Object.entries(v || {}).filter(([, x]) => x && x !== "none").map(([k]) => k);
const fmt = v => (v == null ? "(none)" : on(v).join("+") || "(all off)");

/** What to change: docs are [{ id, roleId, permissions }]. */
function plan(docs, systemRoles) {
  return docs.filter(d => ROLES.includes(d.roleId)).map(d => {
    const cur  = (d.permissions || {})[MODULE];
    const want = systemRoles.find(r => r.roleId === d.roleId).permissions[MODULE];
    return { ...d, cur, want, change: on(cur).length === 0 };
  });
}

async function run() {
  const { db }  = require("../firebaseAdmin");
  const roleSvc = require("../services/roleService");
  const schoolId = process.env.SCHOOL_ID;
  const confirm  = process.argv.includes("--confirm");
  if (!schoolId) throw new Error("Set SCHOOL_ID.");
  console.log(`Staff access | school: ${schoolId} | ${confirm ? "APPLY" : "DRY RUN"}`);

  const snap = await db.collection("roles").where("schoolId", "==", schoolId).get();
  const rows = plan(snap.docs.map(d => ({ id: d.id, roleId: roleSvc.roleIdOf(d.id, d.data()), permissions: d.data().permissions })), roleSvc.SYSTEM_ROLES);
  rows.forEach(r => console.log(`  ${r.change ? "GRANT" : "SKIP "} ${r.id}: ${fmt(r.cur)}${r.change ? ` -> ${fmt(r.want)}` : ""}`));
  const todo = rows.filter(r => r.change);
  if (!todo.length) return console.log("Nothing to change.");
  if (!confirm) return console.log("DRY RUN: nothing written. Re-run with --confirm to apply.");

  const now = new Date().toISOString();
  const dir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `roles-backup-staff-management-${schoolId}-${now.replace(/[:.]/g, "-")}.json`);
  const before = Object.fromEntries(todo.map(r => [r.id, snap.docs.find(d => d.id === r.id).data()]));
  fs.writeFileSync(file, JSON.stringify({ schoolId, module: MODULE, takenAt: now, roles: before }, null, 2));
  console.log("Backup:", file);

  for (const r of todo) {
    const ref = db.collection("roles").doc(r.id);
    await ref.update({ [`permissions.${MODULE}`]: r.want, updatedAt: now, updatedBy: ACTOR });
    const saved = (await ref.get()).data().permissions[MODULE];
    const audit = await roleSvc.writeAuditLog({ roleId: r.roleId, schoolId, action: "PERMISSIONS_UPDATED", changes: [MODULE], actorId: ACTOR, timestamp: now });
    console.log(`  ✓ ${r.id}: ${fmt(saved)}${audit.ok ? "" : ` (audit entry NOT written: ${audit.error})`}`);
  }
  console.log("Done. Allow a minute for the role cache; signed-in staff reopen the app.");
}

if (require.main === module) run().then(() => process.exit(0)).catch(e => { console.error("✗ Failed:", e.message); process.exit(1); });
module.exports = { plan };
