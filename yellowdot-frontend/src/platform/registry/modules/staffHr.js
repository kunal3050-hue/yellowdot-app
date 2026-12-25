/**
 * staffHr.js — Module Registry: the HR suite (Phases 1-5 of the staff module)
 * PLATFORM ARCHITECTURE §5
 *
 * Split by routeKey, not by sidebar group, because permissions.js draws real
 * distinctions the sidebar does not: staff-attendance vs staff-attendance-manage,
 * staff-leave vs staff-leave-types, staff-payroll vs staff-payroll-process,
 * staff-performance vs staff-performance-manage. Teachers hold the read-side key
 * of each pair for self-service (own attendance, leave, payslip, performance),
 * so collapsing the pairs would hand every teacher the management screens.
 *
 * All five map to the "staff_management" permission module in rbacConfig, whose
 * MODULE_ROUTE_MAP covers only staff-dashboard/staff-management/departments/
 * designations — the attendance, leave, payroll and performance routeKeys are
 * absent from it, so they too reach users only via STATIC_ROLE_PERMS
 * (a narrower instance of PLATFORM_ARCHITECTURE §0.3 gap 1).
 */
import { defineModule } from "../defineModule.js";
import { sectionMatchPaths } from "../../../config/pageSections.js";

export const staffDashboardModule = defineModule({
  id: "staff_dashboard",
  label: "Staff Dashboard",
  icon: "Home",
  category: "staff_management",
  capability: "staff_management.view",
  actions: ["view"],
  keywords: ["staff dashboard", "hr", "team overview"],
  // minLevel: "team" — N1 fix (INTEGRATION_VALIDATION.md). This is a
  // manager-facing directory/dashboard, not a self-service destination, and
  // there is no separate self-service registry entry yet. A Teacher holding
  // only staff_management:{view:"self"} must not see this card — it would
  // read as an invitation to the HR screen, which is neither what "self"
  // grants nor (per §2c.1) even scope-enforced by its endpoint today.
  surfaces: { care: { order: 90, minLevel: "team", roles: { admin: 10 } } },
  routes: [
    {
      path: "/staff/dashboard", routeKey: "staff-dashboard", label: "Staff Overview", icon: "Home",
      nav: [{ category: "staff_management", order: 10 }],
      grid: { section: "staff", label: "Staff", icon: "Briefcase",
              description: "Team directory, roles and staff management." },
    },
  ],
});

export const staffEmployeesModule = defineModule({
  id: "staff_management",
  label: "Employees",
  icon: "UserCheck",
  category: "staff_management",
  capability: "staff_management.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["employee", "staff", "team", "directory", "hr"],
  surfaces: { care: { order: 92, minLevel: "team", roles: { admin: 12 } } },
  routes: [
    {
      path: "/staff/employees", routeKey: "staff-management", label: "Employees", icon: "UserCheck",
      nav: [{ category: "staff_management", order: 20, matchPaths: sectionMatchPaths("employees") }],
    },
    { path: "/staff/employees/new",       routeKey: "staff-management", capability: "staff_management.create" },
    { path: "/staff/employees/:staffId",  routeKey: "staff-management" },
  ],
});

export const staffAttendanceModule = defineModule({
  id: "staff_attendance",
  label: "Staff Attendance",
  icon: "CheckSquare",
  category: "staff_management",
  capability: "staff_management.view",
  actions: ["view", "mark", "edit", "export"],
  keywords: ["staff attendance", "check in", "check out", "shift", "roster", "timesheet"],
  surfaces: { care: { order: 80, capability: "staff_attendance.view", roles: { admin: 14 } } },
  routes: [
    { path: "/staff/attendance",          routeKey: "staff-attendance", label: "Attendance", icon: "CheckSquare",
      nav: [{ category: "staff_management", order: 50, matchPaths: sectionMatchPaths("attendance") }],
      grid: { section: "staff", label: "Staff Attendance", icon: "UserCheck",
              description: "Staff check-in, check-out and shift tracking." } },
    { path: "/staff/attendance/today",    routeKey: "staff-attendance-manage", label: "Today", icon: "UserCheck" },
    { path: "/staff/attendance/calendar", routeKey: "staff-attendance", label: "Attendance Calendar", icon: "CalendarDays" },
    { path: "/staff/attendance/history",  routeKey: "staff-attendance", label: "Attendance History", icon: "History" },
    { path: "/staff/attendance/reports",  routeKey: "staff-attendance-manage", label: "Attendance Reports", icon: "BarChart2" },
  ],
});

