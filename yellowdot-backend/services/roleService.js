/**
 * roleService.js — Firestore-backed dynamic role & permission management
 * ────────────────────────────────────────────────────────────────────────
 * Collection: roles/{roleId}
 *
 * Role doc fields:
 *   roleId        — doc ID (slug for system roles, auto-ID for custom)
 *   schoolId      — tenant scoping
 *   name          — display name
 *   description   — plain-text purpose
 *   color         — hex colour string
 *   isSystem      — cannot be deleted, only edited
 *   isActive      — soft-disable without deleting
 *   homeRoute     — landing page after login
 *   permissions   — { moduleId: { action: bool } }
 *   centerAccess  — [] = all centres; [id, …] = restricted
 *   classAccess   — [] = all classes; [name, …] = restricted
 *   usersCount    — denormalised (updated by userService on assign/remove)
 *   createdAt, updatedAt, createdBy, updatedBy
 *
 * Auth-middleware integration:
 *   getPermissionsForRole(roleId, schoolId) → string[]
 *   Returns route-key array for the role, with 60-second in-process cache.
 *   Invalidate on every mutation via invalidateCache(roleId, schoolId).
 */

const { db } = require("../firebaseAdmin");
const { withHrDefaults } = require("../config/hrRoleDefaults");
const { planVisibleAccess, applyVisibleAccess } = require("./accessVisibility");

const col    = () => db.collection("roles");
const nowISO = () => new Date().toISOString();

// ── Audit trail ───────────────────────────────────────────────────────────────
// Every writer of a role doc — this service, and the one-off RBAC scripts in
// scripts/ — records what it did here, so the Activity tab in the Roles UI is
// the whole story and not just the subset of changes that happened to be made
// through the UI. Scripts call this directly (see scripts/grantBillingRbac.js).
//
// Never throws: a failed audit write must not roll back a permission change
// that already landed. It does warn, because a silent failure here used to be
// indistinguishable from "nothing ever happened".
const AUDIT_COLLECTION = "permissionAuditLogs";

async function writeAuditLog({ roleId, schoolId, action, actorId, changes = [], timestamp }) {
  const entry = {
    roleId,
    schoolId,
    action,
    actorId:   actorId || "system",
    timestamp: timestamp || nowISO(),
  };
  if (Array.isArray(changes) && changes.length) entry.changes = changes;

  try {
    await db.collection(AUDIT_COLLECTION).add(entry);
    return { ok: true };
  } catch (err) {
    console.warn(`[roleService] audit write failed (${action} on ${roleId}):`, err.message);
    return { ok: false, error: err.message };
  }
}

// Which modules actually differ between two permission maps. Used so a
// PERMISSIONS_UPDATED entry names the modules that moved instead of leaving
// the reader to diff two 95-key objects by eye.
function changedModules(before = {}, after = {}) {
  const ids = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const out = [];
  for (const id of ids) {
    if (JSON.stringify(before?.[id] ?? null) !== JSON.stringify(after?.[id] ?? null)) out.push(id);
  }
  return out.sort();
}

const STATIC_ROLE_PERMS = {
  developer:    ["*"],
  super_admin:  ["*"],

  // Runs the operator console (/platform/*) and nothing else. Deliberately
  // NOT a bypass role and deliberately NOT "*": the whole point is an account
  // that can manage which schools are live without being able to read inside
  // any of them.
  //
  // Static, like `parent` below, rather than a SYSTEM_ROLES entry with an
  // editable Firestore matrix. Two reasons:
  //   1. RolesPermissions.jsx builds its module list from SIDEBAR_GROUPS, and
  //      `tenant_management` is a sidebar item id — so the school roles editor
  //      can already write that key into a custom role document. Routing this
  //      grant through MODULE_ROUTE_MAP would retroactively activate any such
  //      grant already sitting in Firestore.
  //   2. Whoever holds roles_permissions.manage could then edit it. The
  //      permission deciding who can suspend a school does not belong in a
  //      school's own roles UI.
  //
  // Impersonation is excluded on purpose (docs/platform-access-model.md §4.1):
  // it is the only action in the console that reads children's records, so it
  // stays a separate capability rather than something "manage" implies.
  platform_admin: ["profile", "tenant-management"],
  admin: [
    "dashboard","students","attendance","nap-tracker","food-menu","food-consumption",
    "parent-checkin","pickup-authorization","pickup-history",
    "profile","settings","user-management","roles-permissions",
    "holidays","notices","announcements",
    "academics-classes","academics-batches",
    "academics-teacher-allocation","academics-classroom-allocation",
    // Phase 1 (§12) — restores access to shipped modules that no role could
    // reach: absent from both MODULE_ROUTE_MAP and this baseline, so the
    // union in _fetchAndCache() excluded them for every role document.
    "academics-student-allocation","care-hygiene","cctv","child-journey","events","families","incidents","ptm","qr-management","staff-checkout",
  ],
  center_owner: [
    "dashboard","students","attendance","nap-tracker","food-menu","food-consumption",
    "parent-checkin","pickup-authorization","pickup-history",
    "profile","settings","user-management","roles-permissions",
    "holidays","notices","announcements",
    "academics-classes","academics-batches",
    "academics-teacher-allocation","academics-classroom-allocation",
    // Phase 1 (§12) — restores access to shipped modules that no role could
    // reach: absent from both MODULE_ROUTE_MAP and this baseline, so the
    // union in _fetchAndCache() excluded them for every role document.
    "academics-student-allocation","care-hygiene","cctv","child-journey","events","families","incidents","ptm","qr-management","staff-checkout",
  ],
  center_admin: [
    "dashboard","students","attendance","nap-tracker","food-menu","food-consumption",
    "parent-checkin","pickup-authorization","pickup-history",
    "profile","settings","user-management","roles-permissions",
    "holidays","notices","announcements","cctv",
    "academics-classes","academics-batches",
    "academics-teacher-allocation","academics-classroom-allocation",
    "families",
    // Phase 1 (§12) — restores access to shipped modules that no role could
    // reach: absent from both MODULE_ROUTE_MAP and this baseline, so the
    // union in _fetchAndCache() excluded them for every role document.
    "academics-student-allocation","care-hygiene","child-journey","events","incidents","ptm","qr-management","staff-checkout",
  ],
  teacher: [
    "dashboard","attendance","nap-tracker","food-menu","food-consumption",
    "students","parent-checkin","profile",
    "holidays","notices","announcements",
    "academics-classes","academics-batches",
    // Phase 1 (§12) — restores access to shipped modules that no role could
    // reach: absent from both MODULE_ROUTE_MAP and this baseline, so the
    // union in _fetchAndCache() excluded them for every role document.
    "academics-student-allocation","care-hygiene","cctv","child-journey","events","incidents","ptm","staff-checkout",
  ],
  accountant: [
    "dashboard","students","profile",
    ],
  reception: [
    "dashboard","students","attendance","parent-checkin",
    "pickup-authorization","pickup-history","profile",
    // Phase 1 (§12) — restores access to shipped modules that no role could
    // reach: absent from both MODULE_ROUTE_MAP and this baseline, so the
    // union in _fetchAndCache() excluded them for every role document.
    "staff-checkout",
  ],
  parent: [
    "dashboard","parent-checkin","pickup-history","profile",
  ],
};

