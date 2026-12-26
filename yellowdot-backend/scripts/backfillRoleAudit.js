/**
 * backfillRoleAudit.js — reconstruct the role history that was never logged
 * ─────────────────────────────────────────────────────────────────────────────
 * Until the shared roleService.writeAuditLog landed, the one-off RBAC scripts
 * wrote role docs directly and logged nothing. The Activity tab in Roles &
 * Permissions therefore shows a single entry for the whole school, which reads
 * as "these roles were never touched" — the opposite of the truth.
 *
 * What can honestly be recovered, and nothing beyond it:
 *
 *   • Each role doc carries updatedAt + updatedBy. That is a reliable record
 *     of its LAST write and of who made it. One entry per role, no more.
 *     Earlier writes left no trace anywhere and are gone for good.
 *
 *   • backups/roles-backup-*.json hold before-images taken by a script at the
 *     moment it ran, so they evidence a write to every role they name, at the
 *     file's takenAt. Opt in with --from-backups; these are the entries whose
 *     role docs have since been overwritten by a later run.
 *
 * Every entry written here carries `backfilled: true` and a `source`, and the
 * Activity tab marks them as reconstructed. An audit trail that quietly mixes
 * recovered guesses with recorded fact is worse than one with a hole in it.
 *
 * Idempotent: an entry whose roleId + timestamp already exists is skipped, so
 * re-running changes nothing. Dry run by default.
 *
 * Usage (from yellowdot-backend/):
 *   SCHOOL_ID=ydseawoods node scripts/backfillRoleAudit.js
 *   SCHOOL_ID=ydseawoods node scripts/backfillRoleAudit.js --from-backups
 *   SCHOOL_ID=ydseawoods node scripts/backfillRoleAudit.js --confirm
 */

require("dotenv").config();
const fs   = require("fs");
const path = require("path");
const { db } = require("../firebaseAdmin");
const { fromRoleDoc, fromBackup, plan: buildPlan } = require("./lib/roleAuditBackfill");

const SCHOOL_ID    = process.env.SCHOOL_ID || "yd-main";
const CONFIRM      = process.argv.includes("--confirm");
const FROM_BACKUPS = process.argv.includes("--from-backups");


/** Read backups/ off disk and hand each file to the pure rule. */
function readBackups() {
  const dir = path.join(__dirname, "..", "backups");
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const file of fs.readdirSync(dir).filter(f => f.startsWith("roles-backup-"))) {
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")); }
    catch { console.log(`  ! unreadable backup, skipped: ${file}`); continue; }
    out.push(...fromBackup(data, file, SCHOOL_ID));
  }
  return out;
}

async function alreadyLogged(roleId) {
  const snap = await db.collection("permissionAuditLogs")
    .where("roleId", "==", roleId)
    .where("schoolId", "==", SCHOOL_ID)
    .get();
  return new Set(snap.docs.map(d => d.data().timestamp));
}

async function run() {
  console.log("═══════════════════════════════════════════════");
  console.log("  Role audit backfill");
  console.log("  School:", SCHOOL_ID, "| Mode:", CONFIRM ? "APPLY" : "DRY RUN");
  console.log("  Backups:", FROM_BACKUPS ? "included" : "not included (--from-backups)");
  console.log("═══════════════════════════════════════════════\n");

  const snap = await db.collection("roles").where("schoolId", "==", SCHOOL_ID).get();
  if (snap.empty) { console.log("No role docs for this school. Nothing to do."); process.exit(0); }

  const candidates = [];
  for (const d of snap.docs) {
    const entry = fromRoleDoc({ ...d.data(), roleId: d.id }, SCHOOL_ID);
    if (entry) candidates.push(entry);
  }
  if (FROM_BACKUPS) candidates.push(...readBackups());

  // Skip anything already in the log, so re-running is a no-op.
  const logged = {};
  for (const e of candidates) {
    if (!logged[e.roleId]) logged[e.roleId] = [...(await alreadyLogged(e.roleId))];
  }
  const { keep: plan, skip: skipped } = buildPlan(candidates, logged);

  if (skipped.length) {
    console.log("Already logged — left alone:");
    skipped.forEach(e => console.log(`  SKIP  ${e.roleId.padEnd(14)} ${e.timestamp}`));
    console.log("");
  }

  if (!plan.length) { console.log("✓ Nothing to backfill."); process.exit(0); }

  console.log("Entries to write:");   // buildPlan returns them oldest first
  plan.forEach(e => console.log(
    `  ${e.timestamp}  ${e.roleId.padEnd(14)} ${e.action.padEnd(20)} ` +
    `actor=${e.actorId}  changes=${e.changes.length ? e.changes.join(",") : "(not recoverable)"}  [${e.source}]`,
  ));
  console.log("");

  if (!CONFIRM) {
    console.log(`DRY RUN — nothing written. ${plan.length} entry/entries would be added.`);
    console.log("Re-run with --confirm to apply.");
    process.exit(0);
  }

  let written = 0;
  for (const e of plan) {
    await db.collection("permissionAuditLogs").add(e);
    written++;
    console.log(`  ✓ ${e.roleId.padEnd(14)} ${e.timestamp}`);
  }

  console.log(`\n✅ Done. Wrote ${written} reconstructed entry/entries.`);
  console.log("   They are marked backfilled:true and show as reconstructed in the UI.");
  process.exit(0);
}

run().catch(e => { console.error("✗ Failed:", e.message); process.exit(1); });
