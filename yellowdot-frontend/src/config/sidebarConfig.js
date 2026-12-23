/**
 * sidebarConfig.js — Yellow Dot centralized sidebar menu configuration
 * ─────────────────────────────────────────────────────────────────────
 * Single source of truth for:
 *   - Menu groups and items (for all staff roles)
 *   - Parent-only simplified menu
 *   - Per-item: path, routeKey, icon name, badge type
 *   - Section collapse defaults
 *   - Developer-only section
 *
 * Icon names map to the ICONS object in Sidebar.jsx.
 * routeKey values must match ROUTES in permissions.js exactly.
 *
 * Adding a new page:
 *   1. Add its routeKey to ROUTES in permissions.js
 *   2. Add its permissions to ROLE_PERMISSIONS in permissions.js
 *   3. Add its route in App.jsx
 *   4. Add its menu item here
 */

import { ROUTES } from "./permissions";
import { sectionMatchPaths } from "./staffSections";

// ── Badge types ───────────────────────────────────────────────────────────────
// Items can carry a static badge or a dynamic badge key resolved at runtime.
export const BADGE_TYPES = {
  LIVE:    "live",    // pulsing red "LIVE" pill
  NEW:     "new",     // blue "NEW" pill
  COUNT:   "count",   // numeric count badge (value from badgeCounts map)
  SOON:    "soon",    // yellow "SOON" pill
};

// ── Staff menu groups ─────────────────────────────────────────────────────────
// Each group is shown as a labeled, optionally-collapsible section.
// Items filtered by can(routeKey) at render time.
//
// Fields:
//   id          — unique group identifier (used for localStorage persistence)
//   label       — displayed section label
//   collapsible — whether the header can be clicked to collapse the section
//   defaultOpen — initial open state (overridden by localStorage)
//   devOnly     — only shown when isBypassRole(effectiveRole) is true
//   items[]
//     id         — unique item identifier
//     label      — nav item label
//     path       — router path to navigate to (null = action-only items)
//     routeKey   — permission key from ROUTES (undefined = always visible)
//     icon       — key into the ICONS map in Sidebar.jsx
//     exact      — if true, active only on exact path match (use for "/")
//     badge      — static badge: one of BADGE_TYPES values
//     badgeKey   — dynamic badge: key into runtime badgeCounts map
//     matchPaths — extra paths that also trigger the active state

