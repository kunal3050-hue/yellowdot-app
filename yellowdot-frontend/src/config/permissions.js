/**
 * permissions.js — Yellow Dot centralized RBAC configuration
 * ────────────────────────────────────────────────────────────
 * Single source of truth for:
 *   - Which roles exist
 *   - Which routes each role can access
 *   - Which roles bypass ALL permission checks
 *   - Role display labels
 *   - Role home routes
 *   - Role hierarchy order
 *
 * Import this anywhere you need role/permission logic.
 * The backend (authService.js) mirrors these values — keep them in sync.
 */

// ── Roles that bypass every permission check ──────────────────────────────────
// If a user's role is in this set, can() returns true immediately.
// They will NEVER hit /unauthorized regardless of routeKey.
export const BYPASS_ROLES = new Set(["developer", "super_admin"]);

/**
 * Check if a role bypasses all permission checks.
 * This is the FIRST check that must run in any permission validation.
 * @param {string} role
 * @returns {boolean}
 */
export function isBypassRole(role) {
  return BYPASS_ROLES.has(role);
}

/**
 * May this role use the platform operator console?
 *
 * Separate from isBypassRole on purpose. Today the answer is the same,
 * because it is the only thing the system can express: `tenant-management`
 * is listed in knownGaps as unreachable for every non-bypass role, and both
 * bypass roles hold "*". Naming the question independently means granting a
 * narrower platform role later is a change here, not a hunt through routes.
 *
 * Whatever this allows must also be granted on the backend — /api/tenants
 * runs authorize("super_admin", "developer") of its own, and that is the
 * check that actually decides.
 */
export const PLATFORM_CONSOLE_ROLES = new Set([
  "developer",
  "super_admin",
  // Scoped to reading the platform and suspending a school — no create, no
  // plan changes, no delete, no impersonation. The backend enforces that
  // split per route (tenantRoutes.js `platformOps`); this only decides who
  // gets through the console's front door.
  "platform_admin",
]);

export function canUsePlatformConsole(role) {
  return PLATFORM_CONSOLE_ROLES.has(role);
}

/**
 * What a role may DO once inside the console.
 *
 * `canUsePlatformConsole` is the front door; this is the split behind it.
 * tenantRoutes.js guards its routes with two lists, and these mirror that
 * split one for one:
 *
 *   platformOps     list · detail · analytics · audit logs · set status
 *   superAdminOnly  create · update · delete · impersonate · branches ·
 *                   academic years
 *
 * The backend is what actually decides — these only keep the UI honest. A
 * button that is shown and then 403s is worse than no button: it reads as
 * the product being broken rather than the action not being yours. Keep the
 * two in step; if a route moves between the backend lists, it moves here.
 */
const PLATFORM_WRITE_ROLES = new Set(["developer", "super_admin"]);

/** Suspend or re-activate a school. Granted to platform_admin. */
export function canSetTenantStatus(role) {
  return canUsePlatformConsole(role);
}

/**
 * Create, edit, delete a school, change its plan, manage its branches and
 * academic years. Not granted to platform_admin.
 */
export function canManageTenants(role) {
  return PLATFORM_WRITE_ROLES.has(role);
}

/**
 * Sign in as one of a school's users.
 *
 * Deliberately its own question rather than part of canManageTenants, even
 * though the two currently answer the same. It is the only action in this
 * console that reads children's records, and the access model records a
 * decision that it stays separate so it can be granted — or refused — on its
 * own terms later.
 */
export function canImpersonateTenant(role) {
  return PLATFORM_WRITE_ROLES.has(role);
}

/**
 * See the Staged Releases and Release & Build pages. Mirrors the backend's
 * authorize("developer", "super_admin") on GET /api/releases/*. Not granted
 * to platform_admin.
 */
export function canViewReleases(role) {
  return PLATFORM_WRITE_ROLES.has(role);
}

/**
 * Promote or roll back a module. That changes what EVERY tenant runs, so it
 * is developer only, super_admin included in the refusal. Mirrors the
 * backend's developerOnly guard on POST /api/releases/promote and /rollback.
 */
