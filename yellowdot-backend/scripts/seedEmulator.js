/**
 * seedEmulator.js — deterministic demo tenant for the Firebase Emulator Suite
 * ─────────────────────────────────────────────────────────────────────
 * Usage:  npm run seed:emulator        (from yellowdot-backend)
 *         npm run dev:local            (from the repo root — starts + seeds)
 *
 * ⛔ REFUSES TO RUN outside the emulator. assertEmulatorOnly() is the first
 * statement executed, before firebase-admin is even required, so there is no
 * code path in which this file can touch production.
 *
 * ── Deterministic ─────────────────────────────────────────────────────────
 * Every document id is fixed and every value derives from a seeded PRNG, so
 * two runs produce byte-identical data. Re-running is idempotent (documents
 * are overwritten by id, never appended), which means integration results are
 * comparable across runs and a failure is reproducible.
 *
 * Dates are anchored to TODAY so the Dashboard and Care surfaces have live
 * data every day without reseeding: attendance is for today.
 * overdue relative to today, and one child always has a birthday today.
 */

const { assertEmulatorOnly } = require("../platform/devEnv/emulatorGuard");

// Interlock BEFORE anything else — including the Admin SDK import.
const guard = assertEmulatorOnly("seedEmulator.js");

const { db, auth } = require("../firebaseAdmin");
const { withHrDefaults } = require("../config/hrRoleDefaults");
const { withVisibleAccess } = require("../services/roleService");

const SCHOOL_ID = process.env.SCHOOL_ID || "demo-school";
const TENANT_ID = SCHOOL_ID;
const CENTER_ID = "demo-centre-north";

