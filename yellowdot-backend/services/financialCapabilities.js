/**
 * financialCapabilities.js — what a role may actually do with money
 * ─────────────────────────────────────────────────────────────────────────────
 * The Advanced tab of Roles & Permissions used to draw four financial
 * checkboxes from a hardcoded array: every role showed "Collect fee payments"
 * ticked and the rest clear, the boxes saved nowhere, and a footnote promised
 * server-side enforcement later. The enforcement was never missing — it just
 * lives somewhere the screen never looked.
 *
 * Money moves through two different gates in this codebase:
 *
 *   • billingRoutes authorises by ROLE ID (authorize(...COLLECT_ROLES)), not
 *     by the permission matrix. Ticking a billing chip in the Roles UI does
 *     not open POST /api/billing/payments; being in the list does.
 *
 *   • sibling discount rules authorise by ROUTE KEY (authorizeRoute("families")),
 *     so that one does follow the matrix.
 *
 * This module is the single source for both, so the screen can state what is
 * true instead of guessing, and so the route tiers are defined once. Change a
 * tier here and billingRoutes changes with it.
 */

// ── Billing route tiers ──────────────────────────────────────────────────────
/** Reads what a family owes, and records money taken at the desk. */
const COLLECT_ROLES = ["admin", "center_admin", "center_owner", "accountant", "reception"];
/** Raises invoices and maintains the fee catalogue. */
const BILLING_ROLES = ["admin", "center_admin", "center_owner", "accountant"];
/** Unwinds money, reads the audit trail, changes the payee. */
const ADMIN_ROLES   = ["admin", "center_admin", "center_owner"];

/** Roles that bypass every gate, so they hold every capability by definition. */
const BYPASS_ROLES  = ["developer", "super_admin"];

/**
 * The four capabilities the Advanced tab shows, each tied to the endpoint that
 * actually enforces it. `via` is what the UI explains to the reader.
 */
const FINANCIAL_CAPABILITIES = [
  {
    id:    "collect",
    label: "Collect fee payments",
    route: "POST /api/billing/payments",
    via:   "role-tier",
    tier:  COLLECT_ROLES,
  },
  {
    id:    "invoice",
    label: "Raise invoices and edit fee plans",
    route: "POST /api/billing/invoices",
    via:   "role-tier",
    tier:  BILLING_ROLES,
  },
  {
    id:    "reverse",
    label: "Reverse a payment or void an invoice",
    route: "POST /api/billing/payments/:id/reverse",
    via:   "role-tier",
    tier:  ADMIN_ROLES,
  },
  {
    id:    "credit_note",
    label: "Issue a credit note (refund)",
    route: "POST /api/billing/invoices/:id/credit-note",
    via:   "role-tier",
    tier:  ADMIN_ROLES,
  },
  {
    id:        "discounts",
    label:     "Change sibling discount rules",
    route:     "PUT /api/sibling-discount-rules",
    via:       "permission",
    routeKey:  "families",
  },
];

/**
 * What this role may do with money, as the endpoints themselves decide it.
 *
 * @param {string}   roleId     the role being inspected
 * @param {string[]} routeKeys  that role's resolved route keys (roleService.getPermissionsForRole)
 * @returns {Array<{id,label,route,granted,via,detail}>}
 */
function financialCapabilitiesFor(roleId, routeKeys = []) {
  const bypass = BYPASS_ROLES.includes(roleId);
  const keys   = Array.isArray(routeKeys) ? routeKeys : [];

  return FINANCIAL_CAPABILITIES.map(cap => {
    let granted, detail;

    if (bypass) {
      granted = true;
      detail  = "This role bypasses every permission gate.";
    } else if (cap.via === "role-tier") {
      granted = cap.tier.includes(roleId);
      detail  = granted
        ? "Granted because the endpoint's role list includes this role."
        : "The endpoint's role list does not include this role.";
    } else {
      granted = keys.includes("*") || keys.includes(cap.routeKey);
      detail  = `Follows the "${cap.routeKey}" module permission.`;
    }

    return { id: cap.id, label: cap.label, route: cap.route, via: cap.via, granted, detail };
  });
}

module.exports = {
  COLLECT_ROLES,
  BILLING_ROLES,
  ADMIN_ROLES,
  BYPASS_ROLES,
  FINANCIAL_CAPABILITIES,
  financialCapabilitiesFor,
};
