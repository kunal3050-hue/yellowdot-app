/**
 * grantHrDefaults.js — give existing built-in roles their default Staff HR access
 * ─────────────────────────────────────────────────────────────────────────
 * Usage (from yellowdot-backend, with the usual Firebase credentials):
 *   node scripts/grantHrDefaults.js                      # report only (default)
 *   node scripts/grantHrDefaults.js --school yd-main
 *   node scripts/grantHrDefaults.js --confirm            # add the missing grants
 *   node scripts/grantHrDefaults.js --confirm --include-off
 *
 * Why: config/hrRoleDefaults.js sets which built-in roles can open Staff
 * Attendance, Leave, Payroll and Performance. New schools get it from
 * roleService.SYSTEM_ROLES, but role documents of existing schools are copies
 * made earlier and never change by themselves.
 *
 * Per built-in role document it reports two lists:
 *   missing — HR modules the document has never mentioned. --confirm adds them.
 *   off     — modules present but switched off. That may be someone's
 *             decision, so they are only added with --include-off as well.
 *
 * Safety
 *   • Writes nothing without --confirm.
 *   • Add-only: sets view: true on listed modules, never removes or lowers.
 *   • Custom roles are never touched.
 *   • Writes through roleService.updatePermissions, so each change is in
 *     the role's Activity log and the permission cache is cleared.
 */

const { db } = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");
const { HR_ROLE_DEFAULTS } = require("../config/hrRoleDefaults");
const { planHrTopUp, applyHrTopUp } = require("./lib/hrDefaultsPlan");

const CONFIRM     = process.argv.includes("--confirm");
const INCLUDE_OFF = process.argv.includes("--include-off");
const iSchool = process.argv.indexOf("--school");
const SCHOOL  = iSchool > -1 ? process.argv[iSchool + 1] : "";

(async () => {
  const snap = await db.collection("roles").get();
  const docs = snap.docs
    .map(d => ({ ...d.data(), docId: d.id, id: roleSvc.roleIdOf(d.id, d.data()) }))
    .filter(r => r.isSystem && HR_ROLE_DEFAULTS[r.id] && (!SCHOOL || r.schoolId === SCHOOL))
    .sort((a, b) => `${a.schoolId}${a.id}`.localeCompare(`${b.schoolId}${b.id}`));

  console.log(`${CONFIRM ? "APPLY" : "REPORT ONLY (add --confirm to write)"}${INCLUDE_OFF ? " including switched-off modules" : ""}`);
  console.log(`built-in role documents: ${docs.length}\n`);

  let changed = 0;
  for (const r of docs) {
    const { missing, off } = planHrTopUp(r.id, r.permissions || {});
    const add = INCLUDE_OFF ? [...missing, ...off] : missing;
    console.log(`${r.schoolId} / ${r.id} (${r.name || r.id})`);
    console.log(`  missing: ${missing.join(", ") || "none"}`);
    console.log(`  off:     ${off.join(", ") || "none"}${off.length && !INCLUDE_OFF ? "  (kept off; --include-off grants them)" : ""}`);
    if (CONFIRM && add.length) {
      await roleSvc.updatePermissions(r.docId, applyHrTopUp(r.permissions || {}, add), "script:grantHrDefaults");
      console.log(`  -> added ${add.length}`);
      changed++;
    }
  }
  console.log(CONFIRM ? `\nUpdated ${changed} role document(s).` : "\nNothing written.");
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
