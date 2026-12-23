/**
 * grantStaffChecklistsRbac.js — one-off: grant Staff Checklists on existing role docs
 * ─────────────────────────────────────────────────────────────────────────────
 * Staff Checklists adds `staff_checklists` and `staff_checklists_manage` to
 * roleService.SYSTEM_ROLES, but `seedDefaultRoles()` is CREATE-ONLY: it never
 * adds a new module to a role document that already exists. Until this runs,
 * every non-bypass account at a school seeded earlier cannot open
 * /staff/checklists, whatever the code says.
 *
 * A copy of grantTimetableRbac.js for two modules; the grants are read from
 * SYSTEM_ROLES, so at the time of writing:
 *   admin / center_owner / center_admin   staff_checklists view, staff_checklists_manage view+create+edit+delete
 *   teacher / accountant / reception      staff_checklists view
 *   parent                                nothing
 *
 * Dry run by default; `--confirm` applies. Additive only: a role that already
 * has a module's key keeps it as it is (each module is decided on its own). Field-level writes, before-images in
 * backups/, an audit row per change, custom roles never touched.
 *
 * ── Usage (from yellowdot-backend/) ───────────────────────────────────────────
 *   node scripts/grantStaffChecklistsRbac.js                     # dry run
 *   node scripts/grantStaffChecklistsRbac.js --confirm           # apply
 *   SCHOOL_ID=other-school node scripts/grantStaffChecklistsRbac.js --confirm
 *
 * In production it runs inside yd-backend, so the backup lands in
 * /app/backups and dies with the container: docker cp it to /opt/yd/backups.
 */

require("dotenv").config();
const fs   = require("fs");
const path = require("path");
const { db }  = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const CONFIRM   = process.argv.includes("--confirm");
const MODULES   = ["staff_checklists", "staff_checklists_manage"];
const ACTOR     = "staff-checklists-rbac-grant";

/**
 * roleId → { module: permission } that role should hold, taken from the same
 * SYSTEM_ROLES the seeder uses. A role with neither module is absent, so it
 * is never granted.
 */
function desiredGrants() {
  const out = {};
  for (const role of roleSvc.SYSTEM_ROLES) {
    for (const mod of MODULES) {
      const want = role.permissions && role.permissions[mod];
      if (want) out[role.roleId] = { ...(out[role.roleId] || {}), [mod]: want };
    }
  }
  return out;
}

function fmt(v) {
  if (v == null) return "(none)";
  return Object.entries(v)
    .filter(([, on]) => on)
    .map(([k]) => k)
    .join("+") || "(no actions)";
}

