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
import { PAGE_SECTIONS, sectionMatchPaths } from "./pageSections";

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
//     section    — pageSections.js id: the item stands for a set of tabs and
//                  opens the first one the user can see

export const SIDEBAR_GROUPS = [
  // ── Overview ──────────────────────────────────────────────────────────────
  {
    id:          "overview",
    label:       "Overview",
    collapsible: false,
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
      {
        // Owners only: the agreement and royalty statements from head office.
        id:          "my_franchise",
        label:       "My Franchise",
        path:        "/my-franchise",
        routeKey:    ROUTES.MY_FRANCHISE,
        icon:        "Building2",
      },
    ],
  },

  // ── Safety & Security ─────────────────────────────────────────────────────
  // Second, and permanently expanded: these are the daily gate screens and they are
  // child-safety-critical. A collapsed state here silently hides them with zero
  // code/RBAC/deploy signal; see the Gate Register visibility investigation
  // (2026-07-14) for the incident this prevents.
  {
    id:          "presence_safety",
    label:       "Safety & Security",
    collapsible: false,
    defaultOpen: true,
    items: [
      // Attendance is kept here; there is no separate attendance screen.
      {
        id:       "child_presence",
        label:    "Gate Register",
        path:     "/child-presence",
        routeKey: ROUTES.ATTENDANCE,
        icon:     "UserCheck",
      },
      {
        id:       "pickup_authorization",
        label:    "Pickup Authorization",
        path:     "/pickup-authorization",
        routeKey: ROUTES.PICKUP_AUTHORIZATION,
        icon:     "Car",
      },
      {
        id:       "visitors",
        label:    "Visitors",
        path:     "/visitors",
        routeKey: ROUTES.VISITORS,
        icon:     "IdCard",
      },
      {
        id:       "incidents",
        label:    "Incident Reports",
        path:     "/incidents",
        routeKey: ROUTES.INCIDENTS,
        icon:     "AlertTriangle",
      },
      {
        id:       "cctv",
        label:    "CCTV",
        path:     "/cctv",
        routeKey: ROUTES.CCTV,
        icon:     "Video",
      },
    ],
  },

  // ── Daily Ops ─────────────────────────────────────────────────────────────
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
    ],
  },

  // ── Children ──────────────────────────────────────────────────────────────
  // Everything about one child's record.
  {
    id:          "people",
    label:       "Children",
    collapsible: true,
    defaultOpen: false,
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
      {
        // Teachers measure on the phone; parents see vaccines and growth in their app.
        id:       "vaccination-growth",
        label:    "Vaccination & Growth",
        path:     "/vaccination-growth",
        routeKey: ROUTES.VACCINATION_GROWTH,
        icon:     "Syringe",
      },
    ],
  },

  // ── Academics ─────────────────────────────────────────────────────────────
  {
    id:          "academics",
    label:       "Academics",
    collapsible: true,
    defaultOpen: false,
    items: [
      {
        // Classes, Batches, both allocations and Student Enrollment are tabs.
        id:         "academics_classes",
        label:      "Classes",
        path:       "/academics/classes",
        routeKey:   ROUTES.ACADEMICS_CLASSES,
        icon:       "BookOpen",
        section:    "classes",
        matchPaths: sectionMatchPaths("classes"),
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
        id:       "home-activities",
        label:    "Home Activities",
        path:     "/home-activities",
        routeKey: ROUTES.HOME_ACTIVITIES,
        icon:     "House",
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

  // ── Communications ────────────────────────────────────────────────────────
  {
    id:          "communications",
    label:       "Communications",
    collapsible: true,
    defaultOpen: false,
    items: [
      {
        id:       "parent-chat",
        label:    "Parents Chat",
        path:     "/chat",
        routeKey: ROUTES.PARENT_CHAT,
        icon:     "MessageCircle",
      },
      {
        id:       "announcements",
        label:    "Announcements",
        path:     "/announcements",
        routeKey: ROUTES.ANNOUNCEMENTS,
        icon:     "Megaphone",
      },
      {
        id:       "notices",
        label:    "Notices",
        path:     "/notices",
        routeKey: ROUTES.NOTICES,
        icon:     "Bell",
      },
      {
        id:       "events",
        label:    "Events",
        path:     "/events",
        routeKey: ROUTES.EVENTS,
        icon:     "CalendarCheck",
      },
      {
        id:       "holidays",
        label:    "Holidays",
        path:     "/holidays",
        routeKey: ROUTES.HOLIDAYS,
        icon:     "CalendarDays",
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
      {
        id:          "whatsapp-sms",
        label:       "WhatsApp & SMS",
        path:        "/whatsapp-sms",
        routeKey:    ROUTES.WHATSAPP_SMS,
        icon:        "MessageSquareText",
        desktopOnly: true,
      },
    ],
  },

  // ── Staff ─────────────────────────────────────────────────────────────────
  // One entry per area. The pages inside an area (Today, Calendar, Reports,
  // Leave Types, Salary Structures, KPIs…) are tabs on that area's pages —
  // see config/pageSections.js. This section used to list all 30 pages.
  {
    id:          "staff_management",
    label:       "Staff",
    collapsible: true,
    defaultOpen: false,
    items: [
      { id: "staff_dashboard",      label: "Staff Overview", path: "/staff/dashboard",   routeKey: ROUTES.STAFF_DASHBOARD,   icon: "Home" },
      { id: "staff_employees",      label: "Employees",      path: "/staff/employees",   routeKey: ROUTES.STAFF_MANAGEMENT,  icon: "UserCheck",    matchPaths: sectionMatchPaths("employees") },
      { id: "attendance_dashboard", label: "Attendance",     path: "/staff/attendance",  routeKey: ROUTES.STAFF_ATTENDANCE,  icon: "CheckSquare",  matchPaths: sectionMatchPaths("attendance") },
      { id: "leave_dashboard",      label: "Leave",          path: "/staff/leave",       routeKey: ROUTES.STAFF_LEAVE,       icon: "CalendarDays", matchPaths: sectionMatchPaths("leave") },
      { id: "staff_checklists",     label: "Checklists",     path: "/staff/checklists",  routeKey: ROUTES.STAFF_CHECKLISTS,  icon: "ListChecks" },
      { id: "staff_training",       label: "Training",       path: "/staff/training",    routeKey: ROUTES.STAFF_TRAINING,    icon: "GraduationCap" },
      { id: "staff_hiring",         label: "Hiring",         path: "/staff/hiring",      routeKey: ROUTES.STAFF_HIRING,      icon: "UserPlus", desktopOnly: true },
      { id: "payroll_dashboard",    label: "Payroll",        path: "/staff/payroll",     routeKey: ROUTES.STAFF_PAYROLL,     icon: "CreditCard",   matchPaths: sectionMatchPaths("payroll") },
      { id: "perf_dashboard",       label: "Performance",    path: "/staff/performance", routeKey: ROUTES.STAFF_PERFORMANCE, icon: "BarChart2",    matchPaths: sectionMatchPaths("performance") },
    ],
  },

  // ── Finance & Store ───────────────────────────────────────────────────────
  {
    id:          "billing",
    label:       "Finance & Store",
    collapsible: true,
    defaultOpen: false,
    items: [
      {
        // Billing, Invoices and Fee Plans are tabs.
        id:         "billing_overview",
        label:      "Billing",
        path:       "/billing",
        routeKey:   ROUTES.BILLING,
        icon:       "Wallet",
        section:    "billing",
        matchPaths: sectionMatchPaths("billing"),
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
      {
        // Desktop only, like Discounts & GST.
        id:          "extra_hours",
        label:       "Extra Hours",
        path:        "/extra-hours",
        routeKey:    ROUTES.EXTRA_HOURS,
        icon:        "Timer",
        desktopOnly: true,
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

  // ── System ────────────────────────────────────────────────────────────────
  {
    id:          "system",
    label:       "System",
    collapsible: true,
    defaultOpen: false,
    items: [
      {
        id:         "settings",
        label:      "Settings",
        path:       "/settings",
        routeKey:   ROUTES.SETTINGS,
        icon:       "Settings",
        matchPaths: ["/settings/"],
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
// Stored user preference takes precedence over defaultOpen. A role with only a
// few links (an accountant) gets every group open: nothing to shorten.
export const SHORT_MENU_LINKS = 15;

export function resolveInitialOpen(group, linkCount = Infinity) {
  const stored = getStoredSections();
  if (Object.prototype.hasOwnProperty.call(stored, group.id)) {
    return stored[group.id];
  }
  return linkCount <= SHORT_MENU_LINKS || (group.defaultOpen ?? true);
}

/**
 * The item as this user gets it, or null if they cannot open it. An item that
 * stands for a set of tabs points at the first tab they hold, so a role with
 * Batches but not Classes still has a way in.
 */
export function accessibleItem(item, canOpen) {
  if (!item.section) return !item.routeKey || canOpen(item.routeKey) ? item : null;
  const tab = PAGE_SECTIONS.find(s => s.id === item.section).tabs.find(t => canOpen(t.routeKey));
  return tab ? { ...item, path: tab.path, routeKey: tab.routeKey } : null;
}

/**
 * The groups a user can open, each with `visibleItems`. One rule for the
 * desktop sidebar and the phone app's "All modules" list. Developer-only groups
 * are left out; the sidebar draws those itself.
 */
export function visibleSidebarGroups({ can, effectiveRole, isBypass }) {
  return SIDEBAR_GROUPS
    .filter(g => !g.devOnly && (!g.superAdminOnly || effectiveRole === "super_admin" || isBypass))
    .map(g => ({ ...g, visibleItems: g.items.map(i => accessibleItem(i, key => isBypass || can(key))).filter(Boolean) }))
    .filter(g => g.visibleItems.length > 0);
}