// ── Module → route-key mapping ────────────────────────────────────────────────
// Each module's "view" action grants the listed route keys.
const MODULE_ROUTE_MAP = {
  dashboard:         ["dashboard"],
  students:          ["students"],
  // Module 37: the Admissions page. Still opens Students too, as it always
  // has, so a custom role granted only "admissions" keeps what it had.
  admissions:        ["admissions", "students"],
  // Report Center: one page, read-only. Each section also needs its own
  // module's page (see routes/reportCenterRoutes.js).
  report_center:     ["report-center"],
  // Expense & Profit: one page (expenses with approval, and the month's profit).
  expense_profit:    ["expense-profit"],
  // Multi-branch dashboard: every centre an owner runs, side by side (read-only).
  multi_branch:      ["multi-branch"],
  // My Franchise: a franchise owner's agreement and royalty statements (read-only).
  my_franchise:      ["my-franchise"],
  // Reel Maker: one page (make a reel in the browser, keep a library of them).
  reels:             ["reel-maker"],
  // WhatsApp & SMS: one page (messages sent to parents, what goes out, on/off).
  whatsapp_sms:      ["whatsapp-sms"],
  // Inventory & School Store: one page (stock, assets, store orders). Parents
  // reach the store through /api/parent/store, not this page.
  inventory:         ["inventory"],
  // Discounts, Late Fees, Refunds & GST: one page; changes Billing invoices.
  fee_adjustments:   ["fee-adjustments"],
  extra_hours:       ["extra-hours"],
  attendance:        ["attendance"],
  nap_tracking:      ["nap-tracker"],
  pickup_auth:       ["pickup-authorization","pickup-history"],
  medical:           [],                   // sub-feature of students
  food_menu:         ["food-menu","food-consumption"],
  analytics:         ["analytics"],
  staff:             ["user-management"],
  roles_permissions: ["roles-permissions"],
  settings:          ["settings"],
  cctv:              ["cctv"],
  notifications:     [],
  parent_app:        ["parent-checkin"],
  documents:         [],
  communications:    ["holidays","notices","announcements"],
  // Legacy: grants all four academics pages. Kept for older role documents;
  // the Roles & Permissions page uses the three modules below instead.
  academics:         ["academics-classes","academics-batches",
                      "academics-teacher-allocation","academics-classroom-allocation"],
  // The page's own academics modules (mirrors rbacConfig.js). Until these were
  // added here, ticking them on the page granted nothing on the server.
  classes_batches:     ["academics-classes","academics-batches"],
  academic_allocation: ["academics-teacher-allocation","academics-classroom-allocation"],
  student_enrollment:  ["academics-student-allocation"],
  // Pages no module could grant before: only STATIC_ROLE_PERMS gave them.
  qr_management:       ["qr-management"],
  staff_checkout:      ["staff-checkout"],
  family_management: ["families"],
  // Closes the access-diff gap: these three modules were entirely absent from
  // this map, so deriveRouteKeys() could never emit their routeKeys for ANY
  // Firestore role document, no matter what the matrix said. `observations`
  // also fixes a frontend/backend divergence — rbacConfig.js (frontend) has
  // always had this entry; this backend copy simply never did.
  incidents:          ["incidents"],
  care_hygiene:       ["care-hygiene"],
  medication:         ["medication"],
  parent_chat:        ["parent-chat"],
  observations:       ["child-journey"],
  journey_media:      ["child-journey"],
  artwork:            ["child-journey"],
  certificates:       ["certificates"],
  billing:            ["billing"],
  visitors:           ["visitors"],
  consent_forms:      ["consent-forms"],
  lesson_plans:       ["lesson-plans"],
  home_activities:    ["home-activities"],
  timetable:          ["timetable"],
  // Staff Checklists: my lists (every staff role) and building / compliance.
  staff_checklists:        ["staff-checklists"],
  staff_checklists_manage: ["staff-checklists-manage"],
  // Staff Hiring & Training: applicants, my training, and running training.
  staff_hiring:            ["staff-hiring"],
  staff_training:          ["staff-training"],
  staff_training_manage:   ["staff-training-manage"],
  transport:          ["transport"],
  vaccination_growth: ["vaccination-growth"],
  assessments:        ["assessments"],
  // Staff Management module — view grants dashboard + directory + dept/desig.
  // Sub-actions (create/edit/delete) are governed by manage flag in matrix.
  staff_management:  ["staff-dashboard","staff-management","departments","designations"],
  // Staff HR — split from staff_management so Attendance/Leave/Payroll/
  // Performance can be granted independently of each other and of the base
  // HR directory. "(self)" modules were previously unreachable via any
  // Firestore matrix at all — only STATIC_ROLE_PERMS granted them, and that
  // baseline can never be individually revoked from a role. Mirrors rbacConfig.js.
  staff_attendance:         ["staff-attendance"],
  staff_attendance_manage:  ["staff-attendance-manage","staff-shifts"],
  staff_leave:              ["staff-leave"],
  staff_leave_manage:       ["staff-leave-approve","staff-leave-types"],
  staff_payroll:            ["staff-payroll"],
  staff_payroll_manage:     ["staff-payroll-process"],
  staff_performance:        ["staff-performance"],
  staff_performance_manage: ["staff-performance-manage"],
  // Communications — split from the "communications" blanket grant below so
  // Holidays/Notices/Announcements/Events/PTM are independently toggleable.
  // "communications" (below) is left in place for any already-seeded role
  // doc that still carries it — this is purely additive, not a rename.
  holidays:      ["holidays"],
  notices:       ["notices"],
  announcements: ["announcements"],
  events:        ["events"],
  ptm:           ["ptm"],
  // all, so a Firestore role doc could never individually grant or withhold
  // that route stays bypass-only by design (see permissions.js).
};

