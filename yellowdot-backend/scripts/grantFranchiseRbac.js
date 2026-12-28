/**
 * grantFranchiseRbac.js — one-off: grant My Franchise on existing role docs
 * ─────────────────────────────────────────────────────────────────────────────
 * My Franchise adds `my_franchise` to roleService.SYSTEM_ROLES, but
 * `seedDefaultRoles()` is CREATE-ONLY: it never adds a new module to a role
 * document that already exists. Until this runs, every non-bypass account at a
 * school seeded earlier cannot open /my-franchise, whatever the code says.
 *
 * A copy of grantExpenseProfitRbac.js with MODULE = "my_franchise"; the grants are
 * read from SYSTEM_ROLES, so at the time of writing:
 *   center_owner                                   view
 *   everyone else                                  nothing
 *
 * Production seeded no center_owner role doc (INTEGRATION_VALIDATION D1), so on
 * such a school this reports nothing to grant: owners there hold a bypass role
 * and already see the page. Check the live role docs before assuming otherwise.
 *
 * Dry run by default; `--confirm` applies. Additive only: a role that already
 * has a `my_franchise` key is left alone. Field-level writes, before-images in
 * backups/, an audit row per change, custom roles never touched.
 *
 * Backups land in /app/backups inside the container and die on redeploy:
 * `docker cp` them out to /opt/yd/backups after a confirmed run.
 *
 * ── Usage (from yellowdot-backend/) ───────────────────────────────────────────
 *   node scripts/grantFranchiseRbac.js                     # dry run
 *   node scripts/grantFranchiseRbac.js --confirm           # apply
 *   SCHOOL_ID=other-school node scripts/grantFranchiseRbac.js --confirm
 */

require("dotenv").config();
const fs   = require("fs");
const path = require("path");
const { db }  = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const CONFIRM   = process.argv.includes("--confirm");
const MODULE    = "my_franchise";
const ACTOR     = "my-franchise-rbac-grant";

/**
 * roleId → the my_franchise permission that role should hold, taken from the same
 * SYSTEM_ROLES the seeder uses. Roles whose SYSTEM_ROLES entry has no my_franchise
 * key (teacher, reception, accountant, and anything else added later) are deliberately absent here,
 * so they are never granted.
 */
function desiredGrants() {
  const out = {};
  for (const role of roleSvc.SYSTEM_ROLES) {
    const want = role.permissions && role.permissions[MODULE];
    if (want) out[role.roleId] = want;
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
  console.log("  Multi-branch dashboard — grant on existing role documents");
  console.log("  School:", SCHOOL_ID, "| Mode:", CONFIRM ? "APPLY" : "DRY RUN");
  console.log("═══════════════════════════════════════════════════════\n");

  if (Object.keys(TARGET).length === 0) {
    console.log("✗ No role in SYSTEM_ROLES grants `" + MODULE + "`. Nothing this script can do.");
    console.log("  That almost certainly means this script is running against a build");
    console.log("  from before Multi-branch dashboard landed.");
    process.exit(1);
  }

  console.log("Grants defined in roleService.SYSTEM_ROLES:");
  for (const [roleId, want] of Object.entries(TARGET)) {
    console.log(`  ${roleId.padEnd(14)} ${fmt(want)}`);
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
      untouched.push(roleId);          // custom role, or one with no my_franchise tier
      continue;
    }

    if (MODULE in perms) {
      skipped.push({ roleId, cur: perms[MODULE] });   // already configured — leave it
      continue;
    }

    plan.push({ roleId, want: TARGET[roleId] });
  }

  if (skipped.length) {
    console.log("Already configured — left exactly as they are:");
    skipped.forEach(s => console.log(`  SKIP   ${s.roleId.padEnd(14)} my_franchise: ${fmt(s.cur)}`));
    console.log("");
  }

  if (untouched.length) {
    console.log(`Not granted (no my_franchise tier, or a custom role): ${untouched.join(", ")}\n`);
  }

  if (plan.length === 0) {
    console.log("✓ Every role that should hold my_franchise already has it. No changes needed.");
    process.exit(0);
  }

  console.log("Planned changes:");
  plan.forEach(p => console.log(`  GRANT  ${p.roleId.padEnd(14)} my_franchise: (none) -> ${fmt(p.want)}`));
  console.log("");

  if (!CONFIRM) {
    console.log("DRY RUN — nothing written. Re-run with --confirm to apply.");
    process.exit(0);
  }

  // ── Backup before the first write ───────────────────────────────────────────
  const stamp     = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `roles-backup-my-franchise-${SCHOOL_ID}-${stamp}.json`);

  const beforeMap = {};
  plan.forEach(p => {
    const d = snap.docs.find(x => x.id === p.roleId);
    beforeMap[p.roleId] = d ? d.data() : null;
  });
  fs.writeFileSync(backupFile, JSON.stringify({
    schoolId: SCHOOL_ID, module: MODULE,
    takenAt: new Date().toISOString(), roles: beforeMap,
  }, null, 2));
  console.log("Backup written:", backupFile, "\n");

  const now = new Date().toISOString();
  for (const p of plan) {
    const ref = db.collection("roles").doc(p.roleId);
    await ref.update({
      [`permissions.${MODULE}`]: p.want,
      updatedAt: now,
      updatedBy: ACTOR,
    });

    // Re-read, so what is reported is what the database actually holds.
    const after = (await ref.get()).data() || {};
    console.log(`  ✓ GRANT ${p.roleId.padEnd(14)} my_franchise: ${fmt((after.permissions || {})[MODULE])}`);

    // The Roles UI reads its Activity tab from permissionAuditLogs. A script
    // that writes a role doc without this leaves a change that is invisible
    // there forever, which is exactly how the billing grant of 24 Nov 2026
    // ended up unrecorded.
    const audit = await roleSvc.writeAuditLog({
      roleId:    p.roleId,
      schoolId:  SCHOOL_ID,
      action:    "PERMISSIONS_UPDATED",
      changes:   [MODULE],
      actorId:   ACTOR,
      timestamp: now,
    });
    if (!audit.ok) console.log(`    ⚠ audit entry NOT written for ${p.roleId}: ${audit.error}`);
  }

  console.log("\n✅ Done. Granted my_franchise on", plan.length, "role(s).");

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