export function canPromoteReleases(role) {
  return role === "developer";
}

// ── Route keys (must match backend ROLE_PERMISSIONS keys exactly) ─────────────
export const ROUTES = {
  DASHBOARD:             "dashboard",
  STUDENTS:              "students",
  ATTENDANCE:            "attendance",
  NAP_TRACKER:           "nap-tracker",
  FOOD_MENU:             "food-menu",
  FOOD_CONSUMPTION:      "food-consumption",
  CARE_HYGIENE:          "care-hygiene",
  MEDICATION:            "medication",
  PARENT_CHAT:           "parent-chat",
  PARENT_CHECKIN:        "parent-checkin",
  PICKUP_AUTHORIZATION:  "pickup-authorization",
  PICKUP_HISTORY:        "pickup-history",
  PROFILE:               "profile",
  SETTINGS:              "settings",
  ROLES_PERMISSIONS:     "roles-permissions",
  DEV_TOOLS:             "dev-tools",
  HOLIDAYS:              "holidays",
  NOTICES:               "notices",
  ANNOUNCEMENTS:         "announcements",
  EVENTS:                "events",
  PTM:                   "ptm",
  INCIDENTS:             "incidents",
  QR_MANAGEMENT:                 "qr-management",
  STAFF_CHECKOUT:                "staff-checkout",
  CCTV:                          "cctv",
  ACADEMICS_CLASSES:             "academics-classes",
  ACADEMICS_BATCHES:             "academics-batches",
  ACADEMICS_TEACHER_ALLOCATION:  "academics-teacher-allocation",
  ACADEMICS_CLASSROOM_ALLOCATION:"academics-classroom-allocation",
  ACADEMICS_STUDENT_ALLOCATION:  "academics-student-allocation",
  FAMILIES:                      "families",
  CHILD_JOURNEY:                 "child-journey",
  CERTIFICATES:                  "certificates",
  BILLING:                       "billing",
  VISITORS:                      "visitors",
  CONSENT_FORMS:                 "consent-forms",
  LESSON_PLANS:                  "lesson-plans",
  HOME_ACTIVITIES:               "home-activities",
  TIMETABLE:                     "timetable",
  TRANSPORT:                     "transport",
  VACCINATION_GROWTH:            "vaccination-growth",
  ASSESSMENTS:                   "assessments",
  ADMISSIONS:                    "admissions",
  REPORT_CENTER:                 "report-center",
  MULTI_BRANCH:                  "multi-branch",
  MY_FRANCHISE:                  "my-franchise",
  EXPENSE_PROFIT:                "expense-profit",
  INVENTORY:                     "inventory",
  REEL_MAKER:                    "reel-maker",
  WHATSAPP_SMS:                  "whatsapp-sms",
  FEE_ADJUSTMENTS:               "fee-adjustments",
  EXTRA_HOURS:                   "extra-hours",
  TENANT_MANAGEMENT:             "tenant-management",
  STAFF_DASHBOARD:               "staff-dashboard",
  STAFF_MANAGEMENT:              "staff-management",
  DEPARTMENTS:                   "departments",
  DESIGNATIONS:                  "designations",
  STAFF_ATTENDANCE:              "staff-attendance",
  STAFF_ATTENDANCE_MANAGE:       "staff-attendance-manage",
  STAFF_SHIFTS:                  "staff-shifts",
  STAFF_LEAVE:                   "staff-leave",
  STAFF_LEAVE_APPROVE:           "staff-leave-approve",
  STAFF_LEAVE_TYPES:             "staff-leave-types",
  STAFF_CHECKLISTS:              "staff-checklists",
  STAFF_CHECKLISTS_MANAGE:       "staff-checklists-manage",
  STAFF_HIRING:                  "staff-hiring",
  STAFF_TRAINING:                "staff-training",
  STAFF_TRAINING_MANAGE:         "staff-training-manage",
  STAFF_PAYROLL:                 "staff-payroll",
  STAFF_PAYROLL_PROCESS:         "staff-payroll-process",
  STAFF_PERFORMANCE:             "staff-performance",
  STAFF_PERFORMANCE_MANAGE:      "staff-performance-manage",
  // (one per screen, matching the app's existing per-page routeKey convention),
  // Recurring Billing Scheduler (M3.5) — deliberately NOT added to any
  // (developer/super_admin) reach it via their existing "*" wildcard;
  // matching the backend's bypass-only route guard exactly — this is a
};
// is added separately per-role below since backend excludes center_admin from it.