export const SIDEBAR_GROUPS = [
  // ── Overview ───────────────────────────────────────────────────────────────
  {
    id:          "overview",
    label:       "Overview",
    collapsible: false,       // always expanded, no toggle
    defaultOpen: true,
    items: [
      {
        id:       "live_dashboard",
        label:    "Live Dashboard",
        path:     "/live-dashboard",
        routeKey: ROUTES.DASHBOARD,
        icon:     "Home",
      },
      {
        id:       "quick_nav",
        label:    "Control Center",
        path:     "/quick-navigation",
        routeKey: ROUTES.DASHBOARD,
        icon:     "Grid",
      },
      {
        // D1, Dashboard experience review (2026-07-31): the new Widget Engine
        // dashboard (pages/Dashboard.jsx) was fully built and routed but had
        // no sidebar entry, reachable only by direct URL or ⌘K — the same
        // class of gap Care's C2 fixed the same day. Labelled "Insights"
        // rather than reusing "Dashboard" — that word already names three
        // other things in this sidebar (Live Dashboard, Staff Management ›
        // Dashboard, Finance › Dashboard), a collision the original staff UX
        // review already flagged (C8); this page's own docblock calls itself
        // "insights only," so that's what it's labelled here instead of
        // adding a fourth "Dashboard".
        id:       "insights",
        label:    "Insights",
        path:     "/dashboard",
        routeKey: ROUTES.DASHBOARD,
        icon:     "TrendingUp",
      },
      {
        // C2, Care experience review (2026-07-31): /care was fully built and
        // routed but had no sidebar entry at all, reachable only by direct
        // URL or ⌘K — the same class of gap the staff UX review found and
        // fixed for Attendance/Pickup Authorization (C4/C5, 2026-07-30).
        id:       "care",
        label:    "Care",
        path:     "/care",
        routeKey: ROUTES.DASHBOARD,
        icon:     "CheckSquare",
      },
      {
        // Desktop only: the phone app never renders this sidebar, the Care
        // tab lists only modules with surfaces.care (this has none), and the
        // page itself asks for a computer on a phone-sized screen.
        id:          "report_center",
        label:       "Report Center",
        path:        "/report-center",
        routeKey:    ROUTES.REPORT_CENTER,
        icon:        "FileBarChart",
        desktopOnly: true,
      },
      {
        // Owners only, desktop only — same reasons as Report Center above.
        id:          "multi_branch",
        label:       "Multi-branch Dashboard",
        path:        "/multi-branch",
        routeKey:    ROUTES.MULTI_BRANCH,
        icon:        "Network",
        desktopOnly: true,
      },
    ],
  },

  // ── People ─────────────────────────────────────────────────────────────────
  {
    id:          "people",
    label:       "People",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:         "students",
        label:      "Students",
        path:       "/students",
        routeKey:   ROUTES.STUDENTS,
        icon:       "Users",
        matchPaths: ["/add-student", "/edit-student", "/student-profile"],
      },
      {
        id:       "admissions",
        label:    "Admissions",
        path:     "/admissions",
        routeKey: ROUTES.ADMISSIONS,
        icon:     "UserPlus",
      },
      {
        // Desktop only, like Discounts & GST: it links children for billing.
        id:          "families",
        label:       "Families",
        path:        "/families",
        routeKey:    ROUTES.FAMILIES,
        icon:        "HeartHandshake",
        desktopOnly: true,
        matchPaths:  ["/families/"],
      },

      {
        id:       "roles_permissions",
        label:    "Roles & Permissions",
        path:     "/roles-permissions",
        routeKey: ROUTES.ROLES_PERMISSIONS,
        icon:     "Shield",
      },
    ],
  },

  // ── Staff ──────────────────────────────────────────────────────────────────
  // One entry per area. The pages inside an area (Today, Calendar, Reports,
  // Leave Types, Salary Structures, KPIs…) are tabs on that area's pages —
  // see config/staffSections.js. This section used to list all 30 pages.
  {
    id:          "staff_management",
    label:       "Staff",
    collapsible: true,
    defaultOpen: true,
    items: [
      { id: "staff_dashboard",      label: "Staff Overview", path: "/staff/dashboard",   routeKey: ROUTES.STAFF_DASHBOARD,   icon: "Home" },
      { id: "staff_employees",      label: "Employees",      path: "/staff/employees",   routeKey: ROUTES.STAFF_MANAGEMENT,  icon: "UserCheck",    matchPaths: sectionMatchPaths("employees") },
      { id: "attendance_dashboard", label: "Attendance",     path: "/staff/attendance",  routeKey: ROUTES.STAFF_ATTENDANCE,  icon: "CheckSquare",  matchPaths: sectionMatchPaths("attendance") },
      { id: "leave_dashboard",      label: "Leave",          path: "/staff/leave",       routeKey: ROUTES.STAFF_LEAVE,       icon: "CalendarDays", matchPaths: sectionMatchPaths("leave") },
      { id: "staff_checklists",     label: "Checklists",     path: "/staff/checklists",  routeKey: ROUTES.STAFF_CHECKLISTS,  icon: "ListChecks" },
      { id: "payroll_dashboard",    label: "Payroll",        path: "/staff/payroll",     routeKey: ROUTES.STAFF_PAYROLL,     icon: "CreditCard",   matchPaths: sectionMatchPaths("payroll") },
      { id: "perf_dashboard",       label: "Performance",    path: "/staff/performance", routeKey: ROUTES.STAFF_PERFORMANCE, icon: "BarChart2",    matchPaths: sectionMatchPaths("performance") },
    ],
  },

  // ── Academics ──────────────────────────────────────────────────────────────
  {
    id:          "academics",
    label:       "Academics",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:       "academics_classes",
        label:    "Classes",
        path:     "/academics/classes",
        routeKey: ROUTES.ACADEMICS_CLASSES,
        icon:     "BookOpen",
      },
      {
        id:       "academics_batches",
        label:    "Batches",
        path:     "/academics/batches",
        routeKey: ROUTES.ACADEMICS_BATCHES,
        icon:     "Layers",
      },
      {
        id:       "academics_teacher_allocation",
        label:    "Teacher Allocation",
        path:     "/academics/teacher-allocation",
        routeKey: ROUTES.ACADEMICS_TEACHER_ALLOCATION,
        icon:     "Briefcase",
      },
      {
        id:       "academics_classroom_allocation",
        label:    "Classroom Allocation",
        path:     "/academics/classroom-allocation",
        routeKey: ROUTES.ACADEMICS_CLASSROOM_ALLOCATION,
        icon:     "Grid",
      },
      {
        id:       "academics_student_allocation",
        label:    "Student Enrollment",
        path:     "/academics/student-allocation",
        routeKey: ROUTES.ACADEMICS_STUDENT_ALLOCATION,
        icon:     "UserCheck",
      },
      {
        id:       "timetable",
        label:    "Timetable",
        path:     "/timetable",
        routeKey: ROUTES.TIMETABLE,
        icon:     "CalendarClock",
      },
      {
        id:       "lesson-plans",
        label:    "Lesson Plans",
        path:     "/lesson-plans",
        routeKey: ROUTES.LESSON_PLANS,
        icon:     "NotebookPen",
      },
      {
        id:       "assessments",
        label:    "Assessments",
        path:     "/assessments",
        routeKey: ROUTES.ASSESSMENTS,
        icon:     "ClipboardCheck",
      },
    ],
  },




  // ── Daily Ops ──────────────────────────────────────────────────────────────
  {
    id:          "daily_ops",
    label:       "Daily Ops",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:       "nap_tracker",
        label:    "Nap Tracker",
        path:     "/nap-tracker",
        routeKey: ROUTES.NAP_TRACKER,
        icon:     "Moon",
      },
      {
        id:       "food_menu",
        label:    "Food Menu",
        path:     "/food-menu",
        routeKey: ROUTES.FOOD_MENU,
        icon:     "Utensils",
      },
      {
        id:       "food_log",
        label:    "Consumption Log",
        path:     "/food-consumption",
        routeKey: ROUTES.FOOD_CONSUMPTION,
        icon:     "ClipboardList",
      },
      {
        id:       "care_hygiene",
        label:    "Care & Hygiene",
        path:     "/care-hygiene",
        routeKey: ROUTES.CARE_HYGIENE,
        icon:     "Heart",
      },
      {
        id:       "medication",
        label:    "Medication Log",
        path:     "/medication",
        routeKey: ROUTES.MEDICATION,
        icon:     "Pill",
      },
      {
        id:       "transport",
        label:    "Transport",
        path:     "/transport",
        routeKey: ROUTES.TRANSPORT,
        icon:     "Bus",
      },
      {
        // Teachers measure on the phone; parents see vaccines and growth in their app.
        id:       "vaccination-growth",
        label:    "Vaccination & Growth",
        path:     "/vaccination-growth",
        routeKey: ROUTES.VACCINATION_GROWTH,
        icon:     "Syringe",
      },
      {
        // Desktop only, like Expense & Profit. Parents order from the store
        // in their own app (Daily Care → School Store).
        id:          "inventory",
        label:       "Inventory & Store",
        path:        "/inventory",
        routeKey:    ROUTES.INVENTORY,
        icon:        "Boxes",
        desktopOnly: true,
      },
    ],
  },

  // ── Communications ────────────────────────────────────────────────────────
  {
    id:          "communications",
    label:       "Communications",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:       "holidays",
        label:    "Holidays",
        path:     "/holidays",
        routeKey: ROUTES.HOLIDAYS,
        icon:     "CalendarDays",
      },
      {
        id:       "notices",
        label:    "Notices",
        path:     "/notices",
        routeKey: ROUTES.NOTICES,
        icon:     "Bell",
      },
      {
        id:       "announcements",
        label:    "Announcements",
        path:     "/announcements",
        routeKey: ROUTES.ANNOUNCEMENTS,
        icon:     "Megaphone",
      },
      {
        id:       "parent-chat",
        label:    "Parent Chat",
        path:     "/chat",
        routeKey: ROUTES.PARENT_CHAT,
        icon:     "MessageCircle",
      },
      {
        id:       "events",
        label:    "Events",
        path:     "/events",
        routeKey: ROUTES.EVENTS,
        icon:     "CalendarCheck",
      },
      {
        id:       "ptm",
        label:    "PTM",
        path:     "/ptm",
        routeKey: ROUTES.PTM,
        icon:     "UsersRound",
      },
      {
        id:       "consent-forms",
        label:    "Forms & Consent",
        path:     "/consent-forms",
        routeKey: ROUTES.CONSENT_FORMS,
        icon:     "FileSignature",
      },
      {
        // Owners/admins: photos and videos into a 9:16 reel, made in the browser.
        id:       "reel-maker",
        label:    "Reel Maker",
        path:     "/reel-maker",
        routeKey: ROUTES.REEL_MAKER,
        icon:     "Clapperboard",
      },
    ],
  },

  // ── Child Journey ─────────────────────────────────────────────────────────
  {
    id:          "child_journey",
    label:       "Child Journey",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:         "child_journey_dashboard",
        label:      "Child Journey",
        path:       "/child-journey",
        routeKey:   ROUTES.CHILD_JOURNEY,
        icon:       "BookOpen",
        matchPaths: ["/child-journey/"],
      },
      {
        // Sits beside Child Journey rather than under Academics: a certificate
        // is an output of the child's record, and this is where staff already
        // come to look at what a child has done.
        id:         "certificates",
        label:      "Certificates",
        path:       "/certificates",
        routeKey:   ROUTES.CERTIFICATES,
        icon:       "Award",
        matchPaths: ["/certificates/"],
      },
    ],
  },

  // ── Billing & Payments ─────────────────────────────────────────────────────
  // Its own group rather than an item under People or System: fees are a daily
  // destination for the owner, the accountant and the front desk, and the three
  // screens here are read in a fixed order (what is owed → the bills → the
  // catalogue), which a flat item cannot express.
  {
    id:          "billing",
    label:       "Billing & Payments",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:         "billing_overview",
        label:      "Billing",
        path:       "/billing",
        routeKey:   ROUTES.BILLING,
        icon:       "Wallet",
        exact:      true,
      },
      {
        id:         "billing_invoices",
        label:      "Invoices",
        path:       "/billing/invoices",
        routeKey:   ROUTES.BILLING,
        icon:       "Receipt",
        matchPaths: ["/billing/invoices", "/billing/receipts"],
      },
      {
        id:         "billing_plans",
        label:      "Fee Plans",
        path:       "/billing/plans",
        routeKey:   ROUTES.BILLING,
        icon:       "ListChecks",
      },
      {
        // Desktop only, like Report Center: the phone app never renders this
        // sidebar, the Care tab lists only modules with surfaces.care (this
        // has none), and the page asks for a computer on a phone-sized screen.
        id:          "expense_profit",
        label:       "Expense & Profit",
        path:        "/expense-profit",
        routeKey:    ROUTES.EXPENSE_PROFIT,
        icon:        "PiggyBank",
        desktopOnly: true,
      },
      {
        // Desktop only, like Expense & Profit.
        id:          "fee_adjustments",
        label:       "Discounts & GST",
        path:        "/fee-adjustments",
        routeKey:    ROUTES.FEE_ADJUSTMENTS,
        icon:        "BadgePercent",
        desktopOnly: true,
      },
    ],
  },

  // ── Safety & Compliance ────────────────────────────────────────────────────
  // Permanently expanded — child-safety-critical (Incident Reports, Gate
  // Register). A collapsed state here silently hides both items with zero
  // code/RBAC/deploy signal; see the Gate Register visibility investigation
  // (2026-07-14) for the incident this prevents.
  {
    id:          "presence_safety",
    label:       "Safety & Compliance",
    collapsible: false,
    defaultOpen: true,
    items: [
      {
        id:       "incidents",
        label:    "Incident Reports",
        path:     "/incidents",
        routeKey: ROUTES.INCIDENTS,
        icon:     "AlertTriangle",
      },
      // Attendance is kept here; there is no separate attendance screen.
      {
        id:       "child_presence",
        label:    "Gate Register",
        path:     "/child-presence",
        routeKey: ROUTES.ATTENDANCE,
        icon:     "UserCheck",
      },
      {
        id:       "visitors",
        label:    "Visitors",
        path:     "/visitors",
        routeKey: ROUTES.VISITORS,
        icon:     "IdCard",
      },
      // Same finding, second instance: Reception's highest-frequency screen,
      // previously reachable only via the Control Center grid.
      {
        id:       "pickup_authorization",
        label:    "Pickup Authorization",
        path:     "/pickup-authorization",
        routeKey: ROUTES.PICKUP_AUTHORIZATION,
        icon:     "Car",
      },
    ],
  },

  // ── Surveillance ─────────────────────────────────────────────────────────────
  // Dedicated infrastructure/security module. Future: Live View, Parent
  // Access, Audit Logs. Kept top-level (not under Presence & Safety).
  {
    id:          "surveillance",
    label:       "Surveillance",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:       "cctv",
        label:    "CCTV",
        path:     "/cctv",
        routeKey: ROUTES.CCTV,
        icon:     "Video",
      },
    ],
  },

  // ── System ─────────────────────────────────────────────────────────────────
  {
    id:          "system",
    label:       "System",
    collapsible: true,
    defaultOpen: true,
    items: [
      {
        id:         "settings",
        label:      "Settings",
        path:       "/settings",
        routeKey:   ROUTES.SETTINGS,
        icon:       "Settings",
        matchPaths: ["/settings/"],
      },
    ],
  },

  // ── Super Admin ────────────────────────────────────────────────────────────
  // Only rendered when role === super_admin or developer.
  {
    id:          "super_admin",
    label:       "Super Admin",
    collapsible: true,
    defaultOpen: true,
    superAdminOnly: true,  // handled in Sidebar.jsx same as devOnly
    // One doorway, not three. The console has its own shell and its own nav;
    // listing its pages here as well would put cross-tenant actions back in
    // the school sidebar, which is the thing being undone.
    items: [
      {
        id:       "tenant_management",
        label:    "Platform Console",
        path:     "/platform/tenants",
        routeKey: ROUTES.TENANT_MANAGEMENT,
        icon:     "Building2",
        matchPaths: ["/platform/"],
      },
    ],
  },

  // ── Developer ──────────────────────────────────────────────────────────────
  // Only rendered for isBypassRole roles (developer, super_admin).
  {
    id:          "developer",
    label:       "Developer",
    collapsible: true,
    defaultOpen: true,
    devOnly:     true,        // hidden for all non-bypass roles
    items: [
      // Role switcher is handled inline in DevPanel, not as a nav route.
      // Placeholder item to keep the group non-empty for rendering logic.
      {
        id:       "_dev_placeholder",
        label:    "Role Switcher",
        path:     null,       // no navigation — triggers dev panel
        icon:     "Sliders",
        devAction: "toggleDevPanel",
      },
      {
        id:       "module_explorer",
        label:    "Module Explorer",
        path:     "/dev/modules",
        routeKey: ROUTES.DEV_TOOLS,
        icon:     "Grid",
      },
    ],
  },
];

