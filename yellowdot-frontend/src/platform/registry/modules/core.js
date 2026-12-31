/**
 * core.js — Module Registry: shell, identity and cross-cutting modules
 * PLATFORM ARCHITECTURE §5
 *
 * Route surface placement:
 *   nav[]  — sidebar entries for this path (an ARRAY: /analytics and
 *            /collections each legitimately appear under TWO sidebar groups,
 *            once under legacy Finance and once under Finance Platform)
 *   grid   — the Control Center card for this path, if it has one
 *   omit both — reachable by deep link or in-page navigation only
 */
import { defineModule } from "../defineModule.js";

/** Unauthenticated + session-bootstrap routes. No routeKey by design. */
export const authModule = defineModule({
  id: "auth",
  label: "Authentication",
  icon: "Shield",
  category: "system",
  capability: "auth.view",
  actions: ["view"],
  internal: true,          // never rendered in any nav surface
  keywords: ["login", "sign in", "logout"],
  routes: [
    { path: "/login",              public: true },
    { path: "/profile-incomplete", public: true },
    { path: "/account-blocked",    public: true },
    // Privacy Policy and Terms: readable before sign-in. /accept-terms needs a
    // session but no permission key — ProtectedRoute sends people there.
    { path: "/privacy",            public: true },
    { path: "/terms",              public: true },
    // A job opening's apply page (Staff Hiring): the link schools share.
    { path: "/jobs/:openingId",    public: true },
    // The link a new preschool fills in to join (Platform console, Sign-ups).
    { path: "/join/:token",        public: true },
    // Sign-in for the sample school shown to prospects (private password).
    { path: "/demo",               public: true },
    { path: "/accept-terms",       public: true },
    { path: "/unauthorized",       public: true },
    { path: "/select-center",      public: true },
    { path: "/impersonate",        public: true },
    // Franchise head office: a login with no school and no permission keys.
    // FranchiseRoute guards these by role, and /api/franchise-hq by login type.
    { path: "/franchise-hq",            public: true },
    { path: "/franchise-hq/franchises", public: true },
    { path: "/franchise-hq/royalty",    public: true },
    { path: "/franchise-hq/audits",     public: true },
    { path: "/franchise-hq/audits/:id", public: true },
    { path: "/franchise-hq/curriculum", public: true },
    { path: "/franchise-hq/enquiries",  public: true },
    { path: "/franchise-hq/enquiries/:id", public: true },
    // RootRedirect — resolves the post-login landing page. Becomes /dashboard
    // for every non-parent role in §12 Phase 8 (frozen decision Q3).
    { path: "/",                   public: true },
  ],
});

/**
 * Dashboard — the insights surface (§6).
 * Today this routeKey backs three overlapping pages: /live-dashboard,
 * /quick-nav and /quick-navigation. Phase 8 collapses them onto /dashboard
 * and leaves the rest as redirects.
 */
export const dashboardModule = defineModule({
  id: "dashboard",
  label: "Dashboard",
  icon: "Home",
  category: "overview",
  capability: "dashboard.view",
  featureFlag: "LIVE_DASHBOARD",
  actions: ["view"],
  keywords: ["dashboard", "home", "overview", "today", "stats", "kpi"],
  routes: [
    {
      // §6 — the Widget Engine dashboard. D1, Dashboard experience review
      // (2026-07-31): given a real sidebar entry, labelled "Insights" to
      // avoid colliding with "Dashboard" elsewhere in the sidebar (C8, the
      // original staff UX review already flagged that ambiguity) — matches
      // the sidebarConfig.js entry, and Dashboard.jsx's own docblock already
      // calls this page "insights only."
      path: "/dashboard", routeKey: "dashboard", label: "Insights", icon: "TrendingUp",
      nav: [{ category: "overview", order: 35 }],
    },
    {
      // §7 — Care. C2, Care experience review (2026-07-31): given a real
      // sidebar entry now — it was fully built and routed but unreachable
      // except by direct URL or ⌘K, the same gap the staff UX review found
      // and fixed for Attendance/Pickup Authorization (C4/C5, 2026-07-30).
      path: "/care", routeKey: "dashboard", label: "Care", icon: "CheckSquare",
      nav: [{ category: "overview", order: 30 }],
    },
    {
      path: "/live-dashboard", routeKey: "dashboard", label: "Live Dashboard", icon: "Home",
      nav: [{ category: "overview", order: 10 }],
      grid: { section: "dashboard", label: "Live Dashboard", icon: "LayoutDashboard",
              description: "See today's activity, alerts and school-wide stats at a glance." },
    },
    {
      path: "/quick-navigation", routeKey: "dashboard", label: "Control Center", icon: "Grid",
      nav: [{ category: "overview", order: 20 }],
    },
    // Legacy alias kept alive for bookmarks; not in any nav surface.
    { path: "/quick-nav", routeKey: "dashboard" },
    // Staff Home plan (2026-07-31) — the Parent-Home-style presentation of
    // this same capability-driven content. THE landing page RootRedirect
    // sends every Staff login to now, desktop included (same as Parent
    // Home for every Parent login). No `nav` entry: reached via that
    // redirect and the shell's own internal tab bar, not the desktop
    // sidebar — Control Center stays reachable from its own sidebar link.
    { path: "/staff-mobile", routeKey: "dashboard", label: "Staff Home" },
  ],
});

