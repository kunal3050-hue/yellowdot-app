/**
 * plans.js — customer-facing names for subscription plans.
 *
 * Keys are what tenants.subscriptionPlan stores. Prices and what each plan
 * includes are NOT here: the backend owns them (platform/features/plans.js)
 * and the operator console reads them from GET /api/tenants/plans.
 */
export const PLAN_LABELS = {
  trial:        "Trial",
  starter:      "Starter",
  professional: "Pro",
  enterprise:   "Advanced",
  camera:       "Camera",
};

/** A school with no planVersion predates plans and has everything. */
export const isOnPlan = tenant => tenant?.planVersion != null;

export const planName = tenant =>
  isOnPlan(tenant) ? (PLAN_LABELS[tenant.subscriptionPlan] || tenant.subscriptionPlan) : "Full access";

export const rupees = n => `₹${Number(n || 0).toLocaleString("en-IN")}`;
