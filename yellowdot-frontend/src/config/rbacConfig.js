/**
 * rbacConfig.js — Yellow Dot RBAC front-end configuration
 * ─────────────────────────────────────────────────────────
 * Single source of truth for:
 *   - Permission categories, modules, and supported actions
 *   - Permission dependency rules (create → auto-enable view)
 *   - Staff type categories
 *   - Role colour presets
 *   - One-click role templates
 *   - Module → route-key mapping (for sidebar preview)
 */

// ── Action metadata (labels only — no colour coding per-action) ───────────────
export const ACTIONS = {
  view:    { label: "View" },
  create:  { label: "Create" },
  edit:    { label: "Edit" },
  delete:  { label: "Delete" },
  export:  { label: "Export" },
  approve: { label: "Approve" },
  manage:  { label: "Manage" },
  mark:    { label: "Mark" },
  upload:  { label: "Upload" },
};

// ── Permission dependency rules ───────────────────────────────────────────────
// "If you grant X, you must also grant Y."
// Used in applyPermissionDependencies() below.
export const PERMISSION_DEPS = {
  create:  ["view"],
  edit:    ["view"],
  delete:  ["view"],
  export:  ["view"],
  approve: ["view"],
  mark:    ["view"],
  manage:  ["view"],
  upload:  ["view"],
};

// ── Staff type categories ─────────────────────────────────────────────────────
export const STAFF_CATEGORIES = [
  { id: "academic",    label: "Academic",        color: "#059669" },
  { id: "operations",  label: "Operations",       color: "#d97706" },
  { id: "security",    label: "Security",         color: "#dc2626" },
  { id: "support",     label: "Parent Support",   color: "#7c3aed" },
  { id: "management",  label: "Management",       color: "#0f172a" },
];

// ── Role colour presets ───────────────────────────────────────────────────────
export const ROLE_COLOR_PRESETS = [
  { label: "Violet",  hex: "#7c3aed" },
  { label: "Blue",    hex: "#2563eb" },
  { label: "Cyan",    hex: "#0891b2" },
  { label: "Green",   hex: "#059669" },
  { label: "Amber",   hex: "#d97706" },
  { label: "Orange",  hex: "#ea580c" },
  { label: "Red",     hex: "#dc2626" },
  { label: "Pink",    hex: "#db2777" },
  { label: "Slate",   hex: "#475569" },
  { label: "Gold",    hex: "#b45309" },
  { label: "Indigo",  hex: "#4338ca" },
  { label: "Teal",    hex: "#0d9488" },
];

