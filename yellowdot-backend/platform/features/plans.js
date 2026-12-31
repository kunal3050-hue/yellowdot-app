/**
 * plans.js — subscription plans (layer 3: plan grants)
 * ─────────────────────────────────────────────────────────────────────
 * PLATFORM ARCHITECTURE §2c.2
 *
 * Plans are ORDERED, weakest first. A plan includes every feature whose
 * `minPlan` rank is at or below its own, so adding a feature to a tier
 * automatically grants it to every tier above — the same containment trick the
 * scope ladder uses (§2c.1), for the same reason: one ordered comparison
 * instead of a matrix nobody maintains.
 *
 * `tenants.subscriptionPlan` already exists and today holds one of
 * trial / starter / professional / enterprise (see tenantService.js). Unknown or missing values resolve to
 * DEFAULT_PLAN rather than throwing — a billing data problem must never lock a
 * school out of its own software.
 *
 * ── Who plans apply to ─────────────────────────────────────────────────────
 * Only ENROLLED schools: those whose tenant doc carries a `planVersion`
 * (stamped on every school created since plans launched, or set by an operator
 * who deliberately moves an older school onto one). A school without it keeps
 * everything it had before plans existed, whatever subscriptionPlan says —
 * that field was a label for years and nobody chose it as a set of limits.
 */

// These names are the ones tenants.subscriptionPlan actually holds —
// tenantService's documented schema, the TenantDetail dropdown that writes
// the field, and seedTenant all use them. This file used to rank
// trial/standard/premium/enterprise instead, so "starter" and "professional"
// were both unknown and both fell back to DEFAULT_PLAN's rank. Harmless while
// every catalog entry is minPlan: null, but the day one feature is gated, a
// professional customer would silently be served the starter tier.
//
// Ranks are unchanged by the rename: standard and starter are both 1,
// premium and professional are both 2.
//
// The customer-facing names differ (PLAN_CATALOG below: Essential, Grow, Thrive,
// Complete) and an operator can rename them. The stored values stay so
// existing tenant docs need no migration.
const PLAN_ORDER = ["trial", "starter", "professional", "enterprise", "camera"];

// Rank 1, the same rank "standard" held: an unknown or missing plan keeps
// the generosity the original choice intended — a billing data problem must
// never lock a school out of its own software.
const DEFAULT_PLAN = "starter";

/** Rank of a plan; unknown plans fall back to DEFAULT_PLAN's rank. */
function planRank(plan) {
  const i = PLAN_ORDER.indexOf(plan);
  return i === -1 ? PLAN_ORDER.indexOf(DEFAULT_PLAN) : i;
}

/** A trial shows off the product: it is served as if it were this plan. */
const TRIAL_SERVED_AS = "professional";

/**
 * Does `plan` include a feature requiring at least `minPlan`?
 * `minPlan: null` means the feature is not plan-gated at all.
 */
function planIncludes(plan, minPlan) {
  if (minPlan == null) return true;
  return planRank(plan === "trial" ? TRIAL_SERVED_AS : plan) >= planRank(minPlan);
}

/** The version stamped on a school when it is put on a plan. */
const PLAN_VERSION = 1;

/** Do plan limits apply to this school at all? See "Who plans apply to". */
function isEnrolled(tenant) {
  return tenant?.planVersion != null;
}

// ── Prices ────────────────────────────────────────────────────────────────────
// Rupees, before GST, per centre per month. Yearly is ten months' price.
//
// PLAN_CATALOG is what the packages are until an operator changes them on the
// console's Packages page. Those changes are stored in Firestore, read by
// services/packageService.js, and handed to applyPackages() below. Everything
// here stays synchronous and free of Firestore; ask planById() / livePlans()
// for a plan, never PLAN_CATALOG, or an edited price is ignored.

const YEARLY_MONTHS   = 10;
const EXTRA_CAMERA    = 299;
const CONVERTED_EXTRA = 250;   // a camera that cannot send H.264, on top of its price

