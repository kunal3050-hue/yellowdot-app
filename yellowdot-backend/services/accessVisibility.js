/**
 * accessVisibility.js — turn a built-in role's hidden pages into ticked modules
 * ─────────────────────────────────────────────────────────────────────────
 * Built-in roles used to get extra pages from roleService.STATIC_ROLE_PERMS,
 * merged in on every request and never shown on Roles & Permissions, so they
 * could not be switched off. This finds the modules that, once ticked, give
 * the role exactly those pages, so the merge can go.
 *
 * The rule: a module is only ticked when EVERY page it unlocks is one the role
 * already has. Nobody gains a page; nobody loses one. Pure, for testing; the
 * maps are passed in so this has no Firebase dependency.
 */

// Legacy server-side module ids kept so older role documents keep working, but
// absent from the Roles & Permissions page: never tick these, or the access
// would be hidden again.
const NOT_ON_PAGE = new Set(["academics", "communications", "analytics"]);

function deriveKeys(permissions = {}, moduleRouteMap) {
  const keys = new Set(["profile"]);
  for (const [mod, actions] of Object.entries(permissions)) {
    if (actions?.view) (moduleRouteMap[mod] || []).forEach(k => keys.add(k));
  }
  return keys;
}

/**
 * @returns {{ add: string[], uncovered: string[] }}
 *   add       modules to tick (view: true), in map order
 *   uncovered pages no page module can give without widening access
 */
function planVisibleAccess({ permissions = {}, hiddenKeys = [], moduleRouteMap }) {
  const effective = new Set([...deriveKeys(permissions, moduleRouteMap), ...hiddenKeys]);
  const have = deriveKeys(permissions, moduleRouteMap);
  const pageModules = Object.keys(moduleRouteMap).filter(m => !NOT_ON_PAGE.has(m));

  const add = [];
  const uncovered = [];
  for (const key of [...effective].filter(k => !have.has(k))) {
    if (add.some(m => moduleRouteMap[m].includes(key))) continue;
    const fits = pageModules
      .filter(m => (moduleRouteMap[m] || []).includes(key))
      .filter(m => moduleRouteMap[m].every(k => effective.has(k)))
      // Smallest module first: ticks no more than the page needs.
      .sort((a, b) => moduleRouteMap[a].length - moduleRouteMap[b].length);
    if (fits.length) add.push(fits[0]);
    else uncovered.push(key);
  }
  const order = Object.keys(moduleRouteMap);
  add.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return { add, uncovered };
}

function applyVisibleAccess(permissions = {}, mods = []) {
  const out = { ...permissions };
  for (const m of mods) out[m] = { ...(out[m] || {}), view: true };
  return out;
}

module.exports = { planVisibleAccess, applyVisibleAccess, deriveKeys, NOT_ON_PAGE };