// The analytics module was removed here. Analytics.jsx was deleted in 710dfaf
// ("existed only to report on invoices and payments") along with the rest of
// Finance, but its registry entry, Control Center card and RBAC grant were left
// behind, all pointing at a /analytics route that no longer has a component.
// The leftover entry also declared category "reports", which has never existed
// — so importing this registry threw on its own integrity check and took the
// Care page down with it. Removing the orphan finishes that deletion; there is
// no planned rebuild in docs/. If Analytics returns, it needs a route in
// App.jsx and a category in categories.js before it is re-registered here.

/**
 * Report Center — the school's reports in one place: student attendance,
 * fees, staff and admissions, each with CSV downloads. Desktop only: no
 * `surfaces.care`, so the phone app's Care tab never lists it, and the
 * page asks for a computer on a phone-sized screen.
 */
export const reportCenterModule = defineModule({
  id: "report_center",
  label: "Report Center",
  icon: "FileBarChart",
  category: "overview",
  capability: "report_center.view",
  actions: ["view", "export"],
  desktopOnly: true,
  keywords: ["reports", "report center", "export", "download", "csv", "excel", "attendance report", "fees report", "dues", "staff report", "leave report", "admissions report", "enrolment"],
  routes: [
    {
      path: "/report-center", routeKey: "report-center", label: "Report Center", icon: "FileBarChart",
      nav: [{ category: "overview", order: 40 }],
      grid: { section: "dashboard", label: "Report Center", icon: "FileBarChart",
              description: "Attendance, fees, staff and admissions reports in one place, with downloads." },
    },
  ],
});

/**
 * Multi-branch Dashboard — every centre an owner runs, side by side. Each
 * centre is its own school; other centres appear only through a centre group
 * the platform made (centreGroups). Read-only, owners only, desktop only: no
 * `surfaces.care`, and the page asks for a computer on a phone-sized screen.
 */
export const multiBranchModule = defineModule({
  id: "multi_branch",
  label: "Multi-branch Dashboard",
  icon: "Network",
  category: "overview",
  capability: "multi_branch.view",
  actions: ["view", "export"],
  desktopOnly: true,
  keywords: ["branches", "branch", "centres", "centers", "multi-branch", "multi branch", "compare centres", "all schools", "group", "chain", "franchise", "owner dashboard"],
  routes: [
    {
      path: "/multi-branch", routeKey: "multi-branch", label: "Multi-branch Dashboard", icon: "Network",
      nav: [{ category: "overview", order: 45 }],
      grid: { section: "dashboard", label: "Multi-branch Dashboard", icon: "Network",
              description: "Every centre you run side by side: children, attendance, fees, profit, admissions and staff." },
    },
  ],
});

/**
 * My Franchise — a franchise owner's side of Franchise Management: agreement,
 * renewal and royalty statements, read-only. Head office has its own login and
 * pages (/franchise-hq), which no school role can open.
 */
export const myFranchiseModule = defineModule({
  id: "my_franchise",
  label: "My Franchise",
  icon: "Building2",
  category: "overview",
  capability: "my_franchise.view",
  actions: ["view"],
  keywords: ["franchise", "royalty", "head office", "agreement", "renewal", "statement"],
  routes: [
    {
      path: "/my-franchise", routeKey: "my-franchise", label: "My Franchise", icon: "Building2",
      nav: [{ category: "overview", order: 46 }],
      grid: { section: "dashboard", label: "My Franchise", icon: "Building2",
              description: "Your franchise agreement, renewal date and royalty statements from head office." },
    },
  ],
});

export const profileModule = defineModule({
  id: "profile",
  label: "Profile",
  icon: "UserCheck",
  category: "system",
  capability: "profile.view",
  actions: ["view", "edit"],
  internal: true,          // reached from the topbar avatar, not the sidebar
  keywords: ["profile", "my account", "me"],
  routes: [
    { path: "/profile", routeKey: "profile" },
    // The signed-in person's own alerts. Reached from the bell, not the sidebar.
    { path: "/notifications", routeKey: "profile", label: "Notifications" },
    // The visitors who came to see me, reached from the visitor alerts and the profile menu.
    { path: "/my-visitors", routeKey: "profile", label: "My Visitors" },
  ],
});

export const settingsModule = defineModule({
  id: "settings",
  label: "Settings",
  icon: "Settings",
  category: "system",
  capability: "settings.view",
  actions: ["view", "edit"],
  keywords: ["settings", "configuration", "branding", "preferences", "school details"],
  surfaces: { care: { order: 200, roles: { center_owner: 50 } } },
  routes: [
    {
      path: "/settings", routeKey: "settings", label: "Settings", icon: "Settings",
      nav: [{ category: "system", order: 10, matchPaths: ["/settings/"] }],
      grid: { section: "settings", label: "Settings", icon: "Settings",
              description: "Configure branding, preferences and school details." },
    },
    { path: "/settings/security", routeKey: "settings" },
  ],
});

export default [
  authModule, dashboardModule, reportCenterModule, multiBranchModule, myFranchiseModule, profileModule, settingsModule,
];