// ── Permission map: role → array of allowed routeKeys ─────────────────────────
// Bypass roles (developer, super_admin) don't need entries here but are
// included with ["*"] so the backend token carries the correct value.
export const ROLE_PERMISSIONS = {
  developer: ["*"],     // bypass — entry exists for JWT payload only

  super_admin: ["*"],   // bypass — same

  admin: [              // alias for center_admin
    ROUTES.DASHBOARD, ROUTES.STUDENTS, ROUTES.ATTENDANCE, ROUTES.NAP_TRACKER, ROUTES.FOOD_MENU,
    ROUTES.FOOD_CONSUMPTION, ROUTES.CARE_HYGIENE, ROUTES.MEDICATION, ROUTES.PARENT_CHAT,
    ROUTES.PARENT_CHECKIN, ROUTES.PICKUP_AUTHORIZATION, ROUTES.PICKUP_HISTORY,
    ROUTES.STAFF_CHECKOUT,
    ROUTES.PROFILE, ROUTES.SETTINGS, ROUTES.ROLES_PERMISSIONS,
    ROUTES.HOLIDAYS, ROUTES.NOTICES, ROUTES.ANNOUNCEMENTS, ROUTES.EVENTS, ROUTES.PTM, ROUTES.INCIDENTS, ROUTES.QR_MANAGEMENT, ROUTES.CCTV,
    ROUTES.ACADEMICS_CLASSES, ROUTES.ACADEMICS_BATCHES,
    ROUTES.ACADEMICS_TEACHER_ALLOCATION, ROUTES.ACADEMICS_CLASSROOM_ALLOCATION,
    ROUTES.ACADEMICS_STUDENT_ALLOCATION,
    ROUTES.FAMILIES,
    ROUTES.CHILD_JOURNEY, ROUTES.CERTIFICATES, ROUTES.BILLING, ROUTES.VISITORS, ROUTES.CONSENT_FORMS, ROUTES.LESSON_PLANS, ROUTES.HOME_ACTIVITIES, ROUTES.TIMETABLE, ROUTES.TRANSPORT, ROUTES.VACCINATION_GROWTH, ROUTES.ASSESSMENTS, ROUTES.ADMISSIONS, ROUTES.REPORT_CENTER, ROUTES.EXPENSE_PROFIT, ROUTES.INVENTORY, ROUTES.FEE_ADJUSTMENTS, ROUTES.EXTRA_HOURS, ROUTES.REEL_MAKER, ROUTES.WHATSAPP_SMS,
    ROUTES.STAFF_DASHBOARD, ROUTES.STAFF_MANAGEMENT,
    ROUTES.STAFF_ATTENDANCE, ROUTES.STAFF_ATTENDANCE_MANAGE, ROUTES.STAFF_SHIFTS,
    ROUTES.STAFF_LEAVE, ROUTES.STAFF_LEAVE_APPROVE, ROUTES.STAFF_LEAVE_TYPES,
    ROUTES.STAFF_PAYROLL, ROUTES.STAFF_PAYROLL_PROCESS,
    ROUTES.STAFF_PERFORMANCE, ROUTES.STAFF_PERFORMANCE_MANAGE,
    ROUTES.STAFF_CHECKLISTS, ROUTES.STAFF_CHECKLISTS_MANAGE,
    ROUTES.STAFF_HIRING, ROUTES.STAFF_TRAINING, ROUTES.STAFF_TRAINING_MANAGE,
  ],

  center_admin: [
    ROUTES.DASHBOARD, ROUTES.STUDENTS, ROUTES.ATTENDANCE, ROUTES.NAP_TRACKER, ROUTES.FOOD_MENU,
    ROUTES.FOOD_CONSUMPTION, ROUTES.CARE_HYGIENE, ROUTES.MEDICATION, ROUTES.PARENT_CHAT,
    ROUTES.PARENT_CHECKIN, ROUTES.PICKUP_AUTHORIZATION, ROUTES.PICKUP_HISTORY,
    ROUTES.STAFF_CHECKOUT,
    ROUTES.PROFILE, ROUTES.SETTINGS, ROUTES.ROLES_PERMISSIONS,
    ROUTES.HOLIDAYS, ROUTES.NOTICES, ROUTES.ANNOUNCEMENTS, ROUTES.EVENTS, ROUTES.PTM, ROUTES.INCIDENTS, ROUTES.QR_MANAGEMENT, ROUTES.CCTV,
    ROUTES.ACADEMICS_CLASSES, ROUTES.ACADEMICS_BATCHES,
    ROUTES.ACADEMICS_TEACHER_ALLOCATION, ROUTES.ACADEMICS_CLASSROOM_ALLOCATION,
    ROUTES.ACADEMICS_STUDENT_ALLOCATION,
    ROUTES.FAMILIES,
    ROUTES.CHILD_JOURNEY, ROUTES.CERTIFICATES, ROUTES.BILLING, ROUTES.VISITORS, ROUTES.CONSENT_FORMS, ROUTES.LESSON_PLANS, ROUTES.HOME_ACTIVITIES, ROUTES.TIMETABLE, ROUTES.TRANSPORT, ROUTES.VACCINATION_GROWTH, ROUTES.ASSESSMENTS, ROUTES.ADMISSIONS, ROUTES.REPORT_CENTER, ROUTES.EXPENSE_PROFIT, ROUTES.INVENTORY, ROUTES.FEE_ADJUSTMENTS, ROUTES.EXTRA_HOURS, ROUTES.REEL_MAKER, ROUTES.WHATSAPP_SMS,
    ROUTES.STAFF_DASHBOARD, ROUTES.STAFF_MANAGEMENT,
    ROUTES.STAFF_ATTENDANCE, ROUTES.STAFF_ATTENDANCE_MANAGE, ROUTES.STAFF_SHIFTS,
    ROUTES.STAFF_LEAVE, ROUTES.STAFF_LEAVE_APPROVE, ROUTES.STAFF_LEAVE_TYPES,
    ROUTES.STAFF_PAYROLL, ROUTES.STAFF_PAYROLL_PROCESS,
    ROUTES.STAFF_PERFORMANCE, ROUTES.STAFF_PERFORMANCE_MANAGE,
    ROUTES.STAFF_CHECKLISTS, ROUTES.STAFF_CHECKLISTS_MANAGE,
    ROUTES.STAFF_HIRING, ROUTES.STAFF_TRAINING, ROUTES.STAFF_TRAINING_MANAGE,
    // deliberately excludes center_admin (server-validated, not client-trusted).
  ],

  // center_owner — same privilege as center_admin; separate role for clarity
  center_owner: [
    ROUTES.DASHBOARD, ROUTES.STUDENTS, ROUTES.ATTENDANCE, ROUTES.NAP_TRACKER, ROUTES.FOOD_MENU,
    ROUTES.FOOD_CONSUMPTION, ROUTES.CARE_HYGIENE, ROUTES.MEDICATION, ROUTES.PARENT_CHAT,
    ROUTES.PARENT_CHECKIN, ROUTES.PICKUP_AUTHORIZATION, ROUTES.PICKUP_HISTORY,
    ROUTES.STAFF_CHECKOUT,
    ROUTES.PROFILE, ROUTES.SETTINGS, ROUTES.ROLES_PERMISSIONS,
    ROUTES.HOLIDAYS, ROUTES.NOTICES, ROUTES.ANNOUNCEMENTS, ROUTES.EVENTS, ROUTES.PTM, ROUTES.INCIDENTS, ROUTES.QR_MANAGEMENT, ROUTES.CCTV,
    ROUTES.ACADEMICS_CLASSES, ROUTES.ACADEMICS_BATCHES,
    ROUTES.ACADEMICS_TEACHER_ALLOCATION, ROUTES.ACADEMICS_CLASSROOM_ALLOCATION,
    ROUTES.ACADEMICS_STUDENT_ALLOCATION,
    ROUTES.FAMILIES,
    ROUTES.CHILD_JOURNEY, ROUTES.CERTIFICATES, ROUTES.BILLING, ROUTES.VISITORS, ROUTES.CONSENT_FORMS, ROUTES.LESSON_PLANS, ROUTES.HOME_ACTIVITIES, ROUTES.TIMETABLE, ROUTES.TRANSPORT, ROUTES.VACCINATION_GROWTH, ROUTES.ASSESSMENTS, ROUTES.ADMISSIONS, ROUTES.REPORT_CENTER, ROUTES.EXPENSE_PROFIT, ROUTES.INVENTORY, ROUTES.FEE_ADJUSTMENTS, ROUTES.EXTRA_HOURS, ROUTES.REEL_MAKER, ROUTES.WHATSAPP_SMS,
    ROUTES.STAFF_DASHBOARD, ROUTES.STAFF_MANAGEMENT,
    ROUTES.STAFF_ATTENDANCE, ROUTES.STAFF_ATTENDANCE_MANAGE, ROUTES.STAFF_SHIFTS,
    ROUTES.STAFF_LEAVE, ROUTES.STAFF_LEAVE_APPROVE, ROUTES.STAFF_LEAVE_TYPES,
    ROUTES.STAFF_PAYROLL, ROUTES.STAFF_PAYROLL_PROCESS,
    ROUTES.STAFF_PERFORMANCE, ROUTES.STAFF_PERFORMANCE_MANAGE,
    ROUTES.STAFF_CHECKLISTS, ROUTES.STAFF_CHECKLISTS_MANAGE,
    ROUTES.STAFF_HIRING, ROUTES.STAFF_TRAINING, ROUTES.STAFF_TRAINING_MANAGE,
    // Multi-branch dashboard: owners only, not center_admin (Dec 2026 scope).
    ROUTES.MULTI_BRANCH,
    // My Franchise: the agreement is with the owner, so owners only.
    ROUTES.MY_FRANCHISE,
  ],

  teacher: [
    ROUTES.DASHBOARD, ROUTES.ATTENDANCE, ROUTES.NAP_TRACKER, ROUTES.FOOD_MENU,
    ROUTES.FOOD_CONSUMPTION, ROUTES.CARE_HYGIENE, ROUTES.MEDICATION, ROUTES.PARENT_CHAT, ROUTES.STUDENTS, ROUTES.PARENT_CHECKIN,
    ROUTES.STAFF_CHECKOUT, ROUTES.CCTV,    // Live View — classroom-scoped in resolver
    ROUTES.PROFILE, ROUTES.HOLIDAYS, ROUTES.NOTICES, ROUTES.ANNOUNCEMENTS, ROUTES.EVENTS, ROUTES.PTM, ROUTES.INCIDENTS,
    ROUTES.ACADEMICS_CLASSES, ROUTES.ACADEMICS_BATCHES,
    ROUTES.ACADEMICS_STUDENT_ALLOCATION,
    ROUTES.CHILD_JOURNEY, ROUTES.CERTIFICATES,
    ROUTES.CONSENT_FORMS,   // Forms & Consent — sees who has signed, reminds the rest
    ROUTES.LESSON_PLANS,    // Lesson Plans — plans the class's weeks, ticks and shares them
    ROUTES.HOME_ACTIVITIES, // Home activities — sends the class ideas to try at home
    ROUTES.TIMETABLE,       // Timetable — reads the class's daily schedule
    ROUTES.TRANSPORT,       // Transport — runs a van trip as the attendant
    ROUTES.VACCINATION_GROWTH, // Vaccination & growth — measures the class, records doses from the card
    ROUTES.ASSESSMENTS,     // Assessments — rates the class, writes remarks, submits reports
    // Self-service: view own attendance/leave/payslip/performance
    ROUTES.STAFF_ATTENDANCE, ROUTES.STAFF_LEAVE, ROUTES.STAFF_PAYROLL, ROUTES.STAFF_PERFORMANCE,
    ROUTES.STAFF_CHECKLISTS,  // Staff Checklists — ticks the duty lists assigned to them
    ROUTES.STAFF_TRAINING,    // Staff Training — own training, certificates and courses
  ],

  accountant: [
    ROUTES.DASHBOARD,
    ROUTES.STUDENTS, ROUTES.PROFILE,
    // The finance specialist. The reversal tier (void / credit note / payment
    // reversal) is gated on the billing.delete capability, not on this
    // routeKey, and the API enforces it independently with authorize().
    ROUTES.BILLING,
    ROUTES.STAFF_CHECKLISTS,  // Staff Checklists — ticks the duty lists assigned to them
    ROUTES.STAFF_TRAINING,    // Staff Training — own training, certificates and courses
  ],

  reception: [
    ROUTES.DASHBOARD, ROUTES.STUDENTS, ROUTES.ATTENDANCE, ROUTES.PARENT_CHECKIN,
    ROUTES.PICKUP_AUTHORIZATION, ROUTES.PICKUP_HISTORY,
    ROUTES.STAFF_CHECKOUT,
    ROUTES.VISITORS,      // Visitor Management — the front desk's gate log
    ROUTES.TRANSPORT,     // Transport — runs a van trip as the attendant
    ROUTES.VACCINATION_GROWTH, // Vaccination & growth — collects cards, records and verifies doses
    ROUTES.PROFILE,
    // Front desk: reads what a family owes and records the cash or UPI just
    // handed over at pickup. Raising invoices needs billing.edit, which this
    // role does not hold.
    ROUTES.BILLING,
    ROUTES.STAFF_CHECKLISTS,  // Staff Checklists — ticks the duty lists assigned to them
    ROUTES.STAFF_TRAINING,    // Staff Training — own training, certificates and courses
  ],

  // Parent Module V1 — CCTV & self check-in intentionally excluded.
  parent: [
    ROUTES.DASHBOARD, ROUTES.PROFILE,
  ],
};

