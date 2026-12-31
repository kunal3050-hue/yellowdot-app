/**
 * plans.js — helpers for subscription packages.
 *
 * Names, prices and which modules each package includes are edited on the
 * console's Packages page and read with hooks/usePlans. Nothing here may hold
 * a copy of them. `catalog` below is what GET /api/tenants/plans returns:
 * { plans (weakest first), modules: [{ key, label, minPlan }], trialServedAs, … }
 */

/** A school with no planVersion predates plans and has everything. */
export const isOnPlan = tenant => tenant?.planVersion != null;

/** `plans` may still be loading; the stored id stands in until it arrives. */
export const planName = (tenant, plans) =>
  isOnPlan(tenant)
    ? (plans?.find(p => p.id === tenant.subscriptionPlan)?.label || tenant.subscriptionPlan)
    : "Full access";

/** Does a plan include a module? Mirrors planIncludes() on the server. */
export function inPlan({ plans, trialServedAs }, planId, module) {
  const rank = id => plans.findIndex(p => p.id === id);
  return rank(planId === "trial" ? trialServedAs : planId) >= rank(module.minPlan);
}

export const rupees = n => `₹${Number(n || 0).toLocaleString("en-IN")}`;