export const staffShiftsModule = defineModule({
  id: "staff_shifts",
  label: "Shifts",
  icon: "Moon",
  category: "staff_management",
  capability: "staff_management.view",
  actions: ["view", "create", "edit"],
  keywords: ["shift", "rota", "schedule", "timing"],
  routes: [
    { path: "/staff/shifts", routeKey: "staff-shifts", label: "Shifts", icon: "Moon" },
  ],
});

export const staffLeaveModule = defineModule({
  id: "staff_leave",
  label: "Leave Management",
  icon: "Heart",
  category: "staff_management",
  capability: "staff_management.view",
  actions: ["view", "create", "approve", "export"],
  keywords: ["leave", "absence", "holiday request", "time off", "approval"],
  surfaces: { care: { order: 82, capability: "staff_leave.view", roles: { admin: 16 } } },
  routes: [
    { path: "/staff/leave",           routeKey: "staff-leave", label: "Leave", icon: "CalendarDays",
      nav: [{ category: "staff_management", order: 110, matchPaths: sectionMatchPaths("leave") }] },
    { path: "/staff/leave/apply",     routeKey: "staff-leave", label: "Apply Leave", icon: "CheckSquare",
      capability: "staff_management.create" },
    { path: "/staff/leave/approvals", routeKey: "staff-leave", label: "Leave Requests", icon: "UserCheck",
      capability: "staff_management.approve" },
    { path: "/staff/leave/calendar",  routeKey: "staff-leave-approve", label: "Leave Calendar", icon: "CalendarDays" },
    { path: "/staff/leave/reports",   routeKey: "staff-leave-approve", label: "Leave Reports", icon: "BarChart2" },
  ],
});

export const staffLeaveTypesModule = defineModule({
  id: "staff_leave_types",
  label: "Leave Types",
  icon: "BookOpen",
  category: "staff_management",
  capability: "staff_management.edit",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["leave type", "leave policy", "entitlement"],
  routes: [
    { path: "/staff/leave/types", routeKey: "staff-leave-types", label: "Leave Types", icon: "BookOpen" },
  ],
});

/**
 * Staff Checklists — daily duties, safety audits, onboarding and one-off
 * lists. Everyone ticks the lists assigned to them (phone or computer);
 * holders of staff-checklists-manage build them and follow completion on a
 * computer (tabs on the same page).
 */
export const staffChecklistsModule = defineModule({
  id: "staff_checklists",
  label: "Checklists",
  icon: "ListChecks",
  category: "staff_management",
  capability: "staff_checklists.view",
  actions: ["view"],
  keywords: ["checklist", "check list", "duty", "duties", "opening", "closing", "audit", "hygiene", "safety", "fire", "onboarding", "task list", "to do"],
  surfaces: { care: { order: 84, roles: { teacher: 23, admin: 17 } } },
  routes: [
    { path: "/staff/checklists", routeKey: "staff-checklists", label: "Checklists", icon: "ListChecks",
      nav: [{ category: "staff_management", order: 130 }],
      grid: { section: "staff", label: "Checklists", icon: "ListChecks",
              description: "Daily duties, safety audits and onboarding lists, ticked by staff with photos." } },
    { path: "/staff/checklists/today", routeKey: "staff-checklists-manage", label: "Checklists today", icon: "ListChecks" },
  ],
});

/**
 * Staff Training — everyone sees their own training, takes courses and sends
 * in certificates (phone or computer); holders of staff-training-manage run
 * records, sessions, trainings and courses on a computer (tabs on the page).
 */
export const staffTrainingModule = defineModule({
  id: "staff_training",
  label: "Training",
  icon: "GraduationCap",
  category: "staff_management",
  capability: "staff_training.view",
  actions: ["view"],
  keywords: ["training", "course", "quiz", "certificate", "first aid", "pocso", "fire safety", "workshop", "expiry", "learning"],
  surfaces: { care: { order: 85, roles: { teacher: 27, admin: 19 } } },
  routes: [
    { path: "/staff/training", routeKey: "staff-training", label: "Training", icon: "GraduationCap",
      nav: [{ category: "staff_management", order: 131 }],
      grid: { section: "staff", label: "Training", icon: "GraduationCap",
              description: "Certificates, required training, sessions and short courses for staff." } },
    { path: "/staff/training/manage", routeKey: "staff-training-manage", label: "Who is missing what", icon: "GraduationCap" },
  ],
});

