/**
 * makeAccessVisible.js — tick the modules behind built-in roles' hidden pages
 * ─────────────────────────────────────────────────────────────────────────
 * Usage (from yellowdot-backend, with the usual Firebase credentials):
 *   node scripts/makeAccessVisible.js                 # report only (default)
 *   node scripts/makeAccessVisible.js --confirm       # tick the modules
 *
 * Why: built-in roles got extra pages from roleService.STATIC_ROLE_PERMS,
 * merged in on every request and never shown on Roles & Permissions, so they
 * could not be switched off. This ticks the modules that give exactly those
 * pages, after which the merge can be removed.
 *
 * Safety
 *   • Writes nothing without --confirm.
 *   • Nobody's access changes: a module is only ticked when every page it
 *     unlocks is one the role already has (services/accessVisibility.js).
 *   • Refuses to write if any page cannot be covered that way.
 *   • Add-only, built-in roles only; custom roles are never touched.
 *   • Writes through roleService.updatePermissions, so each change is in the
 *     role's Activity log and the permission cache is cleared.
 */
const { db } = require("../firebaseAdmin");
const roleSvc = require("../services/roleService");
const { planVisibleAccess, applyVisibleAccess, deriveKeys } = require("../services/accessVisibility");

const CONFIRM = process.argv.includes("--confirm");
const ROLES = new Set(["admin", "center_owner", "center_admin", "teacher", "accountant", "reception"]);

(async () => {
  const snap = await db.collection("roles").get();
  const docs = snap.docs.map(d => ({ ...d.data(), docId: d.id, id: roleSvc.roleIdOf(d.id, d.data()) }))
    .filter(r => r.isSystem && ROLES.has(r.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const map = roleSvc.MODULE_ROUTE_MAP;

  console.log(CONFIRM ? "APPLY" : "REPORT ONLY (add --confirm to write)");
  const plans = docs.map(r => {
    const perms = r.permissions || {};
    const hidden = roleSvc.STATIC_ROLE_PERMS[r.id] || [];
    const plan = planVisibleAccess({ permissions: perms, hiddenKeys: hidden, moduleRouteMap: map });
    const before = new Set([...deriveKeys(perms, map), ...hidden]);
    const after = deriveKeys(applyVisibleAccess(perms, plan.add), map);
    const lost = [...before].filter(k => !after.has(k));
    const gained = [...after].filter(k => !before.has(k));
    console.log(`\n${r.schoolId || "-"} / ${r.id} (${r.name || r.id})`);
    console.log(`  tick: ${plan.add.join(", ") || "nothing needed"}`);
    if (plan.uncovered.length) console.log(`  CANNOT cover without widening: ${plan.uncovered.join(", ")}`);
    if (lost.length || gained.length) console.log(`  CHECK FAILED  lost: ${lost.join(", ") || "-"}  gained: ${gained.join(", ") || "-"}`);
    return { r, plan, ok: !plan.uncovered.length && !lost.length && !gained.length };
  });

  if (plans.some(p => !p.ok)) { console.log("\nStopped: at least one role cannot be done safely. Nothing written."); process.exit(1); }
  if (!CONFIRM) { console.log("\nEvery role keeps exactly the pages it has. Nothing written."); process.exit(0); }

  let changed = 0;
  for (const { r, plan } of plans) {
    if (!plan.add.length) continue;
    await roleSvc.updatePermissions(r.docId, applyVisibleAccess(r.permissions || {}, plan.add), "script:makeAccessVisible");
    changed++;
  }
  console.log(`\nUpdated ${changed} role document(s).`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
