/**
 * pageSections.js — the second level of navigation
 * ─────────────────────────────────────────────────────────────────────
 * The sidebar shows one entry per area (Staff, Attendance & Leave, Training &
 * Reviews, Payroll, Classes, Billing). Everything inside an area is a tab on a strip
 * that PageSectionTabs renders at the top of each page in that area.
 *
 * Before this, every page below was its own sidebar item: Staff alone had 30
 * links, with three "Calendar"s, three "Reports"s and five "Overview"s.
 *
 * Each tab keeps its own route and routeKey, so permissions are unchanged:
 * a tab is shown only if the user can open its route.
 *
 * A section with a `title` shares one heading between its tabs. A tab with
 * `subs` stands for several pages: it opens the first one the user may see and
 * shows the rest on a second strip (`plain` hides that strip). `mineLabel` is
 * what a tab is called for someone without its `manageKey`.
 *
 * A tab with an `id` also names its page in the phone app's title bar, using
 * staff.json → modules for the translation.
 */
import { ROUTES } from "./permissions";

export const PAGE_SECTIONS = [
  // Staff, Attendance & Leave and Training & Reviews: nine sidebar links joined
  // into three (docs/staff-menu-merge). Old addresses still open the right page.
  {
    id: "staff",
    title: "Staff",
    tabs: [
      { path: "/staff/dashboard", label: "People", routeKey: ROUTES.STAFF_DASHBOARD, match: ["/staff/employees"] },
      { path: "/staff/hiring",    label: "Hiring", routeKey: ROUTES.STAFF_HIRING, desktopOnly: true, countKey: "hiring" },
    ],
  },
  {
    id: "attendance",
    title: "Attendance & Leave",
    tabs: [
      { id: "attendance_dashboard", path: "/staff/attendance/today", label: "Today", routeKey: ROUTES.STAFF_ATTENDANCE_MANAGE },
      // Apply is a form reached from the "Apply for leave" button, not a tab.
      { id: "leave_dashboard", path: "/staff/leave", label: "Leave", routeKey: ROUTES.STAFF_LEAVE, countKey: "leave", match: ["/staff/leave/apply", "/staff/leave/approvals"] },
      // One page behind two addresses: those who only answer leave keep theirs.
      { label: "Calendar", plain: true, subs: [
        { path: "/staff/attendance/calendar", label: "Calendar", routeKey: ROUTES.STAFF_ATTENDANCE },
        { path: "/staff/leave/calendar",      label: "Calendar", routeKey: ROUTES.STAFF_LEAVE_APPROVE },
      ] },
      { label: "Reports", mineLabel: "History", manageKey: ROUTES.STAFF_ATTENDANCE_MANAGE, subs: [
        { path: "/staff/attendance/reports", label: "Attendance",  routeKey: ROUTES.STAFF_ATTENDANCE_MANAGE },
        { path: "/staff/attendance/history", label: "Every entry", routeKey: ROUTES.STAFF_ATTENDANCE },
        { path: "/staff/leave/reports",      label: "Leave",       routeKey: ROUTES.STAFF_LEAVE_APPROVE },
      ] },
      { label: "Setup", subs: [
        { path: "/staff/shifts",      label: "Shifts",      routeKey: ROUTES.STAFF_SHIFTS },
        { path: "/staff/leave/types", label: "Leave types", routeKey: ROUTES.STAFF_LEAVE_TYPES },
      ] },
    ],
  },
  {
    id: "training",
    title: "Training & Reviews",
    tabs: [
      // One page behind either manager key; the server sends each half only to
      // those who hold its key.
      { label: "Everyone", plain: true, match: ["/staff/performance/timeline"], subs: [
        { path: "/staff/training/manage", label: "Everyone", routeKey: ROUTES.STAFF_TRAINING_MANAGE },
        { path: "/staff/performance",     label: "Everyone", routeKey: ROUTES.STAFF_PERFORMANCE_MANAGE },
      ] },
      { id: "staff_training", path: "/staff/training", label: "Courses & sessions", mineLabel: "My training", manageKey: ROUTES.STAFF_TRAINING_MANAGE, routeKey: ROUTES.STAFF_TRAINING },
      { label: "Reviews & goals", subs: [
        { path: "/staff/performance/reviews", label: "Reviews", routeKey: ROUTES.STAFF_PERFORMANCE },
        { path: "/staff/performance/goals",   label: "Goals",   routeKey: ROUTES.STAFF_PERFORMANCE },
      ] },
      // Quotes parents, so it needs the manager key.
      { path: "/staff/performance/feedback", label: "Parent feedback", routeKey: ROUTES.STAFF_PERFORMANCE_MANAGE },
      { path: "/staff/performance/awards",   label: "Awards",          routeKey: ROUTES.STAFF_PERFORMANCE },
      { path: "/staff/performance/kpis",     label: "Setup",           routeKey: ROUTES.STAFF_PERFORMANCE_MANAGE },
    ],
  },
  {
    id: "payroll",
    tabs: [
      // Bank Report belongs to one run, so it opens from that run's page
      // ("Bank Report" button) and shows under the Run Payroll tab.
      // Overview is school-wide totals, so it needs the manager key. Someone
      // holding only STAFF_PAYROLL (a teacher) is sent to their own payslips.
      { path: "/staff/payroll",            label: "Overview",       routeKey: ROUTES.STAFF_PAYROLL_PROCESS },
      { path: "/staff/payroll/run",        label: "Run Payroll",    routeKey: ROUTES.STAFF_PAYROLL_PROCESS, match: ["/staff/payroll/bank"] },
      { path: "/staff/payroll/history",    label: "Payslips",       routeKey: ROUTES.STAFF_PAYROLL },
      { path: "/staff/payroll/staff",      label: "Staff Salaries", routeKey: ROUTES.STAFF_PAYROLL_PROCESS },
      { path: "/staff/payroll/structures", label: "Structures",  routeKey: ROUTES.STAFF_PAYROLL_PROCESS },
      { path: "/staff/payroll/components", label: "Components",  routeKey: ROUTES.STAFF_PAYROLL_PROCESS },
    ],
  },
  {
    id: "classes",
    tabs: [
      { id: "academics_classes",              path: "/academics/classes",              label: "Classes",              routeKey: ROUTES.ACADEMICS_CLASSES },
      { id: "academics_batches",              path: "/academics/batches",              label: "Batches",              routeKey: ROUTES.ACADEMICS_BATCHES },
      { id: "academics_teacher_allocation",   path: "/academics/teacher-allocation",   label: "Teacher Allocation",   routeKey: ROUTES.ACADEMICS_TEACHER_ALLOCATION },
      { id: "academics_classroom_allocation", path: "/academics/classroom-allocation", label: "Classroom Allocation", routeKey: ROUTES.ACADEMICS_CLASSROOM_ALLOCATION },
      { id: "academics_student_allocation",   path: "/academics/student-allocation",   label: "Student Enrollment",   routeKey: ROUTES.ACADEMICS_STUDENT_ALLOCATION },
    ],
  },
  {
    id: "billing",
    tabs: [
      { id: "billing_overview", path: "/billing",          label: "Billing",   routeKey: ROUTES.BILLING },
      { id: "billing_invoices", path: "/billing/invoices", label: "Invoices",  routeKey: ROUTES.BILLING, match: ["/billing/invoices/", "/billing/receipts/"] },
      { id: "billing_plans",    path: "/billing/plans",    label: "Fee Plans", routeKey: ROUTES.BILLING, match: ["/billing/plans/"] },
    ],
  },
];