// ── Derive route keys from granular permission matrix ─────────────────────────
function deriveRouteKeys(permissions = {}) {
  const keys = new Set(["profile"]); // always granted
  for (const [moduleId, actions] of Object.entries(permissions)) {
    if (actions?.view) {
      (MODULE_ROUTE_MAP[moduleId] || []).forEach(k => keys.add(k));
    }
  }
  return [...keys];
}

// ── In-process 60-second cache ────────────────────────────────────────────────
// Each slot stores: { routeKeys, matrix, exp }
// Both getPermissionsForRole() and getRoleMatrix() share the same cache slot
// so a single Firestore read serves both callers.
const _cache = new Map();

function _cacheKey(roleId, schoolId) { return `${schoolId}:${roleId}`; }

function invalidateCache(roleId, schoolId) {
  _cache.delete(_cacheKey(roleId, schoolId));
  _customMeta.delete(`${schoolId}:${roleId}`);
}

// ── Where a school's roles are stored ─────────────────────────────────────────
//
// Every school has its own copy of the built-in roles. A copy lives at
// roles/{schoolId}__{roleId}. The first school's were written before there was
// a second one, at roles/{roleId}; they stay there and belong to that school
// alone. Until this split, those documents answered for EVERY school: one
// school's edits changed another's access, and only the first could edit them.
//
// Outside this file a built-in role is always just "teacher" or "admin", the
// value held on logins and employees. Custom roles use their own document id.

const _systemRole = (roleId) => SYSTEM_ROLES.find(r => r.roleId === roleId) || null;
const _ownId      = (roleId, schoolId) => `${schoolId}__${roleId}`;

/** The role id a document stands for: "teacher" for roles/{schoolId}__teacher. */
function roleIdOf(docId, data = {}) {
  const prefix = `${data.schoolId}__`;
  return data.schoolId && docId.startsWith(prefix) ? docId.slice(prefix.length) : docId;
}

/**
 * The stored document for a role, or null. With a schoolId, a built-in role
 * resolves to that school's own copy and never to another school's. Without
 * one, roleId is a document id (scripts that walk the collection).
 */
async function _find(roleId, schoolId) {
  if (schoolId && _systemRole(roleId)) {
    const own = await col().doc(_ownId(roleId, schoolId)).get();
    if (own.exists) return own;
    const first = await col().doc(roleId).get();
    return first.exists && first.data().schoolId === schoolId ? first : null;
  }
  const snap = await col().doc(roleId).get();
  return snap.exists ? snap : null;
}

// ── Internal: fetch role data from Firestore and populate cache ───────────────
async function _fetchAndCache(roleId, schoolId) {
  const key = _cacheKey(roleId, schoolId);

  try {
    const snap = await _find(roleId, schoolId);
    // A school whose copies have not been written yet works on the defaults.
    const doc = snap ? snap.data() : schoolId && _systemRole(roleId) ? { ..._systemRole(roleId), schoolId } : null;
    if (doc) {
      if (doc.schoolId === schoolId) {
        const matrix  = doc.permissions || {};
        // The role document alone decides: what is ticked on Roles &
        // Permissions is exactly what the role gets. STATIC_ROLE_PERMS used to
        // be merged in here too, adding pages the page never showed and nobody
        // could switch off; scripts/makeAccessVisible.js ticked those instead.
        // It remains the fallback below when the document cannot be read.
        const routeKeys = deriveRouteKeys(matrix);
        _cache.set(key, { routeKeys, matrix, exp: Date.now() + 60_000 });
        return { routeKeys, matrix };
      }
    }
  } catch (err) {
    console.warn("[roleService] Firestore lookup failed, using static fallback:", err.message);
  }

  // Static fallback (route keys only — matrix will be empty object for unknown roles)
  const routeKeys = STATIC_ROLE_PERMS[roleId] || [];
  _cache.set(key, { routeKeys, matrix: {}, exp: Date.now() + 30_000 });
  return { routeKeys, matrix: {} };
}

// ── Invalidate cache for all roles (used after bulk permission updates) ───────
function invalidateCacheAll() {
  _cache.clear();
  _customMeta.clear();
}

// ── Permission resolution for auth middleware ─────────────────────────────────
/**
 * Returns an array of route-key strings for the given role.
 * Priority: bypass roles → Firestore doc → static fallback.
 * Results are cached for 60 s to avoid per-request Firestore reads.
 */
async function getPermissionsForRole(roleId, schoolId) {
  if (roleId === "developer" || roleId === "super_admin") return ["*"];
  if (roleId === "parent") return STATIC_ROLE_PERMS.parent;
  if (roleId === "platform_admin") return STATIC_ROLE_PERMS.platform_admin;
  if (roleId === "franchise_hq") return [];   // its pages go by role, not permissions (franchiseOrgService)

  const key    = _cacheKey(roleId, schoolId);
  const cached = _cache.get(key);
  if (cached && Date.now() < cached.exp) return cached.routeKeys;

  const { routeKeys } = await _fetchAndCache(roleId, schoolId);
  return routeKeys;
}

/**
 * Returns the granular permission matrix { moduleId: { action: bool } } for the role.
 * Shares the same cache slot as getPermissionsForRole — zero extra Firestore reads
 * when both are called on the same request (middleware calls both in sequence).
 */
async function getRoleMatrix(roleId, schoolId) {
  if (roleId === "developer" || roleId === "super_admin") return { _bypass: true };
  if (roleId === "parent") return {};
  // Empty like parent's: the console gates on role, not on granular actions,
  // and an invented matrix here would be a second source of truth for the
  // same grant.
  if (roleId === "platform_admin" || roleId === "franchise_hq") return {};

  const key    = _cacheKey(roleId, schoolId);
  const cached = _cache.get(key);
  if (cached && Date.now() < cached.exp) return cached.matrix;

  const { matrix } = await _fetchAndCache(roleId, schoolId);
  return matrix;
}