/** Staff Hiring — openings, applicants and interviews; owners and admins, desktop only. */
export const staffHiringModule = defineModule({
  id: "staff_hiring",
  label: "Hiring",
  icon: "UserPlus",
  category: "staff_management",
  capability: "staff_hiring.view",
  actions: ["view", "create", "edit", "approve", "delete"],
  keywords: ["hiring", "hire", "recruitment", "job", "opening", "vacancy", "applicant", "candidate", "interview", "cv", "resume"],
  desktopOnly: true,
  routes: [
    { path: "/staff/hiring", routeKey: "staff-hiring", label: "Hiring", icon: "UserPlus",
      nav: [{ category: "staff_management", order: 132 }],
      grid: { section: "staff", label: "Hiring", icon: "UserPlus",
              description: "Job openings with an apply link, applicants by stage and interviews." } },
  ],
});

export const staffPayrollModule = defineModule({
  id: "staff_payroll",
  label: "Payroll",
  icon: "CreditCard",
  category: "staff_management",
  capability: "staff_management.view",
  featureFlag: "PAYROLL",
  actions: ["view", "export"],
  keywords: ["payroll", "salary", "payslip", "wages", "bank"],
  surfaces: { care: { order: 86, capability: "staff_payroll.view", roles: { admin: 18 } } },
  routes: [
    { path: "/staff/payroll",         routeKey: "staff-payroll", label: "Payroll", icon: "CreditCard",
      nav: [{ category: "staff_management", order: 170, matchPaths: sectionMatchPaths("payroll") }] },
    { path: "/staff/payroll/history", routeKey: "staff-payroll", label: "Payslips", icon: "History" },
    { path: "/staff/payroll/bank",    routeKey: "staff-payroll", label: "Bank Report", icon: "BarChart2" },
  ],
});

export const staffPayrollProcessModule = defineModule({
  id: "staff_payroll_process",
  label: "Payroll Processing",
  icon: "FileText",
  category: "staff_management",
  capability: "staff_management.edit",
  featureFlag: "PAYROLL",
  actions: ["view", "process", "edit"],
  keywords: ["run payroll", "salary structure", "components", "process"],
  routes: [
    { path: "/staff/payroll/run",        routeKey: "staff-payroll-process", label: "Run Payroll", icon: "FileText" },
    { path: "/staff/payroll/staff",      routeKey: "staff-payroll-process", label: "Staff Salaries", icon: "Users" },
    { path: "/staff/payroll/structures", routeKey: "staff-payroll-process", label: "Structures", icon: "Layers" },
    { path: "/staff/payroll/components", routeKey: "staff-payroll-process", label: "Components", icon: "Grid" },
  ],
});

export const staffPerformanceModule = defineModule({
  id: "staff_performance",
  label: "Performance",
  icon: "BarChart2",
  category: "staff_management",
  capability: "staff_management.view",
  actions: ["view", "create", "edit"],
  keywords: ["performance", "review", "goal", "appraisal", "feedback", "award"],
  surfaces: { care: { order: 88, capability: "staff_performance.view", roles: { admin: 20 } } },
  routes: [
    { path: "/staff/performance",          routeKey: "staff-performance", label: "Performance", icon: "BarChart2",
      nav: [{ category: "staff_management", order: 240, matchPaths: sectionMatchPaths("performance") }] },
    { path: "/staff/performance/reviews",  routeKey: "staff-performance", label: "Reviews", icon: "FileText" },
    { path: "/staff/performance/goals",    routeKey: "staff-performance", label: "Goals", icon: "CheckSquare" },
    { path: "/staff/performance/feedback", routeKey: "staff-performance", label: "Parent Feedback", icon: "Megaphone",
      grid: { section: "parents", label: "Parent Feedback", icon: "MessageSquareText",
              description: "Read feedback and ratings submitted by parents." } },
    { path: "/staff/performance/awards",   routeKey: "staff-performance", label: "Awards & Promotions", icon: "Heart" },
    { path: "/staff/performance/timeline", routeKey: "staff-performance", label: "Timeline & AI", icon: "History" },
  ],
});

export const staffPerformanceManageModule = defineModule({
  id: "staff_performance_manage",
  label: "Performance KPIs",
  icon: "Grid",
  category: "staff_management",
  capability: "staff_management.edit",
  actions: ["view", "edit", "manage"],
  keywords: ["kpi", "metric", "target", "performance setup"],
  routes: [
    { path: "/staff/performance/kpis", routeKey: "staff-performance-manage", label: "KPIs", icon: "Grid" },
  ],
});

export default [
  staffDashboardModule, staffEmployeesModule,
  staffAttendanceModule, staffShiftsModule,
  staffLeaveModule, staffLeaveTypesModule,
  staffChecklistsModule,
  staffTrainingModule, staffHiringModule,
  staffPayrollModule, staffPayrollProcessModule,
  staffPerformanceModule, staffPerformanceManageModule,
];