const PLAN_CATALOG = [
  { id: "trial",        label: "Trial",     monthly: 0,    students: 120, extraStudent: 0,  cameras: 0 },
  { id: "starter",      label: "Essential", monthly: 999,  students: 50,  extraStudent: 20, cameras: 0 },
  { id: "professional", label: "Grow",      monthly: 1999, students: 120, extraStudent: 20, cameras: 0 },
  { id: "enterprise",   label: "Thrive",    monthly: 2999, students: 250, extraStudent: 15, cameras: 0 },
  { id: "camera",       label: "Complete",  monthly: 3999, students: 250, extraStudent: 15, cameras: 4 },
];

// What is in force now: the defaults above with the operator's changes on top.
let live = { plans: PLAN_CATALOG, minPlans: {} };

/**
 * Put an operator's packages in force. `plans` is { planId: changed fields },
 * `modules` is { FEATURE_KEY: lowest plan that includes it }. Anything missing
 * keeps its default, so a module added in code later still has a home.
 */
function applyPackages({ plans = {}, modules = {} } = {}) {
  live = {
    plans:    PLAN_CATALOG.map(p => ({ ...p, ...plans[p.id], id: p.id })),
    minPlans: { ...modules },
  };
}

const livePlans = () => live.plans;
const planById  = id => live.plans.find(p => p.id === id);
const planLabel = plan => planById(plan)?.label || plan;

/** The lowest plan that includes a catalog feature; null = every plan, always. */
function minPlanOf(feature) {
  // Features that are in every plan by design (safety, daily care) are not
  // the operator's to move, whatever a stored document says.
  if (feature.minPlan == null) return null;
  return live.minPlans[feature.key] || feature.minPlan;
}

/** Plans are priced per centre; a school with no branches listed has one. */
function centreCount(tenant) {
  return Math.max(1, (tenant?.branches || []).length);
}

/**
 * How many cameras this school has bought. Unset means what the plan includes;
 * on a plan without cameras it is 0, even if some were sold on an earlier plan.
 */
function cameraAllowance(tenant) {
  const included = (planById(tenant?.subscriptionPlan)?.cameras || 0) * centreCount(tenant);
  // CCTV given to one school as an extra: only the cameras sold to it.
  if (!included) return tenant?.features?.CCTV === true ? tenant.cameraAllowance || 0 : 0;
  return tenant.cameraAllowance == null ? included : Math.max(included, tenant.cameraAllowance);
}

/**
 * What a school should be charged per month, itemised. A quote for the
 * operator to invoice from; nothing collects this automatically.
 * Returns null for a school that is not on a plan.
 */
function quote(tenant, { students = 0 } = {}) {
  const plan = planById(tenant?.subscriptionPlan);
  if (!isEnrolled(tenant) || !plan) return null;

  const centres = centreCount(tenant);
  const lines = [{ label: `${plan.label} plan`, quantity: centres, rate: plan.monthly }];

  const extraStudents = Math.max(0, students - plan.students * centres);
  if (extraStudents && plan.extraStudent) {
    lines.push({ label: "Extra students", quantity: extraStudents, rate: plan.extraStudent });
  }
  const allowance = cameraAllowance(tenant);
  if (allowance) {
    const extra     = allowance - plan.cameras * centres;
    const converted = Math.min(tenant.camerasNeedingConversion || 0, allowance);
    if (extra > 0) lines.push({ label: "Extra cameras", quantity: extra, rate: EXTRA_CAMERA });
    if (converted) lines.push({ label: "Cameras needing conversion", quantity: converted, rate: CONVERTED_EXTRA });
  }

  for (const l of lines) l.amount = l.quantity * l.rate;
  const monthly = lines.reduce((sum, l) => sum + l.amount, 0);
  return { lines, monthly, yearly: monthly * YEARLY_MONTHS };
}

module.exports = {
  PLAN_ORDER, DEFAULT_PLAN, planRank, planIncludes,
  PLAN_VERSION, isEnrolled,
  PLAN_CATALOG, applyPackages, livePlans, planById, planLabel, minPlanOf, TRIAL_SERVED_AS, EXTRA_CAMERA, CONVERTED_EXTRA,
  centreCount, cameraAllowance, quote,
};