// ── Default system roles (seeded once per school) ─────────────────────────────
const SYSTEM_ROLES = [
  {
    roleId:      "admin",
    name:        "Admin",
    description: "Full administrative access to all modules",
    color:       "#7c3aed",
    isSystem:    true,
    homeRoute:   "/",
    permissions: {
      dashboard:         { view: true },
      students:          { view: true, create: true, edit: true, delete: true, export: true },
      admissions:        { view: true, create: true, edit: true, approve: true },
      report_center:     { view: true, export: true },
      expense_profit:    { view: true, create: true, edit: true, delete: true, approve: true, export: true },
      inventory:         { view: true, create: true, edit: true, delete: true, export: true },
      reels:             { view: true, create: true, edit: true, delete: true },
      whatsapp_sms:      { view: true, edit: true },
      fee_adjustments:   { view: true, create: true, edit: true, approve: true, export: true },
      // Daycare extra hours: the rule, review/waive, billed on the next invoice.
      extra_hours:       { view: true, edit: true, approve: true, export: true },
      attendance:        { view: true, mark: true, edit: true, export: true },
      nap_tracking:      { view: true, mark: true, edit: true },
      pickup_auth:       { view: true, create: true, edit: true, approve: true },
      medical:           { view: true, edit: true },
      food_menu:         { view: true, create: true, edit: true, delete: true },
      analytics:         { view: true, export: true },
      staff:             { view: true, create: true, edit: true, delete: true },
      // Employees, departments and designations: a new school adds its staff here.
      staff_management:  { view: true, create: true, edit: true, delete: true },
      roles_permissions: { view: true, manage: true },
      settings:          { view: true, edit: true },
      cctv:              { view: true, manage: true },
      notifications:     { view: true, create: true, manage: true },
      parent_app:        { view: true, manage: true },
      documents:         { view: true, create: true, delete: true, export: true },
      communications:    { view: true, create: true, edit: true, delete: true },
      // Added to close the access-diff / D2-D3 gap (INTEGRATION_VALIDATION.md):
      // these three modules had no PERMISSION_CATEGORIES entry at all, so no
      // role document — seeded or custom — could ever grant them, regardless
      // of what STATIC_ROLE_PERMS or the sidebar said.
      incidents:         { view: true, create: true, edit: true, approve: true },
      care_hygiene:      { view: true, mark: true, edit: true },
      medication:        { view: true, mark: true, edit: true },
      parent_chat:       { view: true },
      observations:      { view: true, create: true, edit: true, delete: true },
      holidays:      { view: true },
      notices:       { view: true },
      announcements: { view: true },
      events:        { view: true },
      ptm:           { view: true },
      // Certificates — the admin tier issues and revokes; a certificate is a
      // formal document printing a signatory's name, so writes are not a
      // classroom-level action. Teachers get view-only below.
      certificates:  { view: true, create: true, edit: true, delete: true },
      // Billing & Payments — "delete" is the reversal tier, not a row delete:
      // nothing in this module is ever hard-deleted. It gates voiding an
      // invoice, crediting one and reversing a payment, which is why the
      // accountant below has every other action but not this one.
      billing:       { view: true, create: true, edit: true, delete: true },
      // Visitor Management: the front desk's gate log. One permission: whoever
      // holds the page signs visitors in and out and books expected ones.
      visitors:      { view: true },
      // Digital Forms & Consent: writing, sending and closing forms speaks for
      // the school (routes/consentFormRoutes.js keeps those to this tier).
      consent_forms: { view: true, create: true, edit: true, delete: true },
      // Lesson Plans & Curriculum: the year plan, deleting plans and other
      // people's library activities are this tier (routes/lessonPlanRoutes.js).
      lesson_plans:  { view: true, create: true, edit: true, delete: true },
      // Home activities: weekly ideas sent to a class's families (routes/homeActivityRoutes.js).
      home_activities: { view: true, create: true, edit: true, delete: true },
      // Timetable: weekly schedules per class and day changes (routes/timetableRoutes.js).
      timetable:     { view: true, create: true, edit: true, delete: true },
      // Staff Checklists: build checklists, start onboarding, see compliance.
      staff_checklists: { view: true },
      staff_checklists_manage: { view: true, create: true, edit: true, delete: true },
      // Staff Hiring & Training: openings and applicants, trainings, records, sessions, courses.
      staff_hiring:   { view: true, create: true, edit: true, approve: true, delete: true },
      staff_training: { view: true },
      staff_training_manage: { view: true, create: true, edit: true, delete: true },
      // Transport: routes, stops, riders and trips with the van's live location (routes/transportRoutes.js).
      transport:     { view: true, create: true, edit: true, delete: true, mark: true },
      // Vaccination & growth: IAP schedule, dose records and verification, height/weight vs WHO (routes/vaccinationRoutes.js).
      vaccination_growth: { view: true, create: true, edit: true, delete: true, mark: true, approve: true, export: true },
      // Assessments: reviewing, publishing, the checklist and terms are this
      // tier (routes/assessmentRoutes.js); teachers rate and submit.
      assessments:   { view: true, create: true, edit: true, delete: true },
    },
  },
  {
    roleId:      "center_owner",
    name:        "Center Owner",
    description: "Ownership-level access, equivalent to Admin for their school",
    color:       "#0f172a",
    isSystem:    true,
    homeRoute:   "/",
    // D1 (INTEGRATION_VALIDATION.md): this role existed in permissions.js,
    // permissionsBackend.js, STATIC_ROLE_PERMS and ROLE_LABELS, but had no
    // entry here — so getRoleMatrix() returned {} for every center_owner
    // and every capability-gated surface (Dashboard, Care) rendered blank,
    // even though routeKey-gated screens worked via STATIC_ROLE_PERMS.
    // Mirrors "admin" exactly: the two roles are documented elsewhere as
    // carrying the same privilege, just a different home-route history.
    permissions: {
      dashboard:         { view: true },
      students:          { view: true, create: true, edit: true, delete: true, export: true },
      admissions:        { view: true, create: true, edit: true, approve: true },
      report_center:     { view: true, export: true },
      expense_profit:    { view: true, create: true, edit: true, delete: true, approve: true, export: true },
      multi_branch:      { view: true, export: true },
      my_franchise:      { view: true },
      inventory:         { view: true, create: true, edit: true, delete: true, export: true },
      reels:             { view: true, create: true, edit: true, delete: true },
      whatsapp_sms:      { view: true, edit: true },
      fee_adjustments:   { view: true, create: true, edit: true, approve: true, export: true },
      // Daycare extra hours: the rule, review/waive, billed on the next invoice.
      extra_hours:       { view: true, edit: true, approve: true, export: true },
      attendance:        { view: true, mark: true, edit: true, export: true },
      nap_tracking:      { view: true, mark: true, edit: true },
      pickup_auth:       { view: true, create: true, edit: true, approve: true },
      medical:           { view: true, edit: true },
      food_menu:         { view: true, create: true, edit: true, delete: true },
      analytics:         { view: true, export: true },
      staff:             { view: true, create: true, edit: true, delete: true },
      // Employees, departments and designations: a new school adds its staff here.
      staff_management:  { view: true, create: true, edit: true, delete: true },
      roles_permissions: { view: true, manage: true },
      settings:          { view: true, edit: true },
      cctv:              { view: true, manage: true },
      notifications:     { view: true, create: true, manage: true },
      parent_app:        { view: true, manage: true },
      documents:         { view: true, create: true, delete: true, export: true },
      communications:    { view: true, create: true, edit: true, delete: true },
      incidents:         { view: true, create: true, edit: true, approve: true },
      care_hygiene:      { view: true, mark: true, edit: true },
      medication:        { view: true, mark: true, edit: true },
      parent_chat:       { view: true },
      observations:      { view: true, create: true, edit: true, delete: true },
      holidays:      { view: true },
      notices:       { view: true },
      announcements: { view: true },
      events:        { view: true },
      ptm:           { view: true },
      // Certificates — the admin tier issues and revokes; a certificate is a
      // formal document printing a signatory's name, so writes are not a
      // classroom-level action. Teachers get view-only below.
      certificates:  { view: true, create: true, edit: true, delete: true },
      // Billing & Payments — "delete" is the reversal tier, not a row delete:
      // nothing in this module is ever hard-deleted. It gates voiding an
      // invoice, crediting one and reversing a payment, which is why the
      // accountant below has every other action but not this one.
      billing:       { view: true, create: true, edit: true, delete: true },
      // Visitor Management: the front desk's gate log. One permission: whoever
      // holds the page signs visitors in and out and books expected ones.
      visitors:      { view: true },
      // Digital Forms & Consent: writing, sending and closing forms speaks for
      // the school (routes/consentFormRoutes.js keeps those to this tier).
      consent_forms: { view: true, create: true, edit: true, delete: true },
      // Lesson Plans & Curriculum: the year plan, deleting plans and other
      // people's library activities are this tier (routes/lessonPlanRoutes.js).
      lesson_plans:  { view: true, create: true, edit: true, delete: true },
      // Home activities: weekly ideas sent to a class's families (routes/homeActivityRoutes.js).
      home_activities: { view: true, create: true, edit: true, delete: true },
      // Timetable: weekly schedules per class and day changes (routes/timetableRoutes.js).
      timetable:     { view: true, create: true, edit: true, delete: true },
      // Staff Checklists: build checklists, start onboarding, see compliance.
      staff_checklists: { view: true },
      staff_checklists_manage: { view: true, create: true, edit: true, delete: true },
      // Staff Hiring & Training: openings and applicants, trainings, records, sessions, courses.
      staff_hiring:   { view: true, create: true, edit: true, approve: true, delete: true },
      staff_training: { view: true },
      staff_training_manage: { view: true, create: true, edit: true, delete: true },
      // Transport: routes, stops, riders and trips with the van's live location (routes/transportRoutes.js).
      transport:     { view: true, create: true, edit: true, delete: true, mark: true },
      // Vaccination & growth: IAP schedule, dose records and verification, height/weight vs WHO (routes/vaccinationRoutes.js).
      vaccination_growth: { view: true, create: true, edit: true, delete: true, mark: true, approve: true, export: true },
      // Assessments: reviewing, publishing, the checklist and terms are this
      // tier (routes/assessmentRoutes.js); teachers rate and submit.
      assessments:   { view: true, create: true, edit: true, delete: true },
    },
  },
  {
    roleId:      "center_admin",
    name:        "Center Admin",
    description: "Full access scoped to their assigned center",
    color:       "#0891b2",
    isSystem:    true,
    homeRoute:   "/",
    permissions: {
      dashboard:         { view: true },
      students:          { view: true, create: true, edit: true, delete: false, export: true },
      admissions:        { view: true, create: true, edit: true, approve: true },
      report_center:     { view: true, export: true },
      expense_profit:    { view: true, create: true, edit: true, delete: true, approve: false, export: true },
      inventory:         { view: true, create: true, edit: true, delete: false, export: true },
      reels:             { view: true, create: true, edit: true, delete: false },
      whatsapp_sms:      { view: true, edit: false },
      fee_adjustments:   { view: true, create: true, edit: true, approve: false, export: true },
      // Daycare extra hours: the rule, review/waive, billed on the next invoice.
      extra_hours:       { view: true, edit: true, approve: true, export: true },
      attendance:        { view: true, mark: true, edit: true, export: true },
      nap_tracking:      { view: true, mark: true, edit: true },
      pickup_auth:       { view: true, create: true, edit: true, approve: true },
      medical:           { view: true, edit: true },
      food_menu:         { view: true, create: true, edit: true, delete: false },
      analytics:         { view: true, export: false },
      staff:             { view: true, create: true, edit: true, delete: false },
      // Employees: adds and edits staff. Cannot hand out the owner tier's roles
      // (staffController.guardOwnerTier).
      staff_management:  { view: true, create: true, edit: true, delete: false },
      roles_permissions: { view: true, manage: false },
      settings:          { view: true, edit: true },
      cctv:              { view: true, manage: true },
      notifications:     { view: true, create: true, manage: false },
      parent_app:        { view: true, manage: false },
      documents:         { view: true, create: true, delete: false, export: true },
      communications:    { view: true, create: true, edit: true, delete: false },
      incidents:         { view: true, create: true, edit: true, approve: true },
      care_hygiene:      { view: true, mark: true, edit: true },
      medication:        { view: true, mark: true, edit: true },
      parent_chat:       { view: true },
      observations:      { view: true, create: true, edit: true, delete: true },
      holidays:      { view: true },
      notices:       { view: true },
      announcements: { view: true },
      events:        { view: true },
      ptm:           { view: true },
      // Certificates — the admin tier issues and revokes; a certificate is a
      // formal document printing a signatory's name, so writes are not a
      // classroom-level action. Teachers get view-only below.
      certificates:  { view: true, create: true, edit: true, delete: true },
      // Billing & Payments — "delete" is the reversal tier, not a row delete:
      // nothing in this module is ever hard-deleted. It gates voiding an
      // invoice, crediting one and reversing a payment, which is why the
      // accountant below has every other action but not this one.
      billing:       { view: true, create: true, edit: true, delete: true },
      // Visitor Management: the front desk's gate log. One permission: whoever
      // holds the page signs visitors in and out and books expected ones.
      visitors:      { view: true },
      // Digital Forms & Consent: writing, sending and closing forms speaks for
      // the school (routes/consentFormRoutes.js keeps those to this tier).
      consent_forms: { view: true, create: true, edit: true, delete: true },
      // Lesson Plans & Curriculum: the year plan, deleting plans and other
      // people's library activities are this tier (routes/lessonPlanRoutes.js).
      lesson_plans:  { view: true, create: true, edit: true, delete: true },
      // Home activities: weekly ideas sent to a class's families (routes/homeActivityRoutes.js).
      home_activities: { view: true, create: true, edit: true, delete: true },
      // Timetable: weekly schedules per class and day changes (routes/timetableRoutes.js).
      timetable:     { view: true, create: true, edit: true, delete: true },
      // Staff Checklists: build checklists, start onboarding, see compliance.
      staff_checklists: { view: true },
      staff_checklists_manage: { view: true, create: true, edit: true, delete: true },
      // Staff Hiring & Training: openings and applicants, trainings, records, sessions, courses.
      staff_hiring:   { view: true, create: true, edit: true, approve: true, delete: true },
      staff_training: { view: true },
      staff_training_manage: { view: true, create: true, edit: true, delete: true },
      // Transport: routes, stops, riders and trips with the van's live location (routes/transportRoutes.js).
      transport:     { view: true, create: true, edit: true, delete: true, mark: true },
      // Vaccination & growth: IAP schedule, dose records and verification, height/weight vs WHO (routes/vaccinationRoutes.js).
      vaccination_growth: { view: true, create: true, edit: true, delete: true, mark: true, approve: true, export: true },
      // Assessments: reviewing, publishing, the checklist and terms are this
      // tier (routes/assessmentRoutes.js); teachers rate and submit.
      assessments:   { view: true, create: true, edit: true, delete: true },
    },
  },
  {
    roleId:      "teacher",
    name:        "Teacher",
    description: "Daily classroom and student care operations",
    color:       "#059669",
    isSystem:    true,
    homeRoute:   "/child-presence",
    permissions: {
      dashboard:         { view: true },
      students:          { view: true, create: false, edit: false, delete: false, export: false },
      attendance:        { view: true, mark: true, edit: true, export: false },
      nap_tracking:      { view: true, mark: true, edit: true },
      pickup_auth:       { view: true, create: false, edit: false, approve: false },
      medical:           { view: true, edit: false },
      food_menu:         { view: true, create: false, edit: false, delete: false },
      documents:         { view: true, create: false, delete: false, export: false },
      communications:    { view: true, create: false, edit: false, delete: false },
      // Matches the Teacher Care hub agreed in ACTION_CENTER_ARCHITECTURE_PLAN
      // §2a (Attendance, Daily Care, Child Journey, Pickup, Incidents,
      // Classroom) — these three were the ones with nowhere to be granted.
      incidents:         { view: true, create: true },
      care_hygiene:      { view: true, mark: true, edit: true },
      // Teachers give doses; stopping a parent's request is admin-tier.
      medication:        { view: true, mark: true },
      // Teachers see who in their class has signed and remind the rest.
      consent_forms:     { view: true },
      // Teachers plan their class's weeks, tick activities done and share them.
      lesson_plans:      { view: true, create: true, edit: true },
      // Teachers send their class home activities and answer families.
      home_activities:   { view: true, create: true, edit: true },
      // Teachers see their class's timetable; admins build it.
      timetable:         { view: true },
      // Staff Training: their own training, certificates and courses.
      staff_training:    { view: true },
      // Staff Checklists: ticks the duty lists assigned to them.
      staff_checklists:  { view: true },
      // Teachers can run a van trip (attendant on the phone) and see the routes.
      transport:         { view: true, mark: true },
      // Teachers record doses from the card and measure height and weight.
      vaccination_growth: { view: true, mark: true },
      // Teachers rate their class, write remarks and submit for review.
      assessments:       { view: true, create: true, edit: true },
      // Conversations belong to the centre: teachers read and reply too.
      parent_chat:       { view: true },
      observations:      { view: true, create: true, edit: true },
      holidays:      { view: true },
      notices:       { view: true },
      announcements: { view: true },
      events:        { view: true },
      ptm:           { view: true },
      // View-only: a class teacher needs to see whether her class has had its
      // certificates, but issuing them is an admin-tier action.
      certificates:  { view: true },
    },
  },
  {
    roleId:      "accountant",
    name:        "Accountant",
    description: "Reporting and student records",
    color:       "#2563eb",
    isSystem:    true,
    homeRoute:   "/dashboard",
    permissions: {
      dashboard:  { view: true },
      students:   { view: true, create: false, edit: false, delete: false, export: true },
      analytics:  { view: true, export: true },
      documents:  { view: true, create: true, delete: false, export: true },
      // The finance specialist: maintains the fee catalogue, raises invoices
      // and records payments. No "delete", so voiding an invoice, crediting
      // one and reversing a payment stay with the owner/admin tier.
      billing:    { view: true, create: true, edit: true, delete: false },
      // Staff Training: their own training, certificates and courses.
      staff_training:    { view: true },
      // Staff Checklists: ticks the duty lists assigned to them.
      staff_checklists: { view: true },
    },
  },
  {
    roleId:      "reception",
    name:        "Reception",
    description: "Front desk, student check-in and pickup management",
    color:       "#d97706",
    isSystem:    true,
    homeRoute:   "/",
    permissions: {
      dashboard:   { view: true },
      students:    { view: true, create: false, edit: false, delete: false, export: false },
      attendance:  { view: true, mark: true, edit: false, export: false },
      pickup_auth: { view: true, create: true, edit: true, approve: false },
      // Front desk: answers "how much do we owe?" at pickup and records the
      // cash or UPI payment just handed over. Cannot raise an invoice, edit
      // the catalogue, or unwind a payment once recorded.
      billing:     { view: true, create: true, edit: false, delete: false },
      // Visitor Management: the front desk's gate log. One permission: whoever
      // holds the page signs visitors in and out and books expected ones.
      visitors:      { view: true },
      // Staff Training: their own training, certificates and courses.
      staff_training:    { view: true },
      // Staff Checklists: ticks the duty lists assigned to them.
      staff_checklists: { view: true },
      // Transport: the front desk can run a van trip and see the routes.
      transport:     { view: true, mark: true },
      // The front desk collects vaccination cards: records and verifies doses.
      vaccination_growth: { view: true, mark: true, approve: true },
    },
  },
];