// ── Parent simplified menu ────────────────────────────────────────────────────
// Replaces the full grouped menu when effectiveRole === "parent".
// No sections, no collapsible — just a flat list of relevant links.
export const PARENT_MENU = [
  {
    id:       "pickup",
    label:    "Pickup History",
    path:     "/pickup-history",
    routeKey: ROUTES.PICKUP_HISTORY,
    icon:     "Car",
  },
];

// ── Section open-state localStorage helpers ───────────────────────────────────
const LS_KEY = "yd_sidebar_open";

export function getStoredSections() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "{}");
  } catch {
    return {};
  }
}

export function storeSectionState(groupId, isOpen) {
  try {
    const current = getStoredSections();
    localStorage.setItem(LS_KEY, JSON.stringify({ ...current, [groupId]: isOpen }));
  } catch { /* non-critical */ }
}

// ── Resolve initial open state for a group ────────────────────────────────────
// Stored user preference takes precedence over defaultOpen.
export function resolveInitialOpen(group) {
  const stored = getStoredSections();
  if (Object.prototype.hasOwnProperty.call(stored, group.id)) {
    return stored[group.id];
  }
  return group.defaultOpen ?? true;
}

/**
 * The groups a user can open, each with `visibleItems`. One rule for the
 * desktop sidebar and the phone app's "All modules" list. Developer-only groups
 * are left out; the sidebar draws those itself.
 */
export function visibleSidebarGroups({ can, effectiveRole, isBypass }) {
  return SIDEBAR_GROUPS
    .filter(g => !g.devOnly && (!g.superAdminOnly || effectiveRole === "super_admin" || isBypass))
    .map(g => ({ ...g, visibleItems: g.items.filter(i => !i.routeKey || isBypass || can(i.routeKey)) }))
    .filter(g => g.visibleItems.length > 0);
}
