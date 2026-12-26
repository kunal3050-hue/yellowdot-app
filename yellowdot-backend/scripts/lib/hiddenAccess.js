/**
 * What a built-in role can open beyond what its Roles & Permissions matrix
 * shows. Pure, for testing.
 *
 * roleService unions each built-in role's matrix with STATIC_ROLE_PERMS[role]
 * (a fixed list in code). The union only adds, and the Roles page never shows
 * it, so unticking a module there may not take the access away.
 *
 * For each extra route key, `grantedBy` lists the matrix modules that would
 * grant it if ticked. An empty list means no module can grant it at all: the
 * key would be lost outright if the baseline were removed.
 */
function hiddenAccess({ roleId, permissions = {}, staticPerms, moduleRouteMap, deriveRouteKeys }) {
  const shown = new Set(deriveRouteKeys(permissions));
  const baseline = staticPerms[roleId] || [];
  const byKey = new Map();
  for (const [mod, keys] of Object.entries(moduleRouteMap)) {
    for (const k of keys) byKey.set(k, [...(byKey.get(k) || []), mod]);
  }
  const extras = baseline
    .filter(k => k !== "*" && !shown.has(k))
    .sort()
    .map(key => ({ key, grantedBy: byKey.get(key) || [] }));
  return { shownCount: shown.size, baselineCount: baseline.length, extras };
}

module.exports = { hiddenAccess };
