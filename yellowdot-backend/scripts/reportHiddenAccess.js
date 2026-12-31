/**
 * reportHiddenAccess.js — what built-in roles can open that Roles & Permissions doesn't show
 * ─────────────────────────────────────────────────────────────────────────
 * Usage (from yellowdot-backend, with the usual Firebase credentials):
 *   node scripts/reportHiddenAccess.js
 *   node scripts/reportHiddenAccess.js --school ydseawoods
 *   node scripts/reportHiddenAccess.js --json
 *
 * Read-only: writes nothing.
 *
 * Per built-in role document it lists the page keys the role gets from the
 * code baseline (roleService.STATIC_ROLE_PERMS) but not from its ticked
 * modules, and which module would grant each one if ticked. "no module" means
 * the key cannot be granted from the Roles page at all.
 */
const { db } = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");
const { hiddenAccess } = require("./lib/hiddenAccess");

const JSON_OUT = process.argv.includes("--json");
const iSchool = process.argv.indexOf("--school");
const SCHOOL  = iSchool > -1 ? process.argv[iSchool + 1] : "";

(async () => {
  const snap = await db.collection("roles").get();
  const docs = snap.docs.map(d => ({ ...d.data(), docId: d.id, id: roleSvc.roleIdOf(d.id, d.data()) }))
    .filter(r => r.isSystem && roleSvc.STATIC_ROLE_PERMS[r.id] && (!SCHOOL || r.schoolId === SCHOOL))
    .filter(r => !(roleSvc.STATIC_ROLE_PERMS[r.id] || []).includes("*"))
    .sort((a, b) => `${a.schoolId}${a.id}`.localeCompare(`${b.schoolId}${b.id}`));

  const rows = docs.map(r => ({
    schoolId: r.schoolId, roleId: r.id, name: r.name || r.id, active: r.isActive !== false,
    ...hiddenAccess({
      roleId: r.id, permissions: r.permissions || {},
      staticPerms: roleSvc.STATIC_ROLE_PERMS, moduleRouteMap: roleSvc.MODULE_ROUTE_MAP,
      deriveRouteKeys: roleSvc.deriveRouteKeys,
    }),
  }));

  if (JSON_OUT) { console.log(JSON.stringify(rows, null, 2)); process.exit(0); }

  console.log("REPORT ONLY — nothing is written\n");
  for (const r of rows) {
    console.log(`${r.schoolId} / ${r.roleId} (${r.name})${r.active ? "" : " [switched off]"}`);
    console.log(`  page keys from ticked modules: ${r.shownCount}   hidden extras: ${r.extras.length}`);
    for (const e of r.extras) {
      console.log(`    ${e.key.padEnd(28)} ${e.grantedBy.length ? "tick: " + e.grantedBy.join(" or ") : "no module can grant this"}`);
    }
    console.log("");
  }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
