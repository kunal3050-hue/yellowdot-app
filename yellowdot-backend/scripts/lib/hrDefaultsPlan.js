/**
 * What grantHrDefaults would add to one role document. Pure, for testing.
 *
 * Splits the missing grants in two:
 *   missing — the module is absent from the matrix: nobody ever decided.
 *   off     — present but view is false. Could be a deliberate "no", or just
 *             the Roles page saving its full matrix with everything unticked
 *             as false. Only granted with --include-off.
 * Never removes or lowers anything.
 */
const { HR_ROLE_DEFAULTS } = require("../../config/hrRoleDefaults");

function planHrTopUp(roleId, permissions = {}) {
  const missing = [];
  const off = [];
  for (const mod of Object.keys(HR_ROLE_DEFAULTS[roleId] || {})) {
    const cur = permissions[mod];
    if (cur === undefined) missing.push(mod);
    else if (!cur.view) off.push(mod);
  }
  return { missing, off };
}

function applyHrTopUp(permissions, mods) {
  const out = { ...permissions };
  for (const m of mods) out[m] = { ...(out[m] || {}), view: true };
  return out;
}

module.exports = { planHrTopUp, applyHrTopUp };