// Default Staff HR access (config/hrRoleDefaults.js) — kept in one place so
// SYSTEM_ROLES, the emulator seed and the top-up script cannot drift apart.
for (const r of SYSTEM_ROLES) r.permissions = withHrDefaults(r.roleId, r.permissions);

// Pages a built-in role has always had (STATIC_ROLE_PERMS) are ticked as
// modules in its default permissions, so new schools see them on Roles &
// Permissions and can switch them off. See services/accessVisibility.js.
const VISIBLE_ACCESS_ROLES = new Set(["admin", "center_owner", "center_admin", "teacher", "accountant", "reception"]);
function withVisibleAccess(roleId, permissions) {
  if (!VISIBLE_ACCESS_ROLES.has(roleId)) return permissions;
  const { add } = planVisibleAccess({ permissions, hiddenKeys: STATIC_ROLE_PERMS[roleId] || [], moduleRouteMap: MODULE_ROUTE_MAP });
  return applyVisibleAccess(permissions, add);
}
for (const r of SYSTEM_ROLES) r.permissions = withVisibleAccess(r.roleId, r.permissions);

// ── Seed default roles for a school ──────────────────────────────────────────
async function seedDefaultRoles(schoolId) {
  if (!schoolId) throw _validation("A school is required.");
  const batch = db.batch();
  const now   = nowISO();

  for (const r of SYSTEM_ROLES) {
    if (!(await _find(r.roleId, schoolId))) {
      batch.set(col().doc(_ownId(r.roleId, schoolId)), {
        ...r,
        schoolId,
        isActive:   true,
        usersCount: 0,
        createdAt:  now,
        updatedAt:  now,
        createdBy:  "system",
        updatedBy:  "system",
      });
    }
  }

  await batch.commit();
  return true;
}

