/**
 * planAccess.js — what each plan-limited feature covers
 * ─────────────────────────────────────────────────────────────────────
 * catalog.js says WHICH plan a feature needs; this says what the feature IS:
 * the API paths it owns, the routeKeys that open its screens, and the
 * permission modules that grant it.
 *
 * Adding an endpoint to one of these modules under a new path prefix? Add the
 * prefix here, or a school on a lower plan can call it.
 * test/planAccess.test.js checks that every path and routeKey below is real.
 */

const { FEATURES, BY_KEY } = require("./catalog");
const { resolveFeature }   = require("./resolveFeatures");
const { planLabel }        = require("./plans");

const ACCESS = {
  BILLING: {
    paths: ["/api/billing", "/api/parent/billing"],
    routeKeys: ["billing"],
    modules: ["billing"],
  },
  CHILD_JOURNEY: {
    paths: ["/api/journey", "/api/parent/journey", "/api/milestones"],
    routeKeys: ["child-journey"],
    modules: ["observations", "journey_media", "artwork"],
  },
  CERTIFICATES: {
    paths: ["/api/certificates"],
    routeKeys: ["certificates"],
    modules: ["certificates"],
  },
  EVENTS: {
    paths: ["/api/events", "/api/parent/events"],
    routeKeys: ["events"],
    modules: ["events"],
  },
  CONSENT_FORMS: {
    paths: ["/api/consent-forms", "/api/parent/consent-forms"],
    routeKeys: ["consent-forms"],
    modules: ["consent_forms"],
  },
  LESSON_PLANS: {
    paths: ["/api/lesson-plans", "/api/parent/lesson-plans"],
    routeKeys: ["lesson-plans"],
    modules: ["lesson_plans"],
  },
  ADMISSIONS: {
    paths: ["/api/enquiries"],
    routeKeys: ["admissions"],
    modules: ["admissions"],
  },
  ASSESSMENTS: {
    paths: ["/api/assessments", "/api/parent/progress-reports"],
    routeKeys: ["assessments"],
    modules: ["assessments"],
  },
  PTM: {
    paths: ["/api/ptm", "/api/parent/ptm"],
    routeKeys: ["ptm"],
    modules: ["ptm"],
  },
  STAFF_TIME: {
    paths: [
      "/api/staff-attendance", "/api/staff-shifts",
      "/api/leave-requests", "/api/leave-types", "/api/leave-balances",
      "/api/leave-calendar", "/api/leave-dashboard", "/api/leave-reports",
    ],
    routeKeys: [
      "staff-attendance", "staff-attendance-manage", "staff-shifts",
      "staff-leave", "staff-leave-approve", "staff-leave-types",
    ],
    modules: ["staff_attendance", "staff_attendance_manage", "staff_leave", "staff_leave_manage"],
  },
  PAYROLL: {
    paths: [
      "/api/payroll-runs", "/api/payslips", "/api/staff-salary",
      "/api/salary-components", "/api/salary-structures",
    ],
    routeKeys: ["staff-payroll", "staff-payroll-process"],
    modules: ["staff_payroll", "staff_payroll_manage"],
  },
  PERFORMANCE: {
    paths: [
      "/api/performance-kpis", "/api/performance-reviews", "/api/performance-goals",
      "/api/performance-dashboard", "/api/performance-timeline", "/api/performance-ai-summary",
      "/api/parent-feedback", "/api/staff-awards", "/api/staff-promotions",
    ],
    routeKeys: ["staff-performance", "staff-performance-manage"],
    modules: ["staff_performance", "staff_performance_manage"],
  },
  CCTV: {
    paths: ["/api/cctv"],
    routeKeys: ["cctv"],
    modules: ["cctv"],
  },
};

function isLocked(tenant, key) {
  return resolveFeature(key, tenant).source === "plan-excluded";
}

/** The feature that owns an API path, or null when no plan limits it. */
function featureForPath(path) {
  // Express matches routes case-insensitively, so this must too.
  const p = String(path || "").toLowerCase();
  return Object.keys(ACCESS).find(key =>
    ACCESS[key].paths.some(prefix => p === prefix || p.startsWith(`${prefix}/`))) || null;
}

/** The 403 body for a path outside the school's plan, or null to proceed. */
function planBlockFor(tenant, path) {
  const key = tenant && featureForPath(path);
  if (!key || !isLocked(tenant, key)) return null;
  const { label, minPlan } = BY_KEY[key];
  return {
    code:         "PLAN_LOCKED",
    error:        `${label} is not included in your school's plan.`,
    feature:      key,
    requiredPlan: planLabel(minPlan),
  };
}

/** Everything outside the school's plan, in the shape the frontend reads. */
function planLocks(tenant) {
  return FEATURES
    .filter(f => ACCESS[f.key] && isLocked(tenant, f.key))
    .map(f => ({
      feature:      f.key,
      label:        f.label,
      requiredPlan: planLabel(f.minPlan),
      routeKeys:    ACCESS[f.key].routeKeys,
    }));
}

/** A user's access with the locked modules removed. */
function withoutLocked({ permissions = [], roleMatrix = {} }, locks) {
  if (!locks.length) return { permissions, roleMatrix };
  const keys    = new Set(locks.flatMap(l => l.routeKeys));
  const modules = new Set(locks.flatMap(l => ACCESS[l.feature].modules));
  return {
    permissions: permissions.filter(k => !keys.has(k)),
    roleMatrix:  Object.fromEntries(Object.entries(roleMatrix).filter(([m]) => !modules.has(m))),
  };
}

module.exports = { ACCESS, featureForPath, planBlockFor, planLocks, withoutLocked };