// ── Permission categories and modules ─────────────────────────────────────────
export const PERMISSION_CATEGORIES = [
  {
    id:    "core",
    label: "Core",
    icon:  "🏠",
    modules: [
      { id: "dashboard", label: "Dashboard", actions: ["view"] },
      { id: "documents", label: "Documents", actions: ["view", "upload", "delete", "export"] },
      { id: "report_center", label: "Report Center", actions: ["view", "export"] },
      // Every centre an owner runs, side by side. Other centres come only from a
      // centre group the platform made (routes/multiBranchRoutes.js).
      { id: "multi_branch",  label: "Multi-branch Dashboard", actions: ["view", "export"] },
      { id: "my_franchise",  label: "My Franchise", actions: ["view"] },
    ],
  },
  {
    id:    "people",
    label: "People",
    icon:  "👥",
    modules: [
      { id: "students",          label: "Students",          actions: ["view", "create", "edit", "delete", "export"] },
      { id: "admissions",        label: "Enquiries",        actions: ["view", "create", "edit", "approve"] },
      { id: "family_management", label: "Family Management", actions: ["view", "create", "edit", "delete"] },
      { id: "attendance",        label: "Attendance",        actions: ["view", "mark", "edit", "export"] },
    ],
  },
  {
    id:    "daily_ops",
    label: "Daily Ops",
    icon:  "⚙️",
    modules: [
      { id: "nap_tracking", label: "Nap Tracking",     actions: ["view", "mark", "edit"] },
      { id: "pickup_auth",  label: "Pickup Auth",      actions: ["view", "create", "edit", "approve"] },
      { id: "medical",      label: "Medical Records",  actions: ["view", "edit"] },
      { id: "food_menu",    label: "Food & Menu",      actions: ["view", "create", "edit", "delete"] },
      { id: "care_hygiene", label: "Care & Hygiene",   actions: ["view", "mark", "edit"] },
      { id: "medication",   label: "Medication Log",   actions: ["view", "mark", "edit"] },
      // Van routes and trips with live location (routes/transportRoutes.js). `mark` is the attendant running a trip on the phone.
      { id: "transport",    label: "Transport",        actions: ["view", "create", "edit", "delete", "mark"] },
      // IAP vaccine schedule, dose records (parents report, staff verify) and height/weight vs WHO (routes/vaccinationRoutes.js).
      { id: "vaccination_growth", label: "Vaccination & growth", actions: ["view", "create", "edit", "delete", "mark", "approve", "export"] },
    ],
  },
{
    id:    "administration",
    label: "Administration",
    icon:  "🛡️",
    modules: [
      { id: "staff",             label: "Staff (Login Users)",   actions: ["view", "create", "edit", "delete"] },
      { id: "staff_management",  label: "Staff Management (HR)", actions: ["view", "create", "edit", "delete"] },
      { id: "roles_permissions", label: "Roles & Permissions",   actions: ["view", "manage"] },
      { id: "settings",          label: "Settings",              actions: ["view", "edit"] },
    ],
  },
  {
    // Split out of the single "Staff Management (HR)" toggle above, which
    // previously bundled the Employees/Departments directory together with
    // Attendance/Leave/Payroll/Performance — meaning a role could not be
    // granted Payroll without also getting Leave approval, etc. "(self)"
    // modules are the individual's own view of their own record; "(manage)"
    // modules are the approver/processor screens.
    id:    "staff_hr",
    label: "Staff HR",
    icon:  "🧑‍💼",
    modules: [
      { id: "staff_attendance",         label: "Staff Attendance (self)",     actions: ["view"] },
      { id: "staff_attendance_manage",  label: "Staff Attendance (manage)",   actions: ["view"] },
      { id: "staff_leave",              label: "Staff Leave (self)",          actions: ["view"] },
      { id: "staff_leave_manage",       label: "Staff Leave (approve)",       actions: ["view"] },
      // Staff Checklists (routes/staffChecklistRoutes.js): ticking my lists, and building them.
      { id: "staff_checklists",         label: "Staff Checklists (my lists)", actions: ["view"] },
      { id: "staff_checklists_manage",  label: "Staff Checklists (manage)",   actions: ["view", "create", "edit", "delete"] },
      // Hiring and Training (routes/hiringRoutes.js, routes/trainingRoutes.js).
      { id: "staff_hiring",             label: "Staff Hiring",                actions: ["view", "create", "edit", "approve", "delete"] },
      { id: "staff_training",           label: "Staff Training (self)",       actions: ["view"] },
      { id: "staff_training_manage",    label: "Staff Training (manage)",     actions: ["view", "create", "edit", "delete"] },
      { id: "staff_payroll",            label: "Staff Payroll (self)",        actions: ["view"] },
      { id: "staff_payroll_manage",     label: "Staff Payroll (process)",     actions: ["view"] },
      { id: "staff_performance",        label: "Staff Performance (self)",    actions: ["view"] },
      { id: "staff_performance_manage", label: "Staff Performance (manage)",  actions: ["view"] },
    ],
  },
  {
    id:    "communication",
    label: "Communication",
    icon:  "📣",
    modules: [
      { id: "notifications", label: "Notifications", actions: ["view", "create", "manage"] },
      { id: "parent_app",    label: "Parent App",    actions: ["view", "manage"] },
      // Split out from the single "communications" blanket grant so each can be
      // toggled independently — was previously all-or-nothing and not exposed
      // in this UI at all (granted only via the STATIC_ROLE_PERMS fallback).
      { id: "holidays",      label: "Holidays",      actions: ["view"] },
      { id: "notices",       label: "Notices",       actions: ["view"] },
      { id: "announcements", label: "Announcements", actions: ["view"] },
      { id: "events",        label: "Events",        actions: ["view"] },
      { id: "ptm",           label: "PTM",           actions: ["view"] },
      { id: "parent_chat",   label: "Parents Chat",   actions: ["view"] },
      // Reading the tracker and reminding parents needs view; writing, sending
      // and closing forms is kept to the admin tier by routes/consentFormRoutes.js.
      { id: "consent_forms", label: "Forms & Consent", actions: ["view", "create", "edit", "delete"] },
      // Reels are rendered in the owner's browser and kept in a private library
      // (routes/reelRoutes.js). Nothing is shown to parents.
      { id: "reels",         label: "Reel Maker",      actions: ["view", "create", "edit", "delete"] },
      // Sent by the server when an alert is raised (backend parentMessageService).
      { id: "whatsapp_sms",  label: "WhatsApp & SMS",  actions: ["view", "edit"] },
    ],
  },
  {
    id:    "academics",
    label: "Academics",
    icon:  "🎓",
    modules: [
      { id: "classes_batches",       label: "Classes & Batches",       actions: ["view"] },
      { id: "academic_allocation",   label: "Teacher & Classroom Allocation", actions: ["view"] },
      { id: "student_enrollment",    label: "Student Enrollment",       actions: ["view"] },
      // Weekly schedule per class and day changes (routes/timetableRoutes.js).
      { id: "timetable",             label: "Timetable",                actions: ["view", "create", "edit", "delete"] },
      // One permission: whoever holds the page plans, edits and shares. Deleting
      // plans and the year plan go by job role (routes/lessonPlanRoutes.js).
      { id: "lesson_plans",          label: "Lesson Plans",             actions: ["view"] },
      // One permission, like Lesson Plans: reviewing, publishing and the skills
      // checklist go by job role (routes/assessmentRoutes.js).
      { id: "assessments",           label: "Assessments",              actions: ["view"] },
      // Weekly ideas sent to a class's families (routes/homeActivityRoutes.js).
      { id: "home_activities", label: "Home Activities", actions: ["view", "create", "edit", "delete"] },
    ],
  },
  {
    id:    "security",
    label: "Security",
    icon:  "📹",
    modules: [
      // CCTV_VIEW = view, CCTV_MANAGE = manage. Phase 1: manage is admin-tier only.
      { id: "cctv", label: "CCTV", actions: ["view", "manage"] },
    ],
  },
  {
    // Added to close the access-diff gap (PHASE1_ACCESS_DIFF.md / D2): this
    // module had no PERMISSION_CATEGORIES entry at all, so no role document —
    // seeded or custom, via the Roles UI or otherwise — could ever grant it.
    id:    "safety",
    label: "Safety & Compliance",
    icon:  "🚨",
    modules: [
      { id: "incidents", label: "Incidents", actions: ["view", "create", "edit", "approve"] },
      { id: "qr_management",  label: "QR Management",  actions: ["view"] },
      { id: "staff_checkout", label: "Staff Checkout", actions: ["view"] },
      // One permission: whoever holds the page signs visitors in and out and
      // books expected ones. routes/visitorRoutes.js checks the same routeKey.
      { id: "visitors",       label: "Visitor Management", actions: ["view"] },
    ],
  },
  {
    id:    "child_journey",
    label: "Child Journey",
    icon:  "📖",
    modules: [
      { id: "observations",    label: "Observations",    actions: ["view", "create", "edit", "delete"] },
      { id: "journey_media",   label: "Photos & Videos", actions: ["view", "create", "delete"] },
      { id: "artwork",         label: "Artwork",         actions: ["view", "create", "edit", "delete"] },
      // Certificates issued to children. "create" is the admin-tier gate the
      // Issue screen and the backend's authorize() both read; teachers hold
      // view only, so they see the register without the write affordances.
      { id: "certificates",    label: "Certificates",    actions: ["view", "create", "edit", "delete"] },
    ],
  },
  {
    id:    "billing",
    label: "Billing & Payments",
    icon:  "💳",
    modules: [
      // "delete" is the REVERSAL tier, not a row delete: nothing in this module
      // is ever hard-deleted. It gates voiding an invoice, crediting one,
      // reversing a payment, reading the audit trail and changing the payee —
      // which is why the accountant role holds every other action but not this
      // one. "create" records a payment and raises an invoice; "edit" maintains
      // the fee catalogue. routes/billingRoutes.js enforces the same four tiers
      // server-side with authorize().
      { id: "billing",         label: "Billing & Payments", actions: ["view", "create", "edit", "delete"] },
      // Expenses wait for approval; only approved ones count. Profit reads
      // Billing and Payroll and never writes to them (routes/expenseRoutes.js).
      { id: "expense_profit",  label: "Expense & Profit",   actions: ["view", "create", "edit", "delete", "approve", "export"] },
      // Stock, the asset register and school store orders. Parents order in
      // their own app; this governs the staff page (routes/inventoryRoutes.js).
      { id: "inventory",       label: "Inventory & School Store", actions: ["view", "create", "edit", "delete", "export"] },
      // Sibling discounts, concessions, late fees, refunds and GST. Changes
      // Billing's invoices (routes/feeAdjustmentRoutes.js).
      { id: "fee_adjustments", label: "Discounts, Late Fees, Refunds & GST", actions: ["view", "create", "edit", "approve", "export"] },
      // Daycare time outside each child's hours, reviewed, then billed on the
      // next invoice (routes/extraHoursRoutes.js).
      { id: "extra_hours", label: "Daycare Extra Hours", actions: ["view", "edit", "approve", "export"] },
    ],
  },
  ];

