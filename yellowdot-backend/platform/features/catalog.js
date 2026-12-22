/**
 * catalog.js — the feature flag catalogue (layer 1: platform defaults)
 * ─────────────────────────────────────────────────────────────────────
 * PLATFORM ARCHITECTURE §2c.2 — docs/platform-architecture/PLATFORM_ARCHITECTURE.md
 *
 * Resolution order (see resolveFeatures.js):
 *   1. kill switch      — platform says OFF, unconditionally
 *   2. tenant override  — explicit true/false on tenants/{id}.features
 *   3. plan grant       — the subscription plan's feature list
 *   4. platform default — defaultByEnv below
 *
 * ── Defaults-preserving migration ─────────────────────────────────────────
 * Every `defaultByEnv` below is seeded to EXACTLY what the frontend's
 * build-time featureFlags.js resolves today, per environment:
 *
 *   frontend `true`             → true in every environment
 *   frontend `isPreProduction`  → true in development/staging, false in production
 *   frontend `false`            → false in every environment
 *
 * verify-features.mjs asserts that equivalence flag by flag, so this file
 * cannot silently change what any tenant sees.
 *
 * ── Plans ─────────────────────────────────────────────────────────────────
 * `minPlan` is the lowest plan that includes the feature; null means every
 * plan has it. It only ever takes a feature away from a school on a lower
 * plan — it never switches on something defaultByEnv has off. Safety features
 * (gate, pickup, incidents) stay null on purpose: they are in every plan.
 * What each key covers (API paths, routeKeys) is in planAccess.js.
 */

const ALL       = { development: true,  staging: true,  production: true  };
const PRE_PROD  = { development: true,  staging: true,  production: false };
const OFF       = { development: false, staging: false, production: false };

/**
 * stage — internal → alpha → beta → ga → deprecated.
 * Drives UI labelling and support expectations, NOT access. A beta flag that
 * a tenant has been granted is fully on for them; the stage just says how
 * finished it is.
 */
const FEATURES = [
  // ── Core — always on, every plan ───────────────────────────────────────
  { key: "STUDENTS",           label: "Students",            stage: "ga", defaultByEnv: ALL,      minPlan: null },
  { key: "ATTENDANCE",         label: "Attendance",          stage: "ga", defaultByEnv: ALL,      minPlan: null },
  { key: "NOTIFICATIONS",      label: "Notifications",       stage: "ga", defaultByEnv: ALL,      minPlan: null },
  { key: "GATE_MANAGEMENT",    label: "Gate Management",     stage: "ga", defaultByEnv: ALL,      minPlan: null },
  { key: "PARENT_PORTAL",      label: "Parent Portal",       stage: "ga", defaultByEnv: ALL,      minPlan: null },
  { key: "FAMILY_MODULE",      label: "Families",            stage: "ga", defaultByEnv: ALL,      minPlan: null },
  { key: "CHILD_PRESENCE",     label: "Child Presence",      stage: "ga", defaultByEnv: ALL,      minPlan: null },
  { key: "PICKUP_REQUEST",     label: "Pickup Requests",     stage: "ga", defaultByEnv: ALL,      minPlan: null },
  // Approved for production rollout 2026-08-17, moved out of Pre-production below.
  { key: "DAILY_CARE",         label: "Daily Care",          stage: "ga", defaultByEnv: ALL,      minPlan: null },

  // Approved for production rollout 2026-12-09, moved out of Pre-production below.
  { key: "CHILD_JOURNEY",      label: "Child Journey",       stage: "ga", defaultByEnv: ALL,      minPlan: "professional" },

  // ── Sold by plan ───────────────────────────────────────────────────────
  { key: "BILLING",            label: "Fees & Billing",      stage: "ga", defaultByEnv: ALL,      minPlan: "professional" },
  { key: "CERTIFICATES",       label: "Certificates",        stage: "ga", defaultByEnv: ALL,      minPlan: "professional" },
  { key: "EVENTS",             label: "Events",              stage: "ga", defaultByEnv: ALL,      minPlan: "professional" },
  { key: "CONSENT_FORMS",      label: "Digital Forms & Consent", stage: "ga", defaultByEnv: ALL,  minPlan: "professional" },
  { key: "LESSON_PLANS",       label: "Lesson Plans & Curriculum", stage: "ga", defaultByEnv: ALL, minPlan: "professional" },
  { key: "ASSESSMENTS",        label: "Assessments & Progress Reports", stage: "ga", defaultByEnv: ALL, minPlan: "professional" },
  { key: "ADMISSIONS",         label: "Admissions & Enquiries", stage: "ga", defaultByEnv: ALL, minPlan: "professional" },
  { key: "PTM",                label: "Parent-Teacher Meetings", stage: "ga", defaultByEnv: ALL,  minPlan: "professional" },
  { key: "STAFF_TIME",         label: "Staff Attendance & Leave", stage: "ga", defaultByEnv: ALL, minPlan: "professional" },
  { key: "PERFORMANCE",        label: "Staff Performance",   stage: "ga", defaultByEnv: ALL,      minPlan: "enterprise" },
  { key: "CCTV",               label: "CCTV",                stage: "ga", defaultByEnv: ALL,      minPlan: "camera" },

  // ── Pre-production — on in dev/staging, off in production ──────────────
  { key: "HIGHLIGHTS",         label: "Highlights",          stage: "beta", defaultByEnv: PRE_PROD, minPlan: null },
  { key: "LIVE_DASHBOARD",     label: "Dashboard",           stage: "beta", defaultByEnv: PRE_PROD, minPlan: null },
  { key: "STUDENT_REPORTS_V2", label: "Student Reports V2",  stage: "beta", defaultByEnv: PRE_PROD, minPlan: null },

  // ── Not yet built ──────────────────────────────────────────────────────
  { key: "MESSAGING",          label: "Parent Messaging",    stage: "internal", defaultByEnv: OFF, minPlan: null },
  { key: "TIMETABLE",          label: "Timetable",           stage: "internal", defaultByEnv: OFF, minPlan: null },
  { key: "PAYROLL",            label: "Payroll",             stage: "internal", defaultByEnv: OFF, minPlan: "enterprise" },
  { key: "AI_INSIGHTS",        label: "AI Insights",         stage: "internal", defaultByEnv: OFF, minPlan: null },
];

const BY_KEY = Object.fromEntries(FEATURES.map(f => [f.key, f]));

/** Deployment tier, mirroring server.js's resolution order. */
function currentEnv() {
  const raw = process.env.APP_ENV || process.env.RAILWAY_ENVIRONMENT || process.env.NODE_ENV || "development";
  if (raw === "production" || raw === "prod") return "production";
  if (raw === "staging") return "staging";
  return "development";
}

module.exports = { FEATURES, BY_KEY, currentEnv };
