/**
 * grantExtraHoursRbac.js — one-off: grant Daycare Extra Hours on existing role docs
 * ─────────────────────────────────────────────────────────────────────────────
 * `seedDefaultRoles()` is CREATE-ONLY: it never adds a new module to a role
 * document that already exists. Until this runs, every non-bypass account at an
 * existing school cannot open /extra-hours, whatever the code says.
 *
 * Covers EVERY school. Each has its own copy of the built-in roles
 * (roles/{schoolId}__{roleId}; the first school keeps roles/{roleId}), so roles
 * are matched with roleService.roleIdOf, never on the raw document id.
 *
 * Grants come from SYSTEM_ROLES: admin / center_owner / center_admin get
 * view+edit+approve+export; everyone else gets nothing.
 *
 * Dry run by default; `--confirm` applies. Additive only: a role that already
 * has an `extra_hours` key is left alone, and custom roles are never touched.
 * Before-images go to backups/ and each change gets an audit row.
 *
 * Backups land in /app/backups inside the container and die on redeploy:
 * `docker cp` them out to /opt/yd/backups after a confirmed run.
 *
 * ── Usage (from yellowdot-backend/) ───────────────────────────────────────────
 *   node scripts/grantExtraHoursRbac.js                          # dry run, every school
 *   node scripts/grantExtraHoursRbac.js --confirm                # apply
 *   node scripts/grantExtraHoursRbac.js --school=abc --confirm   # one school
 */

require("dotenv").config();
const fs   = require("fs");
const path = require("path");
const { db }  = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");

const CONFIRM = process.argv.includes("--confirm");
const ONLY    = (process.argv.find(a => a.startsWith("--school=")) || "").slice("--school=".length);
const MODULE  = "extra_hours";
const ACTOR   = "extra-hours-rbac-grant";

const TARGET = Object.fromEntries(roleSvc.SYSTEM_ROLES
  .filter(r => r.permissions && r.permissions[MODULE])
  .map(r => [r.roleId, r.permissions[MODULE]]));

const fmt = v => Object.entries(v || {}).filter(([, on]) => on).map(([k]) => k).join("+") || "(none)";

async function run() {
  console.log(`Daycare Extra Hours grant | ${ONLY || "every school"} | ${CONFIRM ? "APPLY" : "DRY RUN"}`);
  if (Object.keys(TARGET).length === 0) throw new Error(`No role in SYSTEM_ROLES grants ${MODULE}: this build predates the module.`);

  const snap = await db.collection("roles").get();
  const plan = [];
  for (const doc of snap.docs) {
    const data = doc.data() || {};
    if (ONLY && data.schoolId !== ONLY) continue;
    const roleId = roleSvc.roleIdOf(doc.id, data);
    if (!(roleId in TARGET)) continue;                       // custom role, or no access by design
    const name = `${data.schoolId || "-"} / ${roleId}`;
    if (MODULE in (data.permissions || {})) { console.log(`  SKIP   ${name}: already ${fmt(data.permissions[MODULE])}`); continue; }
    console.log(`  GRANT  ${name}: ${fmt(TARGET[roleId])}`);
    plan.push({ docId: doc.id, roleId, schoolId: data.schoolId, before: data });
  }

  if (!plan.length) { console.log("Nothing to change."); return; }
  if (!CONFIRM) { console.log(`DRY RUN: ${plan.length} role(s) would change. Re-run with --confirm.`); return; }

  const now = new Date().toISOString();
  const dir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `roles-backup-extra-hours-${now.replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify({ module: MODULE, takenAt: now, roles: Object.fromEntries(plan.map(p => [p.docId, p.before])) }, null, 2));
  console.log("Backup written:", file);

  for (const p of plan) {
    await db.collection("roles").doc(p.docId).update({
      [`permissions.${MODULE}`]: TARGET[p.roleId], updatedAt: now, updatedBy: ACTOR,
    });
    const audit = await roleSvc.writeAuditLog({
      roleId: p.roleId, schoolId: p.schoolId, action: "PERMISSIONS_UPDATED",
      changes: [MODULE], actorId: ACTOR, timestamp: now,
    });
    console.log(`  ✓ ${p.schoolId} / ${p.roleId}${audit.ok ? "" : ` (audit entry NOT written: ${audit.error})`}`);
  }
  console.log(`Done: ${plan.length} role(s). The server caches roles for 60 s; signed-in staff may need to reload.`);
}

run().then(() => process.exit(0)).catch(e => { console.error("✗ Failed:", e.message); process.exit(1); });