// ── Home route after login ─────────────────────────────────────────────────────
export const ROLE_HOME = {
  developer:    "/super-admin/tenants",
  super_admin:  "/super-admin/tenants",
  admin:        "/",
  center_admin: "/",
  center_owner: "/",
  teacher:      "/child-presence",
  accountant:   "/dashboard",
  reception:    "/",
  parent:       "/parent-home",
};

// ── Display labels ─────────────────────────────────────────────────────────────
export const ROLE_LABELS = {
  developer:    "Developer",
  super_admin:  "Super Admin",
  admin:        "Admin",
  center_admin: "Center Admin",
  center_owner: "Center Owner",
  teacher:      "Teacher",
  accountant:   "Accountant",
  reception:    "Reception",
  parent:       "Parent",
};

// ── Role hierarchy (highest privilege first) ──────────────────────────────────
// Used by the developer debug panel role switcher.
export const ROLE_HIERARCHY = [
  "developer",
  "super_admin",
  "admin",
  "center_admin",
  "center_owner",
  "teacher",
  "accountant",
  "reception",
  "parent",
];

// ── Core permission check ─────────────────────────────────────────────────────

/**
 * The canonical permission check used everywhere in the frontend.
 *
 * Rules (evaluated in order):
 *   1. developer / super_admin → ALWAYS true  (no further checks)
 *   2. permissions includes "*" → true
 *   3. permissions includes routeKey → true
 *   4. otherwise → false
 *
 * @param {string}   role        — current effective role
 * @param {string[]} permissions — array from JWT / AuthContext
 * @param {string}   routeKey    — the key to check
 * @returns {boolean}
 */
export function checkPermission(role, permissions, routeKey) {
  // Rule 1 — bypass roles never get blocked
  if (isBypassRole(role)) return true;

  // Rule 2 — wildcard grant
  if (permissions?.includes("*")) return true;

  // Rule 3 — explicit route grant
  if (routeKey && permissions?.includes(routeKey)) return true;

  return false;
}

/**
 * Get permissions for a given role (for dev panel simulation).
 * @param {string} role
 * @returns {string[]}
 */
export function getPermissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || [];
}