// ── Deterministic PRNG (mulberry32) ──────────────────────────────────────────
let _seed = 0x5eed;
function rnd() {
  _seed |= 0; _seed = (_seed + 0x6D2B79F5) | 0;
  let t = Math.imul(_seed ^ (_seed >>> 15), 1 | _seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = arr => arr[Math.floor(rnd() * arr.length)];

// ── Date helpers ─────────────────────────────────────────────────────────────
const { schoolToday } = require("../utils/schoolDate");
const TODAY = new Date(`${schoolToday()}T12:00:00Z`);
const iso = d => d.toISOString().slice(0, 10);
const TODAY_ISO = schoolToday();   // the school day, not the UTC one: they differ until 5:30 am in India
function daysAgo(n) { const d = new Date(TODAY); d.setDate(d.getDate() - n); return d; }
function atTime(h, m = 0) { const d = new Date(TODAY); d.setHours(h, m, 0, 0); return d.toISOString(); }
/** dd/mm/yyyy — the format the app's DOB parser expects. */
const ddmmyyyy = d => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

// ── Demo users — one per supported role ──────────────────────────────────────
// Emulator-only fixtures. The password is intentionally well-known and appears
// in the console banner; it authenticates nothing outside this local emulator.
const DEMO_PASSWORD = "demo1234";

const DEMO_USERS = [
  { uid: "demo-super",      email: "super@demo.local",      name: "Sana Platform",  role: "super_admin"  },
  { uid: "demo-owner",      email: "owner@demo.local",      name: "Omar Owner",     role: "center_owner" },
  { uid: "demo-principal",  email: "principal@demo.local",  name: "Priya Principal",role: "admin"        },
  { uid: "demo-centeradmin",email: "centeradmin@demo.local",name: "Chandra Admin",  role: "center_admin" },
  { uid: "demo-teacher",    email: "teacher@demo.local",    name: "Tara Teacher",   role: "teacher"      },
  { uid: "demo-reception",  email: "reception@demo.local",  name: "Rhea Reception", role: "reception"    },
  { uid: "demo-accountant", email: "accountant@demo.local", name: "Anil Accounts",  role: "accountant"   },
  { uid: "demo-parent",     email: "parent@demo.local",     name: "Meera Parent",   role: "parent"       },
];

const CLASSES = [
  { id: "cls-butterfly", name: "Butterfly Room", batch: "Morning" },
  { id: "cls-sunflower", name: "Sunflower Room", batch: "Morning" },
  { id: "cls-rainbow",   name: "Rainbow Room",   batch: "Afternoon" },
];

const FIRST = ["Aarav","Diya","Vihaan","Anaya","Kabir","Myra","Reyansh","Saira","Advik","Kiara",
               "Ishaan","Aadhya","Arjun","Navya","Rudra","Prisha","Vivaan","Anvi"];
const LAST  = ["Sharma","Patel","Iyer","Nair","Reddy","Kapoor","Menon","Bose"];

// ─────────────────────────────────────────────────────────────────────────────

async function wipe(collections) {
  for (const name of collections) {
    const snap = await db.collection(name).get();
    if (snap.empty) continue;
    // Batched deletes, 400 at a time — emulator has no quota but batches cap at 500.
    let batch = db.batch(); let n = 0;
    for (const doc of snap.docs) {
      batch.delete(doc.ref); n++;
      if (n % 400 === 0) { await batch.commit(); batch = db.batch(); }
    }
    await batch.commit();
  }
}

/**
 * N3 fix (INTEGRATION_VALIDATION.md): update-in-place instead of delete +
 * recreate. Deleting a user immediately invalidates every ID/refresh token
 * tied to that UID, so any browser session signed in as a demo account was
 * signed out mid-reseed — annoying during exactly the kind of iterative
 * testing this environment exists for.
 *
 * `updateUser()` on an existing UID does NOT invalidate live sessions (the
 * Auth emulator only revokes on deleteUser() or an explicit
 * revokeRefreshTokens() call, neither of which happens here) — so a session
 * that was active before a reseed is still active after it. Deliberately
 * NOT resetting the password on update: it is a fixed constant that never
 * legitimately drifts, and re-setting it on every run would be pure
 * downside (a further, unnecessary write) for zero benefit.
 */
async function seedAuthUsers() {
  for (const u of DEMO_USERS) {
    const patch = { email: u.email, displayName: u.name, emailVerified: true };
    try {
      await auth.getUser(u.uid);
      await auth.updateUser(u.uid, patch);           // exists — update, keep sessions alive
    } catch {
      await auth.createUser({ uid: u.uid, password: DEMO_PASSWORD, ...patch });
    }
  }
  return DEMO_USERS.length;
}

async function seedUsersAndStaff() {
  const batch = db.batch();
  for (const u of DEMO_USERS) {
    // authMiddleware resolves the profile from users/{uid}
    batch.set(db.collection("users").doc(u.uid), {
      userId: u.uid, email: u.email, name: u.name, role: u.role,
      schoolId: SCHOOL_ID, centerId: CENTER_ID, centers: [CENTER_ID],
      active: true, createdAt: new Date().toISOString(),
    });
    if (u.role !== "parent") {
      batch.set(db.collection("staff").doc(u.uid), {
        staffId: u.uid, userId: u.uid, name: u.name, email: u.email, role: u.role,
        // linkedUserId is what self-service (my payslips, my leave, ...) and
        // the Employees -> login role sync look up. userId above is not read
        // by anything; without this every demo employee was an orphan.
        linkedUserId: u.uid, loginStatus: "active",
        // The HR record's own name and status fields — `name` alone left every
        // demo employee nameless ("?") and in Draft on the Employees page.
        firstName: u.name.split(" ")[0], lastName: u.name.split(" ").slice(1).join(" "),
        displayName: u.name, employmentStatus: "active",
        schoolId: SCHOOL_ID, centerId: CENTER_ID,
        departmentId: u.role === "accountant" ? "dept-finance" : "dept-academic",
        // The principal manages everyone — gives `team` scope something real to
        // resolve once HR endpoints become scope-aware (§2c.1).
        reportingManagerId: u.uid === "demo-principal" ? null : "demo-principal",
        active: true,
      });
    }
  }
  await batch.commit();
  return DEMO_USERS.length;
}

/**
 * Role documents — INCLUDING center_owner.
 *
 * D1 in INTEGRATION_VALIDATION.md: production seeds no center_owner role doc,
 * so that role's capability matrix is empty and the new surfaces render blank.
 * The emulator seeds it so the role can actually be validated. This is FIXTURE
 * data — it does not change production, where the fix is still pending review.
 */
async function seedRoles() {
  const full = (...mods) => Object.fromEntries(mods.map(m => [m, {
    view: true, create: true, edit: true, delete: true,
    export: true, approve: true, manage: true, mark: true, upload: true,
  }]));
  const viewOnly = (...mods) => Object.fromEntries(mods.map(m => [m, { view: true }]));

  const ROLES = {
    admin: {
      name: "Principal",
      permissions: {
        ...full("students", "attendance", "analytics",
                "staff", "settings", "roles_permissions", "notifications",
                "incidents", "care_hygiene", "medication", "parent_chat", "observations", "nap_tracking",
                "food_menu", "pickup_auth", "classes_batches", "staff_management",
                "certificates", "billing", "documents"),
        ...viewOnly("visitors"),
        consent_forms: { view: true, create: true, edit: true, delete: true },
        lesson_plans:  { view: true, create: true, edit: true, delete: true },
        home_activities: { view: true, create: true, edit: true, delete: true },
        timetable:     { view: true, create: true, edit: true, delete: true },
        staff_checklists: { view: true },
        staff_checklists_manage: { view: true, create: true, edit: true, delete: true },
        staff_hiring: { view: true, create: true, edit: true, approve: true, delete: true },
        staff_training: { view: true },
        staff_training_manage: { view: true, create: true, edit: true, delete: true },
        transport:     { view: true, create: true, edit: true, delete: true, mark: true },
        vaccination_growth: { view: true, create: true, edit: true, delete: true, mark: true, approve: true, export: true },
        assessments:   { view: true, create: true, edit: true, delete: true },
        admissions:    { view: true, create: true, edit: true, approve: true },
        report_center: { view: true, export: true },
        expense_profit: { view: true, create: true, edit: true, delete: true, approve: true, export: true },
        inventory:      { view: true, create: true, edit: true, delete: true, export: true },
        reels:          { view: true, create: true, edit: true, delete: true },
        whatsapp_sms:   { view: true, edit: true },
        fee_adjustments: { view: true, create: true, edit: true, approve: true, export: true },
        // Daycare extra hours: the rule, review/waive, billed on the next invoice.
        extra_hours:       { view: true, edit: true, approve: true, export: true },
      },
    },
    center_owner: {
      name: "Centre Owner",
      permissions: {
        ...full("students", "attendance", "analytics",
                "staff", "settings", "notifications", "incidents", "care_hygiene", "medication", "parent_chat",
                "observations", "nap_tracking", "food_menu", "pickup_auth",
                "classes_batches", "staff_management", "certificates",
                "billing", "documents"),
        ...viewOnly("visitors"),
        consent_forms: { view: true, create: true, edit: true, delete: true },
        lesson_plans:  { view: true, create: true, edit: true, delete: true },
        home_activities: { view: true, create: true, edit: true, delete: true },
        timetable:     { view: true, create: true, edit: true, delete: true },
        staff_checklists: { view: true },
        staff_checklists_manage: { view: true, create: true, edit: true, delete: true },
        staff_hiring: { view: true, create: true, edit: true, approve: true, delete: true },
        staff_training: { view: true },
        staff_training_manage: { view: true, create: true, edit: true, delete: true },
        transport:     { view: true, create: true, edit: true, delete: true, mark: true },
        vaccination_growth: { view: true, create: true, edit: true, delete: true, mark: true, approve: true, export: true },
        assessments:   { view: true, create: true, edit: true, delete: true },
        admissions:    { view: true, create: true, edit: true, approve: true },
        report_center: { view: true, export: true },
        expense_profit: { view: true, create: true, edit: true, delete: true, approve: true, export: true },
        multi_branch: { view: true, export: true },
        my_franchise: { view: true },
        inventory:      { view: true, create: true, edit: true, delete: true, export: true },
        reels:          { view: true, create: true, edit: true, delete: true },
        whatsapp_sms:   { view: true, edit: true },
        fee_adjustments: { view: true, create: true, edit: true, approve: true, export: true },
        // Daycare extra hours: the rule, review/waive, billed on the next invoice.
        extra_hours:       { view: true, edit: true, approve: true, export: true },
      },
    },
    center_admin: {
      name: "Centre Admin",
      permissions: {
        staff_management: { view: true, create: true, edit: true, delete: false },
        ...full("students", "attendance", "analytics",
                "incidents", "care_hygiene", "medication", "parent_chat", "observations", "pickup_auth", "food_menu",
                "certificates", "billing"),
        ...viewOnly("visitors"),
        consent_forms: { view: true, create: true, edit: true, delete: true },
        lesson_plans:  { view: true, create: true, edit: true, delete: true },
        home_activities: { view: true, create: true, edit: true, delete: true },
        timetable:     { view: true, create: true, edit: true, delete: true },
        staff_checklists: { view: true },
        staff_checklists_manage: { view: true, create: true, edit: true, delete: true },
        staff_hiring: { view: true, create: true, edit: true, approve: true, delete: true },
        staff_training: { view: true },
        staff_training_manage: { view: true, create: true, edit: true, delete: true },
        transport:     { view: true, create: true, edit: true, delete: true, mark: true },
        vaccination_growth: { view: true, create: true, edit: true, delete: true, mark: true, approve: true, export: true },
        assessments:   { view: true, create: true, edit: true, delete: true },
        admissions:    { view: true, create: true, edit: true, approve: true },
        report_center: { view: true, export: true },
        expense_profit: { view: true, create: true, edit: true, delete: true, approve: false, export: true },
        inventory:      { view: true, create: true, edit: true, delete: false, export: true },
        reels:          { view: true, create: true, edit: true, delete: false },
        whatsapp_sms:   { view: true, edit: false },
        fee_adjustments: { view: true, create: true, edit: true, approve: false, export: true },
        // Daycare extra hours: the rule, review/waive, billed on the next invoice.
        extra_hours:       { view: true, edit: true, approve: true, export: true },
        documents: { view: true, create: true, delete: false },
      },
    },
    teacher: {
      name: "Teacher",
      permissions: {
        ...viewOnly("students", "classes_batches", "documents"),
        attendance:   { view: true, mark: true, edit: true },
        care_hygiene: { view: true, mark: true, edit: true },
        medication:   { view: true, mark: true },
        parent_chat:  { view: true },
        // Mirroring roleService.SYSTEM_ROLES: teachers track and remind only.
        consent_forms: { view: true },
        // Mirroring roleService.SYSTEM_ROLES: teachers plan, tick and share weeks.
        lesson_plans: { view: true, create: true, edit: true },
        home_activities: { view: true, create: true, edit: true },
        timetable:    { view: true },
        // Mirroring roleService.SYSTEM_ROLES: ticks their duty lists.
        staff_checklists: { view: true },
        staff_training: { view: true },
        transport:    { view: true, mark: true },
        vaccination_growth: { view: true, mark: true },
        // Mirroring roleService.SYSTEM_ROLES: teachers rate, remark and submit.
        assessments:  { view: true, create: true, edit: true },
        observations: { view: true, create: true, edit: true },
        nap_tracking: { view: true, mark: true },
        food_menu:    { view: true, mark: true },
        incidents:    { view: true, create: true },
        pickup_auth:  { view: true },
        // View-only, mirroring roleService.SYSTEM_ROLES: a teacher reads the
        // certificate register but the admin tier issues and revokes.
        certificates: { view: true },
        // Self-service HR at `self` scope — exercises the §2c.1 ladder.
        staff_management: { view: "self" },
      },
    },
    reception: {
      name: "Reception",
      permissions: {
        ...viewOnly("students"),
        attendance:  { view: true, mark: true },
        pickup_auth: { view: true, create: true, edit: true, approve: true },
        incidents:   { view: true },
        notifications: { view: true, create: true },
        // Front desk takes money at pickup but never unwinds it, mirroring
        // roleService.SYSTEM_ROLES. Granting a module in only one of the two
        // maps leaves it invisible locally to every non-bypass account.
        billing:     { view: true, create: true },
        // Visitor Management, mirroring roleService.SYSTEM_ROLES (one permission).
        visitors:    { view: true },
        staff_checklists: { view: true },
        staff_training: { view: true },
        // Transport, mirroring roleService.SYSTEM_ROLES: runs van trips.
        transport:   { view: true, mark: true },
        // Vaccination & growth, mirroring roleService.SYSTEM_ROLES.
        vaccination_growth: { view: true, mark: true, approve: true },
      },
    },
    accountant: {
      name: "Accountant",
      permissions: {
        ...viewOnly("students"),
        ...full("analytics"),
        documents:   { view: true, create: true },
        // The finance specialist: catalogue, invoices and payments, but no
        // "delete", so voids, credit notes and reversals stay admin-tier.
        billing:     { view: true, create: true, edit: true },
        staff_checklists: { view: true },
        staff_training: { view: true },
      },
    },
  };

  const batch = db.batch();
  for (const [roleId, def] of Object.entries(ROLES)) {
    batch.set(db.collection("roles").doc(roleId), {
      roleId, name: def.name, schoolId: SCHOOL_ID, isSystem: true,
      // Staff HR defaults come from the same table as roleService.SYSTEM_ROLES.
      // Same defaults as roleService.SYSTEM_ROLES: HR access, then the pages
      // built-in roles always had, ticked so they show on Roles & Permissions.
      permissions: withVisibleAccess(roleId, withHrDefaults(roleId, def.permissions)), updatedAt: new Date().toISOString(),
    });
  }
  await batch.commit();
  return Object.keys(ROLES).length;
}

async function seedTenant() {
  await db.collection("tenants").doc(TENANT_ID).set({
    tenantId: TENANT_ID,
    schoolName: "KUE BOXS Demo Preschool",
    slug: "demo",
    status: "active",
    subscriptionPlan: "professional",
    // Three-layer flags (§2c.2): tenant overrides on top of platform defaults.
    features: { DAILY_CARE: true, CHILD_JOURNEY: true, LIVE_DASHBOARD: true },
    branches: [{ branchId: CENTER_ID, name: "North Centre", centerId: CENTER_ID }],
    createdAt: new Date().toISOString(),
  });
  await db.collection("settings").doc(SCHOOL_ID).set({
    schoolId: SCHOOL_ID, schoolName: "KUE BOXS Demo Preschool",
    schoolEndTime: atTime(17, 0),
  }, { merge: true });
  return 1;
}

async function seedClasses() {
  const batch = db.batch();
  for (const c of CLASSES) {
    batch.set(db.collection("classes").doc(c.id), {
      classId: c.id, name: c.name, batch: c.batch, schoolId: SCHOOL_ID, centerId: CENTER_ID,
    });
  }
  await batch.commit();
  return CLASSES.length;
}

function buildStudents() {
  const students = [];
  for (let i = 0; i < 18; i++) {
    const cls = CLASSES[i % CLASSES.length];
    // Student 0 always has a birthday TODAY so the birthdays widget is never
    // empty; the rest are spread across the year deterministically.
    const dob = i === 0
      ? new Date(TODAY.getFullYear() - 4, TODAY.getMonth(), TODAY.getDate())
      : new Date(TODAY.getFullYear() - 3 - (i % 3), (TODAY.getMonth() + i) % 12, ((i * 7) % 27) + 1);
    const studentId = `stu-${String(i + 1).padStart(3, "0")}`;
    students.push({
      id: studentId,
      // Written as a FIELD as well as the document id, because that is what a
      // student created through studentService.create() looks like. Seeding it
      // with only the document id left every parent-facing endpoint denying
      // with NO_LINKED_STUDENT: the parent↔child lookup matched the record and
      // then read `studentId: undefined` off it.
      studentId,
      // CANONICAL Firestore field names. studentService reads `studentName`
      // and `dob` (lowercase) and PROJECTS them to Student_Name / DOB in the
      // API response — writing `name`/`DOB` here produced records the API
      // returned with empty names and no birthdays. Caught by the first
      // emulator integration run.
      studentName: `${FIRST[i]} ${LAST[i % LAST.length]}`,
      dob: ddmmyyyy(dob),
      // Kept for any consumer reading the document directly rather than the API.
      name: `${FIRST[i]} ${LAST[i % LAST.length]}`,
      class: cls.name, classId: cls.id, batch: cls.batch,
      // FIRST alternates boy, girl; Vaccination & growth needs it for the WHO lines.
      gender: i % 2 === 0 ? "Male" : "Female",
      schoolId: SCHOOL_ID, centerId: CENTER_ID,
      admissionDate: iso(daysAgo(200 + i)),
      active: true,
      // The demo parent is linked to exactly one child, so the parent app has
      // something to show. Without a student carrying this address, every
      // child-scoped parent endpoint denies and the whole parent module can
      // only be exercised by hand-editing fixtures.
      ...(i === 0 ? { motherEmail: "parent@demo.local" } : {}),
    });
  }
  return students;
}

async function seedStudents(students) {
  const batch = db.batch();
  for (const s of students) batch.set(db.collection("students").doc(s.id), s);
  await batch.commit();
  return students.length;
}

/**
 * Attendance for TODAY — deliberately INCOMPLETE.
 *
 * 12 of 18 children are marked (10 present, 2 absent), leaving 6 unmarked so
 * the `attendance-pending` task provider always has something to report and
 * the attendance widget shows a realistic partial figure.
 */
async function seedAttendance(students) {
  const batch = db.batch();
  let present = 0, absent = 0;
  students.slice(0, 12).forEach((s, i) => {
    const isAbsent = i === 3 || i === 9;
    if (isAbsent) absent++; else present++;
    const id = `ATT-${TODAY_ISO}-${s.id}`;
    batch.set(db.collection("attendance").doc(id), {
      entryId: id, date: TODAY_ISO, studentId: s.id, studentName: s.name,
      class: s.class, status: isAbsent ? "Absent" : "Present",
      checkIn: isAbsent ? null : atTime(8, 30 + (i % 20)),
      checkOut: null, method: i % 4 === 0 ? "QR" : "Manual",
      schoolId: SCHOOL_ID, centerId: CENTER_ID, createdAt: atTime(8, 45),
    });
  });
  await batch.commit();
  return { marked: 12, present, absent, unmarked: students.length - 12 };
}

/** Two pending pickup requests → pickup widget + task provider both populate. */
async function seedPickupRequests(students) {
  const batch = db.batch();
  const rows = [
    { id: "pr-001", student: students[1], by: "Mother",      mins: 25 },
    { id: "pr-002", student: students[5], by: "Grandfather", mins: 8  },
    { id: "pr-003", student: students[2], by: "Father",      mins: 90, status: "approved" },
  ];
  for (const r of rows) {
    batch.set(db.collection("pickupRequests").doc(r.id), {
      id: r.id, requestId: r.id,
      studentId: r.student.id, studentName: r.student.name,
      requestedBy: r.by, status: r.status || "pending",
      schoolEndTime: atTime(17, 0),
      schoolId: SCHOOL_ID, centerId: CENTER_ID,
      createdAt: new Date(Date.now() - r.mins * 60000).toISOString(),
    });
  }
  await batch.commit();
  return rows.filter(r => !r.status).length;
}

/** One open + one under review + one resolved → exercises all three statuses. */
async function seedIncidents(students) {
  const batch = db.batch();
  const rows = [
    { id: "inc-001", student: students[4],  type: "Minor Fall",       location: "Playground", severity: "low",  status: "open",         mins: 55 },
    { id: "inc-002", student: students[11], type: "Allergy Reaction", location: "Dining Area", severity: "high", status: "under_review", mins: 200 },
    { id: "inc-003", student: students[7],  type: "Bump",             location: "Classroom",  severity: "low",  status: "resolved",     mins: 1500 },
    // students[0] is parent@demo.local's child: gives the parent app a report
    // awaiting acknowledgement (Home card + Incidents screen) on every run.
    { id: "inc-004", student: students[0],  type: "Minor Fall",       location: "Classroom",  severity: "low",  status: "open",         mins: 40, ack: true },
  ];
  for (const r of rows) {
    // Same shape incidentService.createIncident writes — the page renders
    // incidentType/incidentDate/location, so the old `type`/`reportedAt`
    // fields showed as blank cards locally.
    const at = new Date(Date.now() - r.mins * 60000);
    const iso = at.toISOString();
    batch.set(db.collection("incidentReports").doc(r.id), {
      schoolId: SCHOOL_ID, centerId: CENTER_ID,
      studentId: r.student.id, studentName: r.student.name, classId: "",
      incidentType: r.type, severity: r.severity, status: r.status,
      incidentDate: iso.slice(0, 10),
      incidentTime: `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`,
      location: r.location, locationOther: "",
      description: `${r.type} reported by staff during the session.`,
      actionTaken: "Parent informed at pickup.",
      immediateResponse: "First aid given by the class teacher.",
      reportedBy: "", reportedByName: "Tara Teacher",
      witnessStaffIds: [], witnessStaffNames: [], photoUrls: [],
      notifyParent: true, acknowledgementRequired: r.severity === "high" || !!r.ack,
      createdBy: "", createdAt: iso, updatedAt: iso,
    });
  }
  await batch.commit();
  return rows.filter(r => r.status !== "resolved").length;
}

/**
 * Digital Forms & Consent: photo consent open to the whole school with most
 * parents answered, a trip form for Butterfly Room (parent@demo.local's child,
 * stu-001, has answered neither), and a draft.
 */
async function seedConsentForms(students) {
  const { TEMPLATES } = require("../services/consentFormService");
  const tpl = id => TEMPLATES.find(t => t.id === id);
  const qs = t => t.questions.map((q, i) => ({ id: `q${i + 1}`, options: [], ...q }));
  const inDays = n => { const d = new Date(TODAY); d.setDate(d.getDate() + n); return iso(d); };
  const by = { createdBy: "demo-principal", createdByName: "Priya Principal", updatedBy: "demo-principal" };
  const batch = db.batch();
  const photo = tpl("photo"), trip = tpl("trip"), medical = tpl("medical");
  const forms = [
    { id: "cf-photo", status: "published", templateId: "photo", category: "photo", title: photo.title,
      description: photo.description, questions: qs(photo), appliesTo: "all", classIds: [], classNames: [],
      dueDate: inDays(5), publishedAt: atTime(8, 30), publishedBy: "demo-principal", publishedByName: "Priya Principal" },
    { id: "cf-trip", status: "published", templateId: "trip", category: "trip", title: "Butterfly Room visit to the farm",
      description: trip.description.replace("Where: ", "Where: Green Acres Farm, Panvel").replace("Date: ", `Date: ${inDays(7)}`),
      questions: qs(trip), appliesTo: "selected", classIds: ["cls-butterfly"], classNames: ["Butterfly Room"],
      dueDate: inDays(3), publishedAt: atTime(9, 0), publishedBy: "demo-principal", publishedByName: "Priya Principal" },
    { id: "cf-medical", status: "draft", templateId: "medical", category: "medical", title: medical.title,
      description: medical.description, questions: qs(medical), appliesTo: "all", classIds: [], classNames: [], dueDate: "" },
  ];
  for (const { id, ...f } of forms) {
    batch.set(db.collection("consentForms").doc(id), {
      schoolId: SCHOOL_ID, centerId: CENTER_ID, allowDecline: true, requireSignature: true,
      ...by, ...f, createdAt: atTime(8, 0), updatedAt: f.publishedAt || atTime(8, 0),
    });
  }
  // Photo consent: every child but stu-001 and two others answered; one declined.
  let answered = 0;
  students.forEach((st, i) => {
    if (i === 0 || i === 7 || i === 13) return;
    const declined = i === 4;
    batch.set(db.collection("consentResponses").doc(`cf-photo__${st.studentId}`), {
      formId: "cf-photo", schoolId: SCHOOL_ID, studentId: st.studentId, studentName: st.studentName,
      classId: st.classId, className: st.class, decision: declined ? "declined" : "agreed",
      answers: declined ? {} : { q1: i % 3 ? "yes" : "no", q2: "yes", q3: "yes" },
      signedName: `Parent of ${st.studentName.split(" ")[0]}`, hasSignature: false,
      parentUserId: "", parentName: "", signedAt: atTime(9, 10 + i), signedVia: "parent_app", history: [],
    });
    answered++;
  });
  await batch.commit();
  return { forms: forms.length, answered };
}

/**
 * Lesson Plans & Curriculum: a year plan and this month's plan for the whole
 * school, this week's plan for Butterfly Room (shared with parents, so
 * parent@demo.local sees it, earlier days ticked) and a draft for Sunflower Room.
 */
async function seedLessonPlans() {
  const svc = require("../services/lessonPlanService");
  const { week, month, year } = svc.currentPeriods(TODAY_ISO);
  const lib = Object.fromEntries(svc.STARTER_ACTIVITIES.map(a => [a.id, a]));
  const by = { createdBy: "demo-teacher", createdByName: "Tara Teacher", updatedBy: "demo-teacher", updatedByName: "Tara Teacher" };
  const todayKey = svc.dayKeyOf(TODAY_ISO);
  const dayIdx = d => svc.DAYS.indexOf(d);
  let n = 0;
  const item = (day, id, note = "") => {
    const a = lib[id];
    const done = todayKey && dayIdx(day) < dayIdx(todayKey);
    return { id: `it-${++n}`, activityId: id, title: a.title, learningArea: a.learningArea, durationMins: a.durationMins,
      note, done, doneAt: done ? atTime(11, 0) : "", doneBy: done ? "demo-teacher" : "", doneByName: done ? "Tara Teacher" : "" };
  };
  const butterflyDays = {
    mon: [item("mon", "lib-rhyme-circle"), item("mon", "lib-fruit-veg-sort"), item("mon", "lib-freeze-dance")],
    tue: [item("tue", "lib-count-collect"), item("tue", "lib-finger-painting", "Red and yellow only")],
    wed: [item("wed", "lib-picture-talk", "Use the vegetable market picture"), item("wed", "lib-obstacle-course")],
    thu: [item("thu", "lib-feely-bag"), item("thu", "lib-action-songs")],
    fri: [item("fri", "lib-feelings-faces"), item("fri", "lib-sand-tray")],
    sat: [],
  };
  const batch = db.batch();
  const put = (level, classId, className, period, extra) => batch.set(
    db.collection("lessonPlans").doc(svc.planId(SCHOOL_ID, level, classId, period)),
    { schoolId: SCHOOL_ID, centerId: CENTER_ID, level, classId, className, period, goals: "", notes: "",
      ...by, createdAt: atTime(8, 0), updatedAt: atTime(8, 0), ...extra });
  const themes = ["Me and my family", "My body", "Colours around us", "Water and rain", "Animals", "Festivals of India",
                  "Community helpers", "Food we eat", "Plants and trees", "Transport", "Shapes everywhere", "Summer is here"];
  put("year", "", "", year, {
    theme: "Curious explorers", createdBy: "demo-principal", createdByName: "Priya Principal",
    // This month's row says the same as the month plan below.
    months: svc.monthsOfYear(year).map((m, i) => ({ month: m, theme: m === month ? "Food we eat" : themes[i], focus: "" })),
  });
  put("month", "", "", month, {
    theme: "Food we eat",
    goals: "Name and sort common foods; healthy and unhealthy choices; table manners at snack time.",
    areaGoals: { language: "New food words; rhymes about fruit", numeracy: "Count to 10 with fruits and vegetables",
      evs: "Where food comes from: farm, market, kitchen", physical: "", socio_emotional: "Sharing snacks; waiting for a turn",
      creative: "Vegetable printing", music: "", sensory: "Tasting: sweet, sour, salty" },
  });
  put("week", "cls-butterfly", "Butterfly Room", week, {
    theme: "Fruits and vegetables", days: butterflyDays,
    shared: true, sharedAt: atTime(8, 30), sharedBy: "demo-teacher", sharedByName: "Tara Teacher",
  });
  put("week", "cls-sunflower", "Sunflower Room", week, {
    theme: "Fruits and vegetables", shared: false, sharedAt: "", sharedBy: "", sharedByName: "",
    days: { mon: [item("mon", "lib-sound-basket")], tue: [item("tue", "lib-shape-hunt")], wed: [], thu: [], fri: [], sat: [] },
  });
  batch.set(db.collection("curriculumActivities").doc("act-veg-print"), {
    schoolId: SCHOOL_ID, title: "Vegetable printing", learningArea: "creative", ageGroups: ["playgroup", "nursery"],
    durationMins: 25, objective: "Make patterns by printing with cut vegetables.",
    materials: "Halved okra, potato and capsicum; poster paint; chart paper",
    steps: "Show the cut vegetables and the shapes inside them.\nDip in paint and press on paper.\nMake a row pattern with two vegetables.",
    ...by, createdAt: atTime(8, 0), updatedAt: atTime(8, 0),
  });
  await batch.commit();
  return { plans: 4, activities: 1 };
}

/** Visitor Management: one visitor on site, one expected later today, one gone, one gone with remarks owed. */
async function seedVisitors() {
  const batch = db.batch();
  const base = {
    schoolId: SCHOOL_ID, centerId: CENTER_ID, day: TODAY_ISO, partySize: 1, vehicleNumber: "", notes: "",
    createdBy: "demo-reception", createdByName: "Rhea Reception", updatedBy: "demo-reception",
  };
  const rows = [
    { id: "vis-001", status: "on_site", name: "Ravi Kumar", phone: "9876543210", company: "Sunrise Stationers",
      visitorType: "vendor", purpose: "Delivering the term's art supplies", hostUserId: "demo-principal", hostName: "Priya Principal",
      badgeNumber: "V1", expectedDate: "", expectedTime: "",
      signedInAt: atTime(9, 40), signedInBy: "demo-reception", signedInByName: "Rhea Reception" },
    { id: "vis-002", status: "expected", name: "Anita Desai", phone: "9123456780", company: "",
      visitorType: "prospective_parent", purpose: "School tour for Playgroup admission", hostUserId: "demo-principal", hostName: "Priya Principal",
      badgeNumber: "", expectedDate: TODAY_ISO, expectedTime: "15:30" },
    { id: "vis-003", status: "signed_out", name: "Suresh Patil", phone: "9988776655", company: "CoolAir Services",
      visitorType: "service", purpose: "AC servicing, Room 2", hostUserId: "", hostName: "",
      badgeNumber: "V2", expectedDate: "", expectedTime: "",
      signedInAt: atTime(8, 15), signedInBy: "demo-reception", signedInByName: "Rhea Reception",
      signedOutAt: atTime(9, 5), signedOutBy: "demo-reception", signedOutByName: "Rhea Reception" },
    { id: "vis-004", status: "signed_out", name: "Farhan Shaikh", phone: "9811122233", company: "",
      visitorType: "prospective_parent", purpose: "Nursery tour", hostUserId: "demo-teacher", hostName: "Tara Teacher",
      badgeNumber: "", expectedDate: "", expectedTime: "",
      signedInAt: atTime(8, 20), signedInBy: "demo-reception", signedInByName: "Rhea Reception",
      signedOutAt: atTime(8, 50), signedOutBy: "demo-reception", signedOutByName: "Rhea Reception", remarksState: "pending" },
  ];
  for (const r of rows) {
    const { id, ...rest } = r;
    batch.set(db.collection("visitorLog").doc(id), {
      ...base, ...rest, createdAt: r.signedInAt || atTime(8, 0), updatedAt: r.signedOutAt || r.signedInAt || atTime(8, 0),
    });
  }
  await batch.commit();
  return rows.length;
}


/** Daily Care: hygiene logs, meals and naps for today. */
async function seedDailyCare(students) {
  const batch = db.batch();
  const careTypes = ["Diaper Change", "Water Refilled", "Toilet Visit", "Urine"];
  students.slice(0, 10).forEach((s, i) => {
    batch.set(db.collection("careLogs").doc(`care-${s.id}-1`), {
      id: `care-${s.id}-1`, studentId: s.id, studentName: s.name,
      class: s.class || "", type: pick(careTypes), notes: "", date: TODAY_ISO, loggedAt: atTime(10, i),
      schoolId: SCHOOL_ID, centerId: CENTER_ID, createdAt: atTime(10, i),
    });
    batch.set(db.collection("foodConsumption").doc(`food-${s.id}-lunch`), {
      id: `food-${s.id}-lunch`, studentId: s.id, studentName: s.name,
      meal: "Lunch", amount: pick(["All", "Most", "Some"]), date: TODAY_ISO,
      schoolId: SCHOOL_ID, centerId: CENTER_ID, createdAt: atTime(12, 30),
    });
    if (i < 6) {
      batch.set(db.collection("napLogs").doc(`nap-${s.id}`), {
        id: `nap-${s.id}`, studentId: s.id, studentName: s.name, date: TODAY_ISO,
        startTime: atTime(13, 0), endTime: atTime(14, 15),
        schoolId: SCHOOL_ID, centerId: CENTER_ID,
      });
    }
  });
  await batch.commit();
  return 10;
}

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\n🌱 Seeding demo tenant into the EMULATOR`);
  console.log(`   project : ${guard.projectId}`);
  console.log(`   firestore: ${guard.firestoreHost}   auth: ${guard.authHost}`);
  console.log(`   schoolId: ${SCHOOL_ID}\n`);

  await wipe([
    "students", "attendance", "pickupRequests", "incidentReports", "careLogs", "foodConsumption", "napLogs", "enquiries", "enquiryActivity", "enquiryReminders", "roles", "users",
    "staff", "classes", "tenants", "consentForms", "consentResponses", "consentSignatures", "consentRemovals",
    "lessonPlans", "curriculumActivities", "homeActivities", "homeActivityResponses", "homeActivityPhotos", "homeActivityReminders", "timetables", "timetableChanges", "transportRoutes", "transportTrips", "transportSettings", "vaccineSchedules", "vaccineRecords", "vaccineCardPhotos", "growthMeasurements", "vaccineReminderClaims",
    "assessmentSettings", "assessmentSkills", "progressReports", "journeyEntries",
    "staffChecklists", "staffChecklistRuns", "staffChecklistReminders",
    "franchiseOrgs", "franchises", "royaltyStatements", "franchiseCounters", "franchiseAuditLog",
    "franchiseAuditTemplates", "franchiseAudits", "franchiseFixes", "franchiseCurriculum",
    "jobOpenings", "jobApplicants", "jobApplicantActivity", "trainings", "trainingRecords", "trainingSessions", "staffDevelopmentReminders",
    "extraHoursCharges", "daycareHours",
  ]);

  const students = buildStudents();

  const counts = {
    authUsers: await seedAuthUsers(),
    profiles:  await seedUsersAndStaff(),
    roles:     await seedRoles(),
    tenant:    await seedTenant(),
    classes:   await seedClasses(),
    students:  await seedStudents(students),
    attendance: await seedAttendance(students),
    pickups:   await seedPickupRequests(students),
    incidents: await seedIncidents(students),
    visitors:  await seedVisitors(),
    consent:   await seedConsentForms(students),
    lessons:   await seedLessonPlans(),
    assess:    await require("./seedAssessmentsDemo").seedAssessments({ db, SCHOOL_ID, CENTER_ID, TODAY_ISO, students }),
    dailyCare: await seedDailyCare(students),
    enquiries: await require("./seedAdmissionsDemo").seedAdmissions({ db, SCHOOL_ID, CENTER_ID, TODAY_ISO, students }),
    expenses:  await require("./seedExpenseDemo").seedExpenses({ db, SCHOOL_ID, CENTER_ID, TODAY_ISO }),
    franchise: await require("./seedFranchiseDemo").seedFranchise({ db, auth, SCHOOL_ID, TODAY_ISO, password: DEMO_PASSWORD }),
    timetable: await require("./seedTimetableDemo").seedTimetables({ db, SCHOOL_ID, TODAY_ISO }),
    checklists: await require("./seedStaffChecklistsDemo").seedStaffChecklists({ db, SCHOOL_ID, TODAY_ISO }),
    development: await require("./seedStaffDevelopmentDemo").seedStaffDevelopment({ db, SCHOOL_ID, TODAY_ISO }),
    transport: await require("./seedTransportDemo").seedTransport({ db, SCHOOL_ID, TODAY_ISO, students }),
    homeActivities: await require("./seedHomeActivitiesDemo").seedHomeActivities({ db, SCHOOL_ID, TODAY_ISO, students }),
    vaccination: await require("./seedVaccinationDemo").seedVaccination({ db, SCHOOL_ID, TODAY_ISO, students }),
  };

  console.log("✅ Seed complete\n");
  console.log(`   students        ${counts.students}`);
  console.log(`   attendance      ${counts.attendance.marked} marked ` +
              `(${counts.attendance.present} present, ${counts.attendance.absent} absent), ` +
              `${counts.attendance.unmarked} UNMARKED → attendance task fires`);
  console.log(`   pickups         ${counts.pickups} pending → pickup widget + task fire`);
  console.log(`   incidents       ${counts.incidents} unresolved → incident widget + task fire`);
  console.log(`   daily care      ${counts.dailyCare} children logged`);
  console.log(`   visitors        ${counts.visitors} (one on site, one expected, one signed out)`);
  console.log(`   consent forms   ${counts.consent.forms} (two open, one draft), ${counts.consent.answered} answers`);
  console.log(`   lesson plans    ${counts.lessons.plans} (year, month, two weeks; Butterfly Room shared)`);
  console.log(`   assessments     ${counts.assess.reports} progress reports (published, draft, submitted, returned), ${counts.assess.observations} observations`);
  console.log(`   enquiries       ${counts.enquiries.enquiries} across every stage, ${counts.enquiries.activities} activity entries; follow-ups due today and overdue`);
  console.log(`   expenses        ${counts.expenses.expenses} over three months, ${counts.expenses.pending} waiting for approval`);
  console.log(`   timetables      ${counts.timetable.templates} class weeks, ${counts.timetable.changes} day changes (sports day, school holiday)`);
  console.log(`   checklists      ${counts.checklists.checklists} (one of each kind), ${counts.checklists.runs} runs, ${counts.checklists.finished} finished; one onboarding under way`);
  console.log(`   hiring          ${counts.development.openings} openings, ${counts.development.applicants} applicants; ${counts.development.trainings} trainings, ${counts.development.records} records, ${counts.development.sessions} sessions`);
  console.log(`   transport       ${counts.transport.routes} routes, ${counts.transport.riders} riders, this morning's trip done (afternoon free to start)`);
  console.log(`   home activities ${counts.homeActivities.activities} in the parent demo class, ${counts.homeActivities.responses} answers`);
  console.log(`   vaccination     ${counts.vaccination.records} dose records (${counts.vaccination.toVerify} to verify), ${counts.vaccination.measurements} height/weight entries (${counts.vaccination.flagged} flagged)`);
  console.log(`   roles           ${counts.roles} (includes center_owner — absent in production, see D1)`);

  console.log(`\n👥 Demo logins — password for ALL: ${DEMO_PASSWORD}`);
  for (const u of DEMO_USERS) console.log(`   ${u.role.padEnd(13)} ${u.email}`);
  console.log("\n   These exist only inside the local Auth emulator.\n");
}

main()
  .then(() => process.exit(0))
  .catch(err => { console.error("\n❌ Seed failed:\n", err); process.exit(1); });
