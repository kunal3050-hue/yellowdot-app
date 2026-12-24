/**
 * pageSections.js — the second level of navigation
 * ─────────────────────────────────────────────────────────────────────
 * The sidebar shows one entry per area (Employees, Attendance, Leave, Payroll,
 * Performance, Classes, Billing). Everything inside an area is a tab on a strip
 * that PageSectionTabs renders at the top of each page in that area.
 *
 * Before this, every page below was its own sidebar item: Staff alone had 30
 * links, with three "Calendar"s, three "Reports"s and five "Overview"s.
 *
 * Each tab keeps its own route and routeKey, so permissions are unchanged:
 * a tab is shown only if the user can open its route.
 *
 * A tab with an `id` also names its page in the phone app's title bar, using
 * staff.json → modules for the translation.
 */
import { ROUTES } from "./permissions";

export const PAGE_SECTIONS = [
  {
    id: "employees",
    tabs: [
      { path: "/staff/employees",    label: "Directory",    routeKey: ROUTES.STAFF_MANAGEMENT, match: ["/staff/employees/"] },
    ],
  },
  {
    id: "attendance",
    tabs: [
      { path: "/staff/attendance",          label: "Overview", routeKey: ROUTES.STAFF_ATTENDANCE_MANAGE },
      { path: "/staff/attendance/today",    label: "Today",    routeKey: ROUTES.STAFF_ATTENDANCE_MANAGE },
      { path: "/staff/attendance/calendar", label: "Calendar", routeKey: ROUTES.STAFF_ATTENDANCE },
      { path: "/staff/attendance/history",  label: "History",  routeKey: ROUTES.STAFF_ATTENDANCE },
      { path: "/staff/attendance/reports",  label: "Reports",  routeKey: ROUTES.STAFF_ATTENDANCE_MANAGE },
      { path: "/staff/shifts",              label: "Shifts",   routeKey: ROUTES.STAFF_SHIFTS },
    ],
  },
  {
    id: "leave",
    tabs: [
      // Apply is a form reached from the "Apply Leave" button, not a tab; it
      // shows under Overview, which is where that button lives.
      { path: "/staff/leave",           label: "Overview",    routeKey: ROUTES.STAFF_LEAVE, match: ["/staff/leave/apply"] },
      { path: "/staff/leave/approvals", label: "Requests",    routeKey: ROUTES.STAFF_LEAVE },
      { path: "/staff/leave/calendar",  label: "Calendar",    routeKey: ROUTES.STAFF_LEAVE_APPROVE },
      { path: "/staff/leave/reports",   label: "Reports",     routeKey: ROUTES.STAFF_LEAVE_APPROVE },
      { path: "/staff/leave/types",     label: "Leave Types", routeKey: ROUTES.STAFF_LEAVE_TYPES },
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
    id: "performance",
    tabs: [
      // Overview, Parent Feedback and Timeline are school-wide or quote parents,
      // so they need the manager key; others see their own Reviews/Goals/Awards.
      { path: "/staff/performance",          label: "Overview",        routeKey: ROUTES.STAFF_PERFORMANCE_MANAGE },
      { path: "/staff/performance/reviews",  label: "Reviews",         routeKey: ROUTES.STAFF_PERFORMANCE },
      { path: "/staff/performance/goals",    label: "Goals",           routeKey: ROUTES.STAFF_PERFORMANCE },
      { path: "/staff/performance/feedback", label: "Parent Feedback", routeKey: ROUTES.STAFF_PERFORMANCE_MANAGE },
      { path: "/staff/performance/awards",   label: "Awards & Promotions", routeKey: ROUTES.STAFF_PERFORMANCE },
      { path: "/staff/performance/timeline", label: "Timeline & AI",   routeKey: ROUTES.STAFF_PERFORMANCE_MANAGE },
      { path: "/staff/performance/kpis",     label: "KPIs",            routeKey: ROUTES.STAFF_PERFORMANCE_MANAGE },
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

function tabMatches(tab, pathname) {
  return pathname === tab.path || (tab.match ?? []).some(p => pathname.startsWith(p));
}

/** The section and active tab for a pathname, or null outside the tab areas. */
export function findPageSection(pathname) {
  for (const section of PAGE_SECTIONS) {
    const active = section.tabs.find(t => tabMatches(t, pathname));
    if (active) return { section, active };
  }
  return null;
}

/** Every path in a section other than the first — the sidebar's matchPaths. */
export function sectionMatchPaths(id) {
  const s = PAGE_SECTIONS.find(x => x.id === id);
  return s.tabs.slice(1).map(t => t.path).concat(s.tabs[0].match ?? []);
}