// ── CRUD ──────────────────────────────────────────────────────────────────────

async function getAll(schoolId) {
  const snap = await col()
    .where("schoolId", "==", schoolId)
    .get();

  const roles = snap.docs.map(d => ({ ...d.data(), roleId: roleIdOf(d.id, d.data()) }));
  roles.sort((a, b) => {
    // System roles first, then alphabetical
    if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
    return (a.name || "").localeCompare(b.name || "");
  });
  return roles;
}

async function getOne(roleId, schoolId) {
  const snap = await _find(roleId, schoolId);
  if (!snap) return null;
  return { ...snap.data(), roleId: roleIdOf(snap.id, snap.data()) };
}

async function create(data, actorId, schoolId) {
  if (!BASE_ROLES.has(data.baseRole)) throw _validation("Choose which built-in role this role is based on.");
  const ref = col().doc(); // auto-ID for custom roles
  const now = nowISO();

  const doc = {
    roleId:       ref.id,
    schoolId,
    name:         (data.name || "").trim(),
    description:  (data.description || "").trim(),
    color:        data.color || "#6366f1",
    isSystem:     false,
    isActive:     true,
    baseRole:     data.baseRole,
    homeRoute:    data.homeRoute || "/",
    permissions:  data.permissions || {},
    centerAccess: Array.isArray(data.centerAccess) ? data.centerAccess : [],
    classAccess:  Array.isArray(data.classAccess)  ? data.classAccess  : [],
    usersCount:   0,
    createdAt:    now,
    updatedAt:    now,
    createdBy:    actorId,
    updatedBy:    actorId,
  };

  await ref.set(doc);

  await writeAuditLog({
    roleId:    ref.id,
    schoolId,
    action:    "ROLE_CREATED",
    actorId,
    timestamp: now,
  });

  return doc;
}