const pagesOf = tab => tab.subs || [tab];
const pageMatches = (page, pathname) => pathname === page.path || (page.match ?? []).some(p => pathname.startsWith(p));

/** The section, active tab and (for a tab with subs) active page of a pathname, or null outside the tab areas. */
export function findPageSection(pathname) {
  for (const section of PAGE_SECTIONS) {
    for (const active of section.tabs) {
      const sub = pagesOf(active).find(p => pageMatches(p, pathname));
      if (sub || pageMatches(active, pathname)) return { section, active, sub: active.subs ? sub : undefined };
    }
  }
  return null;
}

/** Where a tab leads for this user: its page, or the first of its pages they may open. "" when none. */
export const openPath = (tab, canOpen) => pagesOf(tab).find(p => canOpen(p.routeKey))?.path || "";

/** The first page of a section this user may open, or null. */
export const firstPage = (section, canOpen) => section.tabs.flatMap(pagesOf).find(p => canOpen(p.routeKey)) || null;

export const tabLabel = (tab, canOpen) => (tab.mineLabel && !canOpen(tab.manageKey) ? tab.mineLabel : tab.label);

/** Every address in a section — the sidebar's matchPaths. */
export function sectionMatchPaths(id) {
  const s = PAGE_SECTIONS.find(x => x.id === id);
  return s.tabs.flatMap(t => [...pagesOf(t).map(p => p.path), ...(t.match ?? [])]);
}