// ── Module → route-key mapping (mirrors backend roleService.js) ───────────────
// Used by deriveRouteKeysFromPermissions() for sidebar preview.
const MODULE_ROUTE_MAP = {
  dashboard:         ["dashboard"],
  students:          ["students"],
  admissions:        ["admissions", "students"],
  report_center:     ["report-center"],
  multi_branch:      ["multi-branch"],
  my_franchise:      ["my-franchise"],
  expense_profit:    ["expense-profit"],
  inventory:         ["inventory"],
  fee_adjustments:   ["fee-adjustments"],
  extra_hours:       ["extra-hours"],
  attendance:        ["attendance"],
  nap_tracking:      ["nap-tracker"],
  pickup_auth:       ["pickup-authorization", "pickup-history"],
  medical:           [],
  food_menu:         ["food-menu", "food-consumption"],
  // No routeKey: the /analytics route and its page went with Finance in
  // 710dfaf. The permission itself stays — the role matrices below still grant
  // analytics.view/export — but it no longer claims a route that nothing
  // serves, which is what made it an orphan. Empty is the same shape `medical`
  // already uses above.
  analytics:         [],
  // No routeKey: /user-management (Login Users) was retired once Employees
  // became the single place staff are managed. The permission itself stays —
  // the role matrices below still grant staff.view/create/edit/delete, and
  // /api/users is still served — it just no longer claims a route nothing
  // serves. Same shape as `analytics` and `medical` above.
  staff:             [],
  roles_permissions: ["roles-permissions"],
  settings:          ["settings"],
  cctv:              ["cctv"],
  incidents:         ["incidents"],
  visitors:          ["visitors"],
  care_hygiene:      ["care-hygiene"],
  medication:        ["medication"],
  parent_chat:       ["parent-chat"],
  qr_management:     ["qr-management"],
  staff_checkout:    ["staff-checkout"],
  classes_batches:   ["academics-classes", "academics-batches"],
  academic_allocation: ["academics-teacher-allocation", "academics-classroom-allocation"],
  student_enrollment: ["academics-student-allocation"],
  notifications:     [],
  parent_app:        ["parent-checkin"],
  documents:         [],
  family_management: ["families"],
  observations:      ["child-journey"],
  journey_media:     ["child-journey"],
  artwork:           ["child-journey"],
  certificates:      ["certificates"],
  billing:           ["billing"],
  staff_management:  ["staff-dashboard", "staff-management"],
  // Staff HR — split from staff_management, see PERMISSION_CATEGORIES comment.
  staff_attendance:         ["staff-attendance"],
  staff_attendance_manage:  ["staff-attendance-manage", "staff-shifts"],
  staff_leave:              ["staff-leave"],
  staff_leave_manage:       ["staff-leave-approve", "staff-leave-types"],
  staff_checklists:         ["staff-checklists"],
  staff_checklists_manage:  ["staff-checklists-manage"],
  staff_hiring:             ["staff-hiring"],
  staff_training:           ["staff-training"],
  staff_training_manage:    ["staff-training-manage"],
  staff_payroll:            ["staff-payroll"],
  staff_payroll_manage:     ["staff-payroll-process"],
  staff_performance:        ["staff-performance"],
  staff_performance_manage: ["staff-performance-manage"],
  // Communications — split from the "communications" blanket grant.
  holidays:      ["holidays"],
  notices:       ["notices"],
  announcements: ["announcements"],
  events:        ["events"],
  ptm:           ["ptm"],
  consent_forms: ["consent-forms"],
  reels:         ["reel-maker"],
  whatsapp_sms:  ["whatsapp-sms"],
  lesson_plans:  ["lesson-plans"],
  home_activities: ["home-activities"],
  timetable:     ["timetable"],
  transport:     ["transport"],
  vaccination_growth: ["vaccination-growth"],
  assessments:   ["assessments"],
};