async function update(id, data, actorId, forSchool) {
  const snap = await _find(id, forSchool);
  if (!snap) return null;
  const ref = snap.ref, roleId = roleIdOf(snap.id, snap.data());

  const patch = { updatedAt: nowISO(), updatedBy: actorId };

  if (data.name        !== undefined) patch.name        = (data.name || "").trim();
  if (data.description !== undefined) patch.description = (data.description || "").trim();
  if (data.color       !== undefined) patch.color       = data.color;
  if (data.isActive    !== undefined) patch.isActive    = Boolean(data.isActive);
  if (data.homeRoute   !== undefined) patch.homeRoute   = data.homeRoute;
  if (data.centerAccess !== undefined) patch.centerAccess = data.centerAccess;
  if (data.classAccess  !== undefined) patch.classAccess  = data.classAccess;
  if (data.baseRole !== undefined && data.baseRole !== snap.data().baseRole) {
    // Set once. Logins store the base role next to the custom role id, and
    // getLoginAccess only honours a custom role whose base still matches —
    // changing it would silently cut off everyone who holds the role.
    if (snap.data().isSystem)        throw _validation("Built-in roles have no base role.");
    if (snap.data().baseRole)        throw _validation("A role's base role cannot be changed once set.");
    if (!BASE_ROLES.has(data.baseRole)) throw _validation("Choose a valid built-in role.");
    patch.baseRole = data.baseRole;
  }

  await ref.update(patch);

  await writeAuditLog({
    roleId,
    schoolId:  snap.data().schoolId,
    action:    "ROLE_UPDATED",
    changes:   Object.keys(patch).filter(k => k !== "updatedAt" && k !== "updatedBy"),
    actorId,
    timestamp: patch.updatedAt,
  });

  invalidateCache(roleId, snap.data().schoolId);
  return { ...snap.data(), ...patch, roleId };
}

async function updatePermissions(id, permissions, actorId, forSchool) {
  const snap = await _find(id, forSchool);
  if (!snap) return null;
  const ref = snap.ref, roleId = roleIdOf(snap.id, snap.data());

  const now   = nowISO();
  const patch = { permissions, updatedAt: now, updatedBy: actorId };
  await ref.update(patch);

  await writeAuditLog({
    roleId,
    schoolId:  snap.data().schoolId,
    action:    "PERMISSIONS_UPDATED",
    changes:   changedModules(snap.data().permissions || {}, permissions),
    actorId,
    timestamp: now,
  });

  invalidateCache(roleId, snap.data().schoolId);
  return { ...snap.data(), ...patch, roleId };
}