async function run() {
  const TARGET = desiredGrants();

  console.log("═══════════════════════════════════════════════════════");
  console.log("  Staff Checklists — grant on existing role documents");
  console.log("  School:", SCHOOL_ID, "| Mode:", CONFIRM ? "APPLY" : "DRY RUN");
  console.log("═══════════════════════════════════════════════════════\n");

  if (Object.keys(TARGET).length === 0) {
    console.log("✗ No role in SYSTEM_ROLES grants " + MODULES.join(" or ") + ". Nothing this script can do.");
    console.log("  That almost certainly means this script is running against a build");
    console.log("  from before Staff Checklists landed.");
    process.exit(1);
  }

  console.log("Grants defined in roleService.SYSTEM_ROLES:");
  for (const [roleId, mods] of Object.entries(TARGET)) {
    for (const [mod, want] of Object.entries(mods)) console.log(`  ${roleId.padEnd(14)} ${mod.padEnd(24)} ${fmt(want)}`);
  }
  console.log("");

  const snap = await db.collection("roles").where("schoolId", "==", SCHOOL_ID).get();
  if (snap.empty) {
    console.log("No role documents found for this school. Nothing to do.");
    console.log("(A school with no role docs is served by seedDefaultRoles, not by this script.)");
    process.exit(0);
  }

  const plan = [];
  const skipped = [];
  const untouched = [];

  for (const doc of snap.docs) {
    const roleId = doc.id;
    const perms  = (doc.data() || {}).permissions || {};

    if (!(roleId in TARGET)) {
      untouched.push(roleId);          // custom role, or one with no checklist tier
      continue;
    }

    for (const [mod, want] of Object.entries(TARGET[roleId])) {
      if (mod in perms) skipped.push({ roleId, mod, cur: perms[mod] });   // already configured — leave it
      else plan.push({ roleId, mod, want });
    }
  }

  if (skipped.length) {
    console.log("Already configured — left exactly as they are:");
    skipped.forEach(s => console.log(`  SKIP   ${s.roleId.padEnd(14)} ${s.mod}: ${fmt(s.cur)}`));
    console.log("");
  }

  if (untouched.length) {
    console.log(`Not granted (no checklist tier, or a custom role): ${untouched.join(", ")}\n`);
  }

  if (plan.length === 0) {
    console.log("✓ Every role that should hold Staff Checklists already has it. No changes needed.");
    process.exit(0);
  }

  console.log("Planned changes:");
  plan.forEach(p => console.log(`  GRANT  ${p.roleId.padEnd(14)} ${p.mod}: (none) -> ${fmt(p.want)}`));
  console.log("");

  if (!CONFIRM) {
    console.log("DRY RUN — nothing written. Re-run with --confirm to apply.");
    process.exit(0);
  }

  // ── Backup before the first write ───────────────────────────────────────────
  const stamp     = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `roles-backup-staff-checklists-${SCHOOL_ID}-${stamp}.json`);

  const beforeMap = {};
  plan.forEach(p => {
    const d = snap.docs.find(x => x.id === p.roleId);
    beforeMap[p.roleId] = d ? d.data() : null;
  });
  fs.writeFileSync(backupFile, JSON.stringify({
    schoolId: SCHOOL_ID, modules: MODULES,
    takenAt: new Date().toISOString(), roles: beforeMap,
  }, null, 2));
  console.log("Backup written:", backupFile, "\n");

  const now = new Date().toISOString();
  const byRole = new Map();
  plan.forEach(p => byRole.set(p.roleId, [...(byRole.get(p.roleId) || []), p]));
  for (const [roleId, grants] of byRole) {
    const ref = db.collection("roles").doc(roleId);
    await ref.update({
      ...Object.fromEntries(grants.map(g => [`permissions.${g.mod}`, g.want])),
      updatedAt: now,
      updatedBy: ACTOR,
    });

    // Re-read, so what is reported is what the database actually holds.
    const after = (await ref.get()).data() || {};
    grants.forEach(g => console.log(`  ✓ GRANT ${roleId.padEnd(14)} ${g.mod}: ${fmt((after.permissions || {})[g.mod])}`));
    const p = { roleId };

    // The Roles UI reads its Activity tab from permissionAuditLogs. A script
    // that writes a role doc without this leaves a change that is invisible
    // there forever, which is exactly how the billing grant of 24 Nov 2026
    // ended up unrecorded.
    const audit = await roleSvc.writeAuditLog({
      roleId:    p.roleId,
      schoolId:  SCHOOL_ID,
      action:    "PERMISSIONS_UPDATED",
      changes:   grants.map(g => g.mod),
      actorId:   ACTOR,
      timestamp: now,
    });
    if (!audit.ok) console.log(`    ⚠ audit entry NOT written for ${p.roleId}: ${audit.error}`);
  }

  console.log("\n✅ Done. Granted", plan.length, "module(s) on", byRole.size, "role(s).");

  // roleService caches each role's matrix for 60s, in the BACKEND's process.
  // This script runs in its own process, so calling invalidateCache() here
  // would clear a cache nobody reads — the grant simply becomes visible once
  // the server's own entry expires. Worth saying plainly rather than leaving
  // someone to wonder why the sidebar has not changed yet.
  console.log("   The backend caches each role matrix for 60s, so allow a minute");
  console.log("   before checking; signed-in staff also need a token refresh.");
  process.exit(0);
}

run().catch(e => { console.error("✗ Failed:", e.message); process.exit(1); });