/** Derive sidebar route keys from a granular permission matrix. */
export function deriveRouteKeysFromPermissions(permissions = {}) {
  const keys = new Set(["profile"]);
  for (const [moduleId, actions] of Object.entries(permissions)) {
    if (actions?.view) {
      (MODULE_ROUTE_MAP[moduleId] || []).forEach(k => keys.add(k));
    }
  }
  return [...keys];
}

// ── Permission dependency enforcement ─────────────────────────────────────────
/**
 * Apply dependency rules when a single action is toggled.
 * Rules:
 *   Enabling any non-view action → auto-enables view.
 *   Disabling view → disables all other actions for that module.
 */
export function applyPermissionDependencies(permissions, moduleId, actionId, newValue, moduleActions) {
  let next = {
    ...permissions,
    [moduleId]: { ...(permissions[moduleId] || {}), [actionId]: newValue },
  };

  if (newValue && actionId !== "view") {
    // Auto-enable view when a dependent action is granted
    next[moduleId].view = true;
  }

  if (!newValue && actionId === "view") {
    // Auto-disable everything when view is revoked
    for (const a of (moduleActions || [])) {
      if (a !== "view") next[moduleId][a] = false;
    }
  }

  return next;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function buildEmptyPermissions() {
  const result = {};
  for (const cat of PERMISSION_CATEGORIES) {
    for (const mod of cat.modules) {
      result[mod.id] = {};
      for (const action of mod.actions) {
        result[mod.id][action] = false;
      }
    }
  }
  return result;
}

/**
 * Old grants that open several pages at once (roleService MODULE_ROUTE_MAP).
 * Shown and saved as the pages' own switches: kept as they are, switching one
 * of those pages off would do nothing; dropped, a save would close them all.
 */
const LEGACY_GRANTS = {
  communications: ["holidays", "notices", "announcements"],
  academics:      ["classes_batches", "academic_allocation"],
};

export function normalizePermissions(raw = {}) {
  const base = buildEmptyPermissions();
  for (const [moduleId, actions] of Object.entries(raw || {})) {
    if (base[moduleId]) {
      for (const [action, value] of Object.entries(actions || {})) {
        if (action in base[moduleId]) base[moduleId][action] = Boolean(value);
      }
    } else if (!LEGACY_GRANTS[moduleId] && actions && typeof actions === "object") {
      // Not on this screen. Saving replaces the role's whole matrix, so carry
      // it through or the role silently loses a page nobody touched.
      base[moduleId] = { ...actions };
    }
  }
  for (const [legacy, pages] of Object.entries(LEGACY_GRANTS)) {
    if (raw?.[legacy]?.view) pages.forEach(id => { base[id].view = true; });
  }
  // Built-in roles were seeded with "create" for what this screen calls "upload".
  const docs = raw?.documents;
  if (docs && docs.upload === undefined) base.documents.upload = Boolean(docs.create);
  return base;
}

export function isModuleFullyGranted(permissions, moduleId, actions) {
  return actions.every(a => !!permissions?.[moduleId]?.[a]);
}

export function setAllModuleActions(permissions, moduleId, actions, value) {
  const next = { ...permissions, [moduleId]: { ...(permissions[moduleId] || {}) } };

  if (value) {
    // Granting all: just set all to true
    for (const a of actions) next[moduleId][a] = true;
  } else {
    // Revoking all: clear everything
    for (const a of actions) next[moduleId][a] = false;
  }
  return next;
}

export function isCategoryFullyGranted(permissions, category) {
  return category.modules.every(mod =>
    isModuleFullyGranted(permissions, mod.id, mod.actions)
  );
}

export function setAllCategoryActions(permissions, category, value) {
  let next = permissions;
  for (const mod of category.modules) {
    next = setAllModuleActions(next, mod.id, mod.actions, value);
  }
  return next;
}

/** Count granted actions across a permissions object. */
export function countGrantedPermissions(permissions) {
  let total = 0, granted = 0;
  for (const cat of PERMISSION_CATEGORIES) {
    for (const mod of cat.modules) {
      for (const action of mod.actions) {
        total++;
        if (permissions?.[mod.id]?.[action]) granted++;
      }
    }
  }
  return { granted, total };
}

// ── Human-readable permission descriptions ────────────────────────────────────
// Displayed in the permission matrix rows and capabilities panel.
// Shape: { moduleId: { actionId: "Plain English string" } }
export const PERMISSION_DESCRIPTIONS = {
  dashboard:   { view: "See the home dashboard and key metrics" },
  documents:   {
    view:   "See and open children's documents (anyone who can edit students can too)",
    upload: "Add documents and choose what parents see (anyone who can edit students can too)",
    delete: "Remove documents permanently",
    export: "Not used yet: opening a document already allows downloading it",
  },
  students: {
    view:   "Browse and search student profiles",
    create: "Enrol new students into the system",
    edit:   "Update student information and records",
    delete: "Permanently remove student profiles",
    export: "Download student data as spreadsheets",
  },
  my_franchise: {
    view:   "Open My Franchise: the franchise agreement and royalty statements from head office",
  },
  multi_branch: {
    view:   "Open the Multi-branch Dashboard on a computer: children, attendance, fees, profit, admissions and staff for every centre this owner runs",
    export: "Download the Multi-branch Dashboard as a spreadsheet (CSV)",
  },
  report_center: {
    view:   "Open Report Center on a computer: attendance, fees, staff and admissions reports (each also needs that module)",
    export: "Download Report Center tables as spreadsheets (CSV)",
  },
  extra_hours: {
    view:    "Open Daycare Extra Hours on a computer",
    edit:    "Change the extra hours rule (hours, grace, block, rate) and each child's own hours; recalculate days",
    approve: "Approve, lower or waive extra-hours charges before they are billed",
    export:  "Download extra-hours charges (CSV)",
  },
  fee_adjustments: {
    view:    "Open Discounts, Late Fees, Refunds & GST on a computer",
    create:  "Raise a refund against a payment (waits for approval unless the role can approve)",
    edit:    "Change sibling discounts, concessions, the late-fee rule and GST; add a discount or waive a late fee on a bill",
    approve: "Approve, reject and record the payout of refunds; their own refunds are approved on save",
    export:  "Download the GST report (CSV)",
  },
  inventory: {
    view:   "Open Inventory & School Store on a computer: stock, assets and store orders",
    create: "Add stock items and assets",
    edit:   "Record stock in, stock out and counts; edit items and assets; mark store orders paid, handed over or cancelled",
    delete: "Delete stock items and assets",
    export: "Download stock, stock history and the asset register as spreadsheets (CSV)",
  },
  expense_profit: {
    view:    "Open Expense & Profit on a computer: the school's expenses and the month's profit",
    create:  "Add an expense with its receipt (waits for approval unless the role can approve)",
    edit:    "Edit expenses (without approve: only their own, before it is approved)",
    delete:  "Delete expenses (without approve: only their own, before it is approved)",
    approve: "Approve or reject expenses; their own expenses are approved on save",
    export:  "Download expenses and the profit table as spreadsheets (CSV)",
  },
  admissions: {
    view:    "Open Enquiries: families who asked, follow-ups, the board and the numbers",
    create:  "Log a new enquiry from a call, walk-in or visit",
    edit:    "Update enquiries, log calls and notes, move stages, set follow-ups",
    approve: "Admit a child from an enquiry, mark one lost, or reopen it",
  },
  attendance: {
    view:   "View daily attendance records",
    mark:   "Mark students as present or absent",
    edit:   "Correct past attendance entries",
    export: "Download attendance reports",
  },
  nap_tracking: {
    view: "View nap and rest time logs",
    mark: "Record nap start and end times",
    edit: "Correct nap log entries",
  },
  pickup_auth: {
    view:    "View pickup authorization records",
    create:  "Create new pickup authorizations",
    edit:    "Update pickup authorization details",
    approve: "Approve or reject pickup requests",
  },
  medical: {
    view: "View student health and medical records",
    edit: "Update medical information and allergy notes",
  },
  food_menu: {
    view:   "View daily food menus",
    create: "Plan and create new menus",
    edit:   "Update existing menu items",
    delete: "Remove menu entries",
  },
  analytics: {
    view:   "View financial and operational reports",
    export: "Download analytics data and reports",
  },
  staff: {
    view:   "View staff member profiles and details",
    create: "Create new staff accounts",
    edit:   "Update staff information and roles",
    delete: "Deactivate and remove staff accounts",
  },
  roles_permissions: {
    view:   "View role definitions and permission settings",
    manage: "Create, edit, and delete custom roles",
  },
  settings: {
    view: "View school and system settings",
    edit: "Change school configuration and preferences",
  },
  notifications: {
    view:   "See notifications and announcements",
    create: "Send notifications to parents and staff",
    manage: "Manage notification templates and settings",
  },
  incidents: {
    view:    "View reported safety incidents",
    create:  "Report a new incident",
    edit:    "Update incident details and status",
    approve: "Acknowledge or close incident reports",
  },
  visitors: {
    view: "Sign visitors in and out at the front desk and book expected visitors",
  },
  care_hygiene: {
    view: "View diaper change and hygiene logs",
    mark: "Log a hygiene or care routine",
    edit: "Correct hygiene log entries",
  },
  medication: {
    view: "See medicine requests from parents and the doses due today",
    mark: "Record a dose as given or not given",
    edit: "Stop a parent's medicine request",
  },
  parent_app: {
    view:   "Access parent-facing app features",
    manage: "Configure parent app settings and content",
  },
  holidays:      { view: "View the school holiday calendar" },
  notices:       { view: "View posted notices" },
  announcements: { view: "View announcements" },
  events:        { view: "View scheduled events" },
  ptm:           { view: "View parent-teacher meeting scheduling" },
  whatsapp_sms: {
    view: "Open WhatsApp & SMS on a computer: messages sent to parents and whether they arrived",
    edit: "Switch messages on or off, choose what goes out, send a test and stop a number (messages are charged)",
  },
  reels: {
    view:   "Watch and download the school's reels",
    create: "Make reels from photos and videos and save them to the library",
    edit:   "Rename reels and change their description",
    delete: "Delete reels from the library",
  },
  consent_forms: {
    view:   "See which parents have signed a consent form and remind the rest",
    create: "Write consent forms from templates",
    edit:   "Send forms to parents, change due dates, close and reopen them",
    delete: "Delete draft forms",
  },
  vaccination_growth: {
    view:    "See each child's vaccines, due and overdue doses, and height and weight against the WHO standards",
    create:  "Add the school's own vaccines to the schedule",
    edit:    "Change the vaccine schedule: switch IAP doses off, add or remove the school's own",
    delete:  "Remove dose records and height/weight measurements",
    mark:    "Record a dose from the vaccination card and enter height and weight",
    approve: "Verify a dose a parent reported, or send it back with a reason",
    export:  "Download overdue vaccines and growth flags from Report Center",
  },
  transport: {
    view:   "See van routes, stops, riders and today's trips on the map",
    create: "Add van routes with their stops and children",
    edit:   "Change routes, stops, drivers and which child rides where",
    delete: "Remove van routes",
    mark:   "Run a trip on the phone: share the van's location and mark children on and off",
  },
  timetable: {
    view:   "See each class's timetable for the week, with day changes",
    create: "Build a class's weekly timetable and add day changes",
    edit:   "Change weekly timetables and day changes",
    delete: "Remove day changes",
  },
  home_activities: {
    view:   "See what each class was sent and which families did it, with their photos and notes",
    create: "Add home activities from the suggestions or write new ones",
    edit:   "Change and send activities, attach worksheets, and reply to families",
    delete: "Remove activities other people added, with the families' answers",
  },
  lesson_plans: {
    view: "Open and edit lesson plans, use the activity library, tick activities done and share weeks with parents (the year plan and deleting plans need the admin tier)",
  },
  assessments: {
    view: "Open progress reports, rate skills, write remarks and submit reports (reviewing, publishing, terms and the skills checklist need the admin tier)",
  },
  parent_chat:   { view: "Read every parent conversation in the school and reply to it" },
  staff_attendance:         { view: "View your own staff attendance record" },
  staff_attendance_manage:  { view: "View and manage staff attendance & shifts for others" },
  staff_leave:              { view: "View your own leave record" },
  staff_leave_manage:       { view: "Approve leave and manage leave types for others" },
  staff_checklists:         { view: "See and tick the checklists assigned to you, with notes and photos" },
  staff_hiring:             {
    view:    "See job openings, applicants, their CVs and interviews",
    create:  "Add openings and applicants",
    edit:    "Change openings and applicants, move stages, set interviews",
    approve: "Hire an applicant or mark them not selected",
    delete:  "Delete applicants with their details, and empty openings",
  },
  staff_training:           { view: "See your own training, take courses and send in certificates" },
  staff_training_manage:    {
    view:   "See everyone's training records and who is missing what",
    create: "Add trainings, records and sessions",
    edit:   "Change trainings, courses and records, confirm what staff send in, mark attendance",
    delete: "Archive trainings and delete records",
  },
  staff_checklists_manage:  {
    view:   "See today's checklists for everyone, completion history and the Report Center section",
    create: "Create checklists and start onboarding for a new joiner",
    edit:   "Change checklists and tick anyone's list",
    delete: "Archive checklists",
  },
  staff_payroll:            { view: "View your own payroll" },
  staff_payroll_manage:     { view: "Process payroll for others" },
  staff_performance:        { view: "View your own performance record" },
  staff_performance_manage: { view: "Manage performance reviews for others" },
};

// ── Risk levels ───────────────────────────────────────────────────────────────
// "safe"      — default, no visual indicator
// "sensitive" — amber dot: affects privacy or data visibility
// "critical"  — red dot: irreversible or high-impact action
export const RISK_LEVELS = {
  "vaccination_growth.delete": "sensitive",
  "students.delete":          "critical",
  "staff.delete":             "critical",
  "roles_permissions.manage": "critical",
  "documents.delete":         "critical",
  "pickup_auth.approve":      "sensitive",
  "incidents.approve":        "sensitive",
  "admissions.approve":       "sensitive",
  "students.export":          "sensitive",
  "analytics.export":         "sensitive",
  "report_center.export":     "sensitive",
  "multi_branch.view":        "sensitive",
  "my_franchise.view":        "sensitive",
  "multi_branch.export":      "sensitive",
  "whatsapp_sms.edit":        "sensitive",
  "expense_profit.view":      "sensitive",
  "expense_profit.approve":   "sensitive",
  "expense_profit.delete":    "sensitive",
  "expense_profit.export":    "sensitive",
  "inventory.delete":         "sensitive",
  "extra_hours.edit":         "sensitive",
  "extra_hours.approve":      "sensitive",
  "fee_adjustments.edit":     "sensitive",
  "fee_adjustments.approve":  "sensitive",
  "fee_adjustments.export":   "sensitive",
  "settings.edit":            "sensitive",
  "staff.create":             "sensitive",
  "staff.edit":               "sensitive",
  "notifications.manage":     "sensitive",
  "medical.edit":             "sensitive",
};

/** Return the risk level for a module+action pair. */
export function getRiskLevel(moduleId, actionId) {
  return RISK_LEVELS[`${moduleId}.${actionId}`] || "safe";
}

/** Return the human-readable description for a module+action pair. */
export function getPermDescription(moduleId, actionId) {
  return PERMISSION_DESCRIPTIONS[moduleId]?.[actionId] || null;
}

/**
 * Derive a plain-English capability summary from a permissions object.
 * Returns { can: Item[], cannot: Item[] } where Item = { desc, risk, module, action, catIcon }.
 * "cannot" only includes sensitive/critical actions that are NOT granted.
 */
export function deriveCapabilities(permissions = {}) {
  const can    = [];
  const cannot = [];

  for (const cat of PERMISSION_CATEGORIES) {
    for (const mod of cat.modules) {
      const modPerms = permissions[mod.id] || {};
      for (const action of mod.actions) {
        const desc = getPermDescription(mod.id, action);
        if (!desc) continue;
        const risk = getRiskLevel(mod.id, action);
        if (modPerms[action]) {
          can.push({ desc, risk, module: mod.id, action, catIcon: cat.icon, catLabel: cat.label, catId: cat.id });
        } else if (risk === "critical" || risk === "sensitive") {
          cannot.push({ desc, risk, module: mod.id, action, catIcon: cat.icon, catLabel: cat.label, catId: cat.id });
        }
      }
    }
  }

  return { can, cannot };
}

// ── Role templates ────────────────────────────────────────────────────────────
// One-click presets for new role creation.
export const ROLE_TEMPLATES = [
  {
    id:          "teacher",
    label:       "Teacher",
    emoji:       "🎓",
    description: "Daily classroom and student care operations",
    color:       "#059669",
    category:    "academic",
    homeRoute:   "/child-presence",
    permissions: {
      dashboard:   { view: true },
      students:    { view: true, create: false, edit: false, delete: false, export: false },
      attendance:  { view: true, mark: true,   edit: true,  export: false },
      nap_tracking:{ view: true, mark: true,   edit: true },
      pickup_auth: { view: true, create: false, edit: false, approve: false },
      medical:     { view: true, edit: false },
      food_menu:   { view: true, create: false, edit: false, delete: false },
      documents:   { view: true, upload: false, delete: false, export: false },
    },
  },
  {
    id:          "accountant",
    label:       "Accountant",
    emoji:       "📊",
    description: "Financial management, invoicing and reporting",
    color:       "#2563eb",
    category:    "operations",
    homeRoute:   "/dashboard",
    permissions: {
      dashboard: { view: true },
      students:  { view: true, create: false, edit: false, delete: false, export: true },
      analytics: { view: true, export: true },
      documents: { view: true, upload: true,  delete: false, export: true },
    },
  },
  {
    id:          "reception",
    label:       "Reception",
    emoji:       "🏫",
    description: "Front desk, check-in and pickup management",
    color:       "#d97706",
    category:    "operations",
    homeRoute:   "/",
    permissions: {
      dashboard:   { view: true },
      students:    { view: true, create: false, edit: false, delete: false, export: false },
      attendance:  { view: true, mark: true,   edit: false, export: false },
      pickup_auth: { view: true, create: true,  edit: true,  approve: false },
    },
  },
  {
    id:          "center_head",
    label:       "Center Head",
    emoji:       "🏢",
    description: "Full access scoped to their center",
    color:       "#0891b2",
    category:    "management",
    homeRoute:   "/",
    permissions: {
      dashboard:         { view: true },
      students:          { view: true, create: true,  edit: true,  delete: false, export: true },
      admissions:        { view: true, create: true,  edit: true,  approve: true },
      attendance:        { view: true, mark: true,    edit: true,  export: true },
      nap_tracking:      { view: true, mark: true,    edit: true },
      pickup_auth:       { view: true, create: true,  edit: true,  approve: true },
      medical:           { view: true, edit: true },
      food_menu:         { view: true, create: true,  edit: true,  delete: false },
      analytics:         { view: true, export: false },
      report_center:     { view: true, export: true },
      staff:             { view: true, create: true,  edit: true,  delete: false },
      roles_permissions: { view: true, manage: false },
      settings:          { view: true, edit: true },
      documents:         { view: true, upload: true,  delete: false, export: true },
    },
  },
  {
    id:          "parent_support",
    label:       "Parent Support",
    emoji:       "💬",
    description: "Parent communication and support",
    color:       "#7c3aed",
    category:    "support",
    homeRoute:   "/",
    permissions: {
      dashboard:     { view: true },
      students:      { view: true, create: false, edit: false, delete: false, export: false },
      pickup_auth:   { view: true, create: false, edit: false, approve: false },
      notifications: { view: true, create: true,  manage: false },
      parent_app:    { view: true, manage: false },
    },
  },
  {
    id:          "transport",
    label:       "Transport",
    emoji:       "🚌",
    description: "Pickup authorization and transport management",
    color:       "#ea580c",
    category:    "operations",
    homeRoute:   "/pickup-authorization",
    permissions: {
      dashboard:   { view: true },
      students:    { view: true, create: false, edit: false, delete: false, export: false },
      pickup_auth: { view: true, create: true,  edit: true,  approve: true },
      transport:   { view: true, create: false, edit: false, delete: false, mark: true },
    },
  },
];