async function remove(roleId, actorId, forSchool) {
  const snap = await _find(roleId, forSchool);
  if (!snap) return null;
  const ref = snap.ref;

  const doc = snap.data();
  if (doc.isSystem) throw new Error("System roles cannot be deleted.");
  if (doc.usersCount > 0) throw new Error("Reassign all users before deleting this role.");
  // usersCount is never maintained, so check the real holders: a login whose
  // custom role vanished would fail closed to no access at all.
  const [logins, staff] = await Promise.all([
    db.collection("users").where("roleId", "==", roleId).limit(1).get(),
    db.collection("staff").where("role", "==", roleId).get(),
  ]);
  if (!logins.empty || staff.docs.some(d => !d.data().deletedAt)) {
    throw new Error("Reassign all staff before deleting this role.");
  }

  await ref.delete();

  await writeAuditLog({
    roleId,
    schoolId: doc.schoolId,
    action:   "ROLE_DELETED",
    actorId,
  });

  invalidateCache(roleId, doc.schoolId);
  return true;
}

// ── Who holds each role ───────────────────────────────────────────────────────
//
// usersCount on a role document was described as "maintained by userService"
// but nothing ever wrote it, so every role showed 0 staff and the delete
// safeguard keyed on it never fired. The count is now derived from the staff
// records themselves (staff.role holds a built-in or custom role id), which is
// also what decides each person's access via the Employees → login sync.

/** Map of roleId -> [{ staffId, name, email, loginStatus }] for live employees. */
async function staffByRole(schoolId) {
  const snap = await db.collection("staff").where("schoolId", "==", schoolId).get();
  const byRole = new Map();
  for (const d of snap.docs) {
    const s = d.data();
    if (s.deletedAt || !s.role) continue;
    const name = s.displayName || `${s.firstName || ""} ${s.lastName || ""}`.trim() || s.name || "";
    const row = { staffId: d.id, name, email: s.email || "", loginStatus: s.loginStatus || "not_linked" };
    byRole.set(s.role, [...(byRole.get(s.role) || []), row]);
  }
  for (const rows of byRole.values()) rows.sort((a, b) => a.name.localeCompare(b.name));
  return byRole;
}

// ── Custom roles assigned to people ───────────────────────────────────────────
//
// A custom role is "based on" one built-in staff role. A login that holds it
// stores both: role = the base (every authorize("admin", ...) check, the
// firestore.rules role checks and ROLE_HOME keep working unchanged) and
// roleId = the custom role (permissions and the matrix come from it).

const BASE_ROLES = new Set(["admin", "center_owner", "center_admin", "teacher", "accountant", "reception"]);

function _validation(message) {
  const e = new Error(message);
  e.code = "VALIDATION";
  return e;
}

/**
 * The role an employee may be given: a built-in staff role, or an active
 * custom role of this school with a valid base. null for anything else.
 */
async function resolveAssignable(roleId, schoolId) {
  if (!roleId) return null;
  if (BASE_ROLES.has(roleId)) return { roleId, baseRole: roleId, custom: false };
  const snap = await col().doc(roleId).get();
  if (!snap.exists) return null;
  const d = snap.data();
  if (d.isSystem || d.schoolId !== schoolId || d.isActive === false || !BASE_ROLES.has(d.baseRole)) return null;
  return { roleId, baseRole: d.baseRole, custom: true, name: d.name || "" };
}

const _customMeta = new Map();   // `${schoolId}:${roleId}` -> { usable, baseRole, exp }

/**
 * Permissions and matrix for a login holding role (+ optional custom roleId).
 *
 * The custom role is honoured only if it is a non-system role document of the
 * login's own school whose baseRole equals the login's role. Anything else —
 * a roleId naming a built-in role, another school's role, a deleted role, a
 * mismatched base — is refused with NO permissions rather than falling back
 * to the base role: a stray roleId must never widen or quietly change access.
 * Archived custom roles keep working for the people who already hold them.
 */
async function getLoginAccess(role, roleId, schoolId) {
  const plain = !roleId || roleId === role || role === "developer" || role === "super_admin" || role === "parent";
  if (plain) {
    return {
      roleId:      role,
      permissions: await getPermissionsForRole(role, schoolId),
      roleMatrix:  await getRoleMatrix(role, schoolId),
    };
  }
  const key = `${schoolId}:${roleId}`;
  let meta = _customMeta.get(key);
  if (!meta || Date.now() > meta.exp) {
    const snap = await col().doc(roleId).get().catch(() => null);
    const d = snap && snap.exists ? snap.data() : null;
    // Cache facts about the role, not a verdict: the base-role check below
    // depends on the caller, and caching "ok" for one login would wave
    // through another login whose role does not match.
    meta = {
      usable:   !!d && !d.isSystem && d.schoolId === schoolId,
      baseRole: d ? d.baseRole || "" : "",
      exp:      Date.now() + 60_000,
    };
    _customMeta.set(key, meta);
  }
  if (!meta.usable || meta.baseRole !== role) {
    console.warn(`[roleService] login holds custom role ${roleId} that does not resolve for role=${role} school=${schoolId} — no permissions`);
    return { roleId, permissions: [], roleMatrix: {} };
  }
  return {
    roleId,
    permissions: await getPermissionsForRole(roleId, schoolId),
    roleMatrix:  await getRoleMatrix(roleId, schoolId),
  };
}

async function getAuditLogs(roleId, schoolId, limit = 50) {
  const snap = await db.collection(AUDIT_COLLECTION)
    .where("roleId", "==", roleId)
    .where("schoolId", "==", schoolId)
    .orderBy("timestamp", "desc")
    .limit(limit)
    .get();
  return snap.docs.map(d => d.data());
}

module.exports = {
  getAll,
  getOne,
  roleIdOf,
  create,
  update,
  updatePermissions,
  remove,
  seedDefaultRoles,
  getPermissionsForRole,
  getRoleMatrix,
  getLoginAccess,
  resolveAssignable,
  staffByRole,
  BASE_ROLES: [...BASE_ROLES],
  invalidateCache,
  invalidateCacheAll,
  deriveRouteKeys,
  SYSTEM_ROLES,
  withVisibleAccess,
  // Read-only, for scripts/reportHiddenAccess.js and makeAccessVisible.js.
  STATIC_ROLE_PERMS,
  MODULE_ROUTE_MAP,
  getAuditLogs,
  writeAuditLog,
};
