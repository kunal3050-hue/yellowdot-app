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
const { planLabel, minPlanOf } = require("./plans");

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
  TIMETABLE: {
    paths: ["/api/timetable", "/api/parent/timetable"],
    routeKeys: ["timetable"],
    modules: ["timetable"],
  },
  PARENT_CHAT: {
    paths: ["/api/chat", "/api/parent/chat"],
    routeKeys: ["parent-chat"],
    modules: ["parent_chat"],
  },
  VACCINATION: {
    paths: ["/api/vaccination", "/api/parent/health"],
    routeKeys: ["vaccination-growth"],
    modules: ["vaccination_growth"],
  },
  STAFF_CHECKLISTS: {
    paths: ["/api/staff-checklists"],
    routeKeys: ["staff-checklists", "staff-checklists-manage"],
    modules: ["staff_checklists", "staff_checklists_manage"],
  },
  STAFF_DEVELOPMENT: {
    paths: ["/api/hiring", "/api/training", "/api/public/jobs"],
    routeKeys: ["staff-hiring", "staff-training", "staff-training-manage"],
    modules: ["staff_hiring", "staff_training", "staff_training_manage"],
  },
  EXPENSE_PROFIT: {
    paths: ["/api/expenses", "/api/profit"],
    routeKeys: ["expense-profit"],
    modules: ["expense_profit"],
  },
  FEE_ADJUSTMENTS: {
    paths: ["/api/fee-adjustments"],
    routeKeys: ["fee-adjustments"],
    modules: ["fee_adjustments"],
  },
  EXTRA_HOURS: {
    paths: ["/api/extra-hours", "/api/parent/extra-hours"],
    routeKeys: ["extra-hours"],
    modules: ["extra_hours"],
  },
  REPORT_CENTER: {
    paths: ["/api/report-center"],
    routeKeys: ["report-center"],
    modules: ["report_center"],
  },
  HOME_ACTIVITIES: {
    paths: ["/api/home-activities", "/api/parent/home-activities"],
    routeKeys: ["home-activities"],
    modules: ["home_activities"],
  },
  INVENTORY: {
    paths: ["/api/inventory", "/api/parent/store"],
    routeKeys: ["inventory"],
    modules: ["inventory"],
  },
  TRANSPORT: {
    paths: ["/api/transport", "/api/parent/transport"],
    routeKeys: ["transport"],
    modules: ["transport"],
  },
  REEL_MAKER: {
    paths: ["/api/reels"],
    routeKeys: ["reel-maker"],
    modules: ["reels"],
  },
  WHATSAPP_SMS: {
    paths: ["/api/parent-messages"],
    routeKeys: ["whatsapp-sms"],
    modules: ["whatsapp_sms"],
  },
  MULTI_BRANCH: {
    paths: ["/api/multi-branch"],
    routeKeys: ["multi-branch"],
    modules: ["multi_branch"],
  },
  FRANCHISE: {
    paths: ["/api/my-franchise", "/api/franchise-curriculum"],
    routeKeys: ["my-franchise"],
    modules: ["my_franchise"],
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
  const feature = BY_KEY[key];
  return {
    code:         "PLAN_LOCKED",
    error:        `${feature.label} is not included in your school's plan.`,
    feature:      key,
    requiredPlan: planLabel(minPlanOf(feature)),
  };
}

/** Everything outside the school's plan, in the shape the frontend reads. */
function planLocks(tenant) {
  return FEATURES
    .filter(f => ACCESS[f.key] && isLocked(tenant, f.key))
    .map(f => ({
      feature:      f.key,
      label:        f.label,
      requiredPlan: planLabel(minPlanOf(f)),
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
