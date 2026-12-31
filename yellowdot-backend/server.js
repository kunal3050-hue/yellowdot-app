require("dotenv").config();

// ── Firebase Admin — must be initialized before any service imports ──
require("./firebaseAdmin");

const PORT = process.env.PORT || 5000;

const express = require("express");
const cors    = require("cors");
const helmet  = require("helmet");
const { apiLimiter, streamAuthLimiter, credentialGuard } = require("./middleware/rateLimits");
const errorMonitor    = require("./services/errorMonitor");
const downtimeMonitor = require("./services/downtimeMonitor");
const app     = express();

// ── Trust proxy — what req.ip is allowed to believe ─────────────────
//
// req.ip is recorded in the CCTV audit log (who viewed which child's camera,
// and from where) and on the auth route. Express only reads X-Forwarded-For
// when the immediate peer is a trusted proxy; otherwise req.ip is the socket
// address. With this unset, every one of those audit entries recorded the
// proxy rather than the viewer — a safeguarding trail that identified nobody.
//
// In production the chain is:
//   client → yd-caddy (host network, so it sees the real IP and sets
//   X-Forwarded-For) → 127.0.0.1:4000 on the host → docker-proxy →
//   yd-backend at 172.17.0.2:8080
//
// Because docker-proxy re-originates the connection, the peer this process
// sees is the bridge GATEWAY (172.17.0.1), not loopback. So "loopback" alone
// would silently keep the old behaviour — the setting would look applied and
// change nothing.
//
// Default is "loopback": correct for local dev, and inert in the container,
// so deploying this cannot change behaviour until the value is set
// deliberately. Production sets TRUST_PROXY to the bridge gateway — see
// deploy/backend.env.template.
//
// Deliberately NOT defaulting to true. `trust proxy: true` trusts the
// left-most X-Forwarded-For entry from anyone, which hands every caller the
// ability to write their own audit-log IP — the same spoofing class as
// GHSA-jqcg-44mw-7w3h, reintroduced by configuration. A single gateway
// address is also preferred over the "uniquelocal" preset: this host runs
// other containers on the same bridge, which can reach the backend's port
// directly, and a preset covering 172.16/12 would trust those too. Trust
// exactly the one hop that exists.
const { resolveTrustProxy } = require("./utils/trustProxy");

const TRUST_PROXY = resolveTrustProxy(process.env.TRUST_PROXY);

app.set("trust proxy", TRUST_PROXY);
console.log(`[trust-proxy] req.ip trusts: ${JSON.stringify(TRUST_PROXY)}`);

// ── Security headers ────────────────────────────────────────────────
//
// Helmet's defaults, unmodified. On a JSON API most of them are cheap
// insurance rather than load bearing, and two are worth naming:
//
//   Strict-Transport-Security  the one that does real work here. Caddy
//                             terminates TLS in front of this process, so the
//                             header is what stops a client ever trying port
//                             80 again.
//   X-Content-Type-Options    nosniff, so a JSON error body carrying
//                             attacker-supplied text can never be rendered as
//                             HTML by a browser that guessed.
//
// Cross-Origin-Resource-Policy: same-origin is left on deliberately. Nothing
// loads a response from this API as a subresource — the frontend speaks to it
// only over fetch/XHR with CORS, and the one direct URL it builds
// (/api/payslips/:id/pdf) is opened as a top-level navigation, which CORP does
// not govern. Checked before enabling rather than assumed.
//
// The default CSP is kept as-is instead of being tightened to
// `default-src 'none'`, which is the usual advice for an API. The difference is
// unobservable for JSON, and this process also streams a PDF; a CSP whose
// effect on a browser's built-in PDF viewer has not been tested in a browser
// is not an improvement worth shipping blind.
app.use(helmet());

// CORS — restrict to known frontend origins in production
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || "http://localhost:5173,http://localhost:3000")
  .split(",").map(o => o.trim());
app.use(cors({
  origin: (origin, callback) => {
    // Allow server-to-server / Postman (no Origin header)
    if (!origin) return callback(null, true);
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: origin '${origin}' not allowed`));
  },
  credentials: true,
}));

// ── Rate limits ─────────────────────────────────────────────────────
//
// Before express.json(), so a flood is refused without first buying 5 MB of
// body parsing per request, and after cors(), so the 429 carries the CORS
// headers a browser needs to read it. See middleware/rateLimits.js for why the
// ceilings are sized for a building rather than a browser.
app.use(errorMonitor.watchResponses);   // first, so it sees every 500 answered below
app.use(apiLimiter);
app.use(streamAuthLimiter);
app.use(credentialGuard);
app.use(express.json({ limit: "5mb" })); // Allow photo base64 uploads

// ── Version probe (PUBLIC) ──────────────────────────────────────────
// A quick way to verify exactly what code is live. Resolution order for the
// commit/branch/buildTimestamp:
//   1. Env vars (Railway injects RAILWAY_GIT_* on GitHub-triggered deploys;
//      APP_COMMIT / APP_BUILD_TIME can be set manually).
//   2. build-info.json (generated at deploy time by `npm run build:info`,
//      uploaded with the code — covers `railway up` deploys where git env
//      vars are absent).
//   3. "unknown".
// Registered BEFORE all route modules so it is always public.
const _APP_STARTED_AT = new Date().toISOString();
const _PKG_VERSION = (() => { try { return require("./package.json").version; } catch { return "unknown"; } })();
const _BUILD_INFO = (() => {
  try { return require("./build-info.json"); } catch { return {}; }
})();
app.get("/api/version", (req, res) => {
  const commit =
    process.env.RAILWAY_GIT_COMMIT_SHA || process.env.APP_COMMIT || _BUILD_INFO.commit || "unknown";
  const branch =
    process.env.RAILWAY_GIT_BRANCH || process.env.APP_BRANCH || _BUILD_INFO.branch || "unknown";
  const buildTimestamp =
    process.env.APP_BUILD_TIME || _BUILD_INFO.builtAt || "unknown";
  res.json({
    service:        "kueboxs-care-backend",
    version:        _PKG_VERSION,
    environment:    process.env.APP_ENV || process.env.RAILWAY_ENVIRONMENT || process.env.NODE_ENV || "unknown",
    commit,
    commitShort:    commit === "unknown" ? "unknown" : commit.slice(0, 7),
    branch,
    buildTimestamp,
    startedAt:      _APP_STARTED_AT,
    uptime:         Math.floor(process.uptime()) + "s",
    node:           process.version,
  });
});

// ── Route modules ──────────────────────────────────────────────────
const authRoutes             = require("./routes/authRoutes");
const userRoutes             = require("./routes/userRoutes");
const napRoutes              = require("./routes/napRoutes");
const foodMenuRoutes         = require("./routes/foodMenuRoutes");
const foodConsumptionRoutes  = require("./routes/foodConsumptionRoutes");
const attendanceRoutes       = require("./routes/attendanceRoutes");
const parentAttendanceRoutes = require("./routes/parentAttendanceRoutes");
const pickupRoutes           = require("./routes/pickupRoutes");
const roleRoutes             = require("./routes/roleRoutes");
const communicationRoutes    = require("./routes/communicationRoutes");
const securityRoutes         = require("./routes/securityRoutes");
const qrRoutes               = require("./routes/qrRoutes");
const cctvRoutes             = require("./routes/cctvRoutes");
const parentRoutes           = require("./routes/parentRoutes");
const eventRoutes            = require("./routes/eventRoutes");
const ptmRoutes              = require("./routes/ptmRoutes");
const incidentRoutes         = require("./routes/incidentRoutes");
const visitorRoutes          = require("./routes/visitorRoutes");
const consentFormRoutes      = require("./routes/consentFormRoutes");
const languageRoutes         = require("./routes/languageRoutes");
const lessonPlanRoutes       = require("./routes/lessonPlanRoutes");
const assessmentRoutes       = require("./routes/assessmentRoutes");
const enquiryRoutes          = require("./routes/enquiryRoutes");
const reportCenterRoutes     = require("./routes/reportCenterRoutes");
const expenseRoutes          = require("./routes/expenseRoutes");
const multiBranchRoutes      = require("./routes/multiBranchRoutes");
const franchiseRoutes        = require("./routes/franchiseRoutes");
const reelRoutes             = require("./routes/reelRoutes");
const inventoryRoutes        = require("./routes/inventoryRoutes");
const feeAdjustmentRoutes    = require("./routes/feeAdjustmentRoutes");
const timetableRoutes        = require("./routes/timetableRoutes");
const staffChecklistRoutes   = require("./routes/staffChecklistRoutes");
const transportRoutes        = require("./routes/transportRoutes");
const hiringRoutes           = require("./routes/hiringRoutes");
const trainingRoutes         = require("./routes/trainingRoutes");
const vaccinationRoutes      = require("./routes/vaccinationRoutes");
const homeActivityRoutes     = require("./routes/homeActivityRoutes");
const extraHoursRoutes       = require("./routes/extraHoursRoutes");
const notificationRoutes     = require("./routes/notificationRoutes");
const staffNotificationRoutes = require("./routes/staffNotificationRoutes");
const pushReceiptRoutes      = require("./routes/pushReceiptRoutes");
const parentMessageRoutes    = require("./routes/parentMessageRoutes");
const studentDocumentRoutes  = require("./routes/studentDocumentRoutes");
const careRoutes             = require("./routes/careRoutes");
const medicationRoutes       = require("./routes/medicationRoutes");
const chatRoutes             = require("./routes/chatRoutes");
const academicsRoutes        = require("./routes/academicsRoutes");
const familyRoutes           = require("./routes/familyRoutes");
const journeyRoutes          = require("./routes/journeyRoutes");
const releaseRoutes          = require("./routes/releaseRoutes");
const platformHealthRoutes   = require("./routes/platformHealthRoutes");
const tenantRoutes           = require("./routes/tenantRoutes");
const schoolSignupRoutes     = require("./routes/schoolSignupRoutes");
const staffRoutes            = require("./routes/staffRoutes");
const departmentRoutes       = require("./routes/departmentRoutes");
const designationRoutes      = require("./routes/designationRoutes");
const staffAttendanceRoutes  = require("./routes/staffAttendanceRoutes");
const leaveRoutes            = require("./routes/leaveRoutes");
const payrollRoutes          = require("./routes/payrollRoutes");
const performanceRoutes      = require("./routes/performanceRoutes");
const certificateRoutes      = require("./routes/certificateRoutes");
const billingRoutes          = require("./routes/billingRoutes");
const billingScheduler       = require("./services/billingScheduler");
const medicationReminders    = require("./services/medicationReminders");
const enquiryFollowUps       = require("./services/enquiryFollowUps");
const visitorRemarksReminders = require("./services/visitorRemarksReminders");
const milestoneScheduler     = require("./services/milestoneScheduler");
const staffChecklistScheduler = require("./services/staffChecklistScheduler");
const reelIdeaReminders       = require("./services/reelIdeaReminders");
const staffDevelopmentReminders = require("./services/staffDevelopmentReminders");
const extraHoursScheduler    = require("./services/extraHoursScheduler");
const billingNotifications   = require("./services/billingNotifications");
const vaccineReminders       = require("./services/vaccineReminders");
const homeActivityReminders  = require("./services/homeActivityReminders");
const dayBeforeReminders = require("./services/dayBeforeReminders");
const parentMessages = require("./services/parentMessageService");
const homeActivitySvc        = require("./services/homeActivityService");

// ── Services (for inline routes below) ────────────────────────────
const studentSvc        = require("./services/studentService");
const studentMedicalSvc = require("./services/studentMedicalService");
const studentNotesSvc   = require("./services/studentNotesService");
const studentDocSvc     = require("./services/studentDocumentService");
const settingsSvc       = require("./services/settingsService");
const { studentLimitFor } = require("./services/planLimits");
const pickupAuthSvc     = require("./services/pickupAuthorizationService");
const memoriesSvc       = require("./services/memoriesService");
const notif             = require("./services/notificationService");

// ── Auth middleware ────────────────────────────────────────────────
const { authenticate, authorize, blockUnknown, staffOnly } = require("./middleware/authMiddleware");
const { isBypassRole } = require("./config/permissionsBackend");

// ── Mount route modules ────────────────────────────────────────────
// Tenant management (super_admin only — no tenant enforcement needed here)
app.use(platformHealthRoutes); // /api/health, /api/client-errors (public), /api/platform/health/* (operators)
app.use(tenantRoutes);
app.use(schoolSignupRoutes);   // /api/school-signups (operators), /api/public/school-signup/:token (the link a new school fills in)

// The tenant status gate now runs inside authenticate() (authMiddleware.js),
// because authenticate is per-route: an app-level gate here could only ever
// see req.user === undefined and so never fired. See the note on authenticate.

app.use(authRoutes);           // /api/auth/me, /api/auth/logout, etc.  (has own auth)
app.use(userRoutes);           // /api/users  (full auth + RBAC inside)
app.use(napRoutes);
app.use(foodMenuRoutes);
app.use(foodConsumptionRoutes);
app.use(attendanceRoutes);
app.use(parentAttendanceRoutes);
app.use(pickupRoutes);
app.use(roleRoutes);
app.use(communicationRoutes);
app.use(securityRoutes);
app.use(qrRoutes);             // /api/qr/center/:centerId, /api/qr/validate
app.use(cctvRoutes);           // /api/cctv/cameras  (CCTV V2 — metadata CRUD, no streaming)
app.use(notificationRoutes);   // /api/parent/notifications/*  (must be before parentRoutes)
app.use(staffNotificationRoutes); // /api/staff-notifications/*  (the staff bell)
app.use(pushReceiptRoutes);    // /api/push-receipt  (devices report pushes; no auth, logs only)
app.use(parentMessageRoutes);  // /api/parent-messages/* (WhatsApp & SMS), /api/msg91/* (delivery reports; shared secret)
app.use(studentDocumentRoutes); // /api/students/:id/documents + /api/parent/child/:id/documents  (must be before parentRoutes)
app.use(careRoutes);           // /api/care/*  (Care & Hygiene — staff only)
app.use(medicationRoutes);     // /api/medication/*  (Medication Log — staff only)
app.use(chatRoutes);           // /api/chat/*  (Parent Chat — staff side)
app.use(academicsRoutes);      // /api/academics/*  (Class Management)
app.use(eventRoutes);          // /api/events/*  (Events — staff CRUD)
app.use(ptmRoutes);            // /api/ptm/*       (PTM — staff CRUD + slot management)
app.use(incidentRoutes);       // /api/incidents/* (Incident Reports — staff CRUD)
app.use(visitorRoutes);        // /api/visitors/*, /api/my-visitors/* (Visitor Management — front desk gate log)
app.use(consentFormRoutes);    // /api/consent-forms/* (Digital Forms & Consent — staff side)
app.use(languageRoutes);       // /api/languages/*     (app language — own choice + school's offered languages)
app.use(homeActivityRoutes);   // /api/home-activities/* (Home activities — weekly ideas for families)
app.use(lessonPlanRoutes);     // /api/lesson-plans/*  (Lesson Plans & Curriculum — staff side)
app.use(assessmentRoutes);     // /api/assessments/*   (Assessments & Progress Reports — staff side)
app.use(enquiryRoutes);        // /api/enquiries/*     (Admissions & Enquiries — staff only)
app.use(reportCenterRoutes);   // /api/report-center/* (Report Center — read-only reports, desktop only)
app.use(inventoryRoutes);      // /api/inventory/* (Inventory & School Store — owners/admins, desktop only)
app.use(expenseRoutes);        // /api/expenses/*, /api/profit/* (Expense & Profit — owners/admins, desktop only)
app.use(reelRoutes);           // /api/reels/* (Reel Maker — owners/admins; rendered in the browser)
app.use(multiBranchRoutes);    // /api/multi-branch/*, /api/centre-groups/* (Multi-branch dashboard — owners, desktop only)
app.use(franchiseRoutes);      // /api/franchise-hq/* (head office), /api/my-franchise/* (owners), /api/franchise-orgs (platform)
app.use(feeAdjustmentRoutes);  // /api/fee-adjustments/* (Discounts, Late Fees, Refunds & GST — owners/admins, desktop only)
app.use(timetableRoutes);      // /api/timetable/*     (Timetable — admins edit, teachers view)
app.use(staffChecklistRoutes); // /api/staff-checklists/* (Staff Checklists — staff tick, managers build)
app.use(hiringRoutes);         // /api/hiring/*, /api/public/jobs/* (Staff Hiring — owners/admins; public apply page)
app.use(trainingRoutes);       // /api/training/*      (Staff Training — my training, managers run it)
app.use(transportRoutes);      // /api/transport/*     (Transport — routes, trips, live van location)
app.use(vaccinationRoutes);    // /api/vaccination/*   (Vaccination & growth — schedule, doses, height/weight)
app.use(extraHoursRoutes);     // /api/extra-hours/*   (Daycare extra hours — rule, review, billing)
app.use(familyRoutes);         // /api/families/*  (Family & Sibling Management)
app.use(staffRoutes);          // /api/staff/*       (Staff Management — Phase 1)
app.use(departmentRoutes);     // /api/departments/* (Staff Management — Departments)
app.use(designationRoutes);    // /api/designations/*(Staff Management — Designations)
app.use(staffAttendanceRoutes);// /api/staff-attendance/* + /api/staff-shifts/* (Phase 2)
app.use(leaveRoutes);          // /api/leave-* (Phase 3 — Leave Management)
app.use(payrollRoutes);        // /api/salary-* + /api/payroll-runs/* + /api/payslips/* (Phase 4)
app.use(performanceRoutes);
app.use(certificateRoutes);    // /api/certificates/*  (Certificates — staff only)
app.use(billingRoutes);        // /api/billing/* + /api/parent/billing  (must be before parentRoutes)

// Restored 2026-11-20. 29d19f9 ("refactor(finance): delete both finance
// modules ahead of rebuild") removed a contiguous block of app.use() calls
// and took these three non-finance mounts with it, so every path below has
// returned 404 in production since 2026-08-21. The route files, their guards
// and their tests were untouched -- only the mounts went missing, and the
// tests exercise the routers directly rather than through the app, which is
// why the suite stayed green.
app.use(journeyRoutes);        // /api/journey/*   (Child Journey — staff CRUD + parent read)
app.use(releaseRoutes);        // /api/releases/*  (Staged Release Dashboard — developer only)
app.use(parentRoutes);         // /api/parent/*    (Parent Module V1 — parent-scoped)
const { resolveContext } = require("./middleware/requestScope");
const { isStaffRole, checkMedicalAccess, checkNotesAccess } = require("./middleware/studentRecordAccess");
const { checkStudentAccess } = require("./middleware/studentAccess");
const { text } = require("./services/notificationText");

function logRouteError(route, err) {
  const code = err.code || err.status || "?";
  console.error(`[${route}] Error (code ${code}): ${err.message}`);
}

// ============================================================
// HEALTH CHECK  (public)
// ============================================================

app.get("/", (req, res) => {
  res.json({
    status:  "ok",
    service: "KUE BOXS Care",
    backend: "Firestore",
    uptime:  Math.floor(process.uptime()) + "s",
  });
});

// ============================================================
// STUDENTS — CRUD
// ============================================================

app.get("/students", authenticate, blockUnknown, async (req, res) => {
  try {
    const { schoolId, centerId } = resolveContext(req);

    // Parents may only retrieve their own linked child
    if (req.user.role === "parent") {
      const linkedId = req.user.student?.studentId;
      if (!linkedId) {
        return res.status(403).json({ error: "No student linked to this parent account." });
      }
      const student = await studentSvc.getOne(linkedId);
      return res.json(student ? [student] : []);
    }

    // Staff: admins/developers see all centers; teachers/others see own center only
    const bypassAll = ["developer", "super_admin", "admin"].includes(req.user.role);
    const filter    = bypassAll ? { schoolId } : { schoolId, centerId: centerId || req.user.centerId };
    const students  = await studentSvc.getAll(filter);
    res.json(students);
  } catch (err) {
    logRouteError("GET /students", err);
    res.status(500).json({ error: "Failed to fetch students", details: err.message });
  }
});

app.get("/students/:id", authenticate, blockUnknown, async (req, res) => {
  try {
    const student = await studentSvc.getOne(req.params.id);
    if (!student) return res.status(404).json({ message: "Student not found" });

    const verdict = checkStudentAccess(req, student);
    if (!verdict.allowed) {
      if (verdict.reason === "wrong_child") {
        return res.status(403).json({ error: "You can only access your own child's records." });
      }
      if (verdict.reason === "forbidden") {
        return res.status(403).json({ error: "You do not have access to this resource." });
      }
      // "not_found" -- covers cross-tenant staff/parent access, hidden as 404
      return res.status(404).json({ message: "Student not found" });
    }

    res.json(student);
  } catch (err) {
    logRouteError("GET /students/:id", err);
    res.status(500).json({ message: "Error fetching student", details: err.message });
  }
});

app.post("/add-student", authenticate, authorize("admin","center_admin","reception","super_admin","developer"), async (req, res) => {
  try {
    const { schoolId, centerId, actorUserId } = resolveContext(req);
    const body = req.body || {};

    const limit = await studentLimitFor(req.tenant);
    if (limit) return res.status(409).json({ success: false, ...limit });

    const result = await studentSvc.create(body, { schoolId, centerId, actorUserId });

    // ── Mother and father may collect the child by default ─────────
    // Names come from the saved record; photos exist only on this form. Waited
    // for, so no screen can add them first without the photos.
    if (result?.studentId) {
      await pickupAuthSvc.ensureParents(result.studentId, {
        schoolId, actorUserId,
        extras: {
          Father: {
            photoUrl: body.father_photo || body.fatherPhoto || "",
            mobile:   body.father_whatsapp || body.fatherWhatsapp || body.fatherWhatsApp || body.father_phone || "",
          },
          Mother: {
            photoUrl: body.mother_photo || body.motherPhoto || "",
            mobile:   body.mother_whatsapp || body.motherWhatsapp || body.motherWhatsApp || body.mother_phone || "",
          },
        },
      }).catch(e => console.warn("[add-student] adding parents to pickup failed:", e.message));
    }

    res.json(result);
  } catch (err) {
    logRouteError("POST /add-student", err);
    res.status(500).json({ success: false, message: "Error adding student", details: err.message });
  }
});

app.put("/update-student/:id", authenticate, authorize("admin","center_admin","teacher","reception","super_admin","developer"), async (req, res) => {
  try {
    const student = await studentSvc.getOne(req.params.id);
    if (!student) return res.status(404).json({ success: false, message: "Student not found" });
    // Role is already staff-gated by authorize() above, so the only
    // possible denial here is a cross-tenant mismatch -- report "not found"
    // rather than confirming another school's student exists.
    if (!checkStudentAccess(req, student).allowed) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    const { actorUserId } = resolveContext(req);
    const result = await studentSvc.update(req.params.id, req.body || {}, { actorUserId });
    if (!result) return res.status(404).json({ success: false, message: "Student not found" });
    res.json(result);
  } catch (err) {
    logRouteError("PUT /update-student/:id", err);
    res.status(500).json({ success: false, message: "Update failed", details: err.message });
  }
});

app.delete("/delete-student/:id", authenticate, authorize("admin","super_admin","developer"), async (req, res) => {
  try {
    const student = await studentSvc.getOne(req.params.id);
    if (!student) return res.status(404).json({ success: false, message: "Student not found" });
    if (!checkStudentAccess(req, student).allowed) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    const { actorUserId } = resolveContext(req);
    // First, so a failure leaves the child in place and the delete can be retried.
    await studentDocSvc.removeAllFor({ schoolId: student.schoolId, studentId: student.studentId });
    await homeActivitySvc.removeAllFor({ schoolId: student.schoolId, studentId: student.studentId });
    const deleted = await studentSvc.remove(req.params.id, { actorUserId });
    if (!deleted) return res.status(404).json({ success: false, message: "Student not found" });
    res.json({ success: true, message: "Student deleted successfully" });
  } catch (err) {
    logRouteError("DELETE /delete-student/:id", err);
    res.status(500).json({ success: false, message: "Delete failed", details: err.message });
  }
});

// ============================================================
// STUDENT MEDICAL
// ============================================================

// Every child's allergy answer at once, for the Students list. The same children
// GET /students returns, to the same staff who may open each medical record.
app.get("/api/student-allergies", authenticate, async (req, res) => {
  try {
    if (!isStaffRole(req.user?.role)) return res.status(403).json({ success: false, error: "You do not have access to this resource." });
    const { schoolId, centerId } = resolveContext(req);
    const bypassAll = ["developer", "super_admin", "admin"].includes(req.user.role);
    const students  = await studentSvc.getAll(bypassAll ? { schoolId } : { schoolId, centerId: centerId || req.user.centerId });
    res.json({ success: true, allergies: await studentMedicalSvc.allergyAnswers(students.map(s => s.studentId)) });
  } catch (e) {
    console.error("[GET /api/student-allergies]", e.message);
    res.status(500).json({ success: false, error: "Could not load allergies." });
  }
});

app.get("/api/student-medical/:studentId", authenticate, async (req, res) => {
  try {
    const { studentId } = req.params;
    const student = await studentSvc.getOne(studentId);
    const denied = checkMedicalAccess(req, student);
    if (denied) return res.status(denied.status).json(denied.body);

    const entry = await studentMedicalSvc.get(studentId);
    res.json({ success: true, entry: entry || null });
  } catch (e) {
    console.error("[GET /api/student-medical]", e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.put("/api/student-medical/:studentId", authenticate, authorize("admin","center_admin","teacher","super_admin","developer"), async (req, res) => {
  try {
    const { studentId } = req.params;
    const student = await studentSvc.getOne(studentId);
    const denied = checkMedicalAccess(req, student);
    if (denied) return res.status(denied.status).json(denied.body);

    const {
      bloodGroup, allergies, medications,
      doctorName, doctorPhone, emergencyNotes, notes,
    } = req.body || {};

    const { actorUserId } = resolveContext(req);
    await studentMedicalSvc.upsert(
      { studentId, bloodGroup, allergies, medications, doctorName, doctorPhone, emergencyNotes, notes },
      { actorUserId }
    );
    res.json({ success: true, message: "Medical info saved." });
  } catch (e) {
    console.error("[PUT /api/student-medical]", e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ============================================================
// STUDENT NOTES
// ============================================================

app.get("/api/student-notes/:studentId", authenticate, async (req, res) => {
  try {
    const { studentId } = req.params;
    const student = await studentSvc.getOne(studentId);
    const denied = checkNotesAccess(req, student);
    if (denied) return res.status(denied.status).json(denied.body);

    const notes = await studentNotesSvc.getNotes(studentId);
    res.json({ success: true, notes });
  } catch (e) {
    console.error("[GET /api/student-notes]", e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post("/api/student-notes/:studentId", authenticate, authorize("admin","center_admin","teacher","super_admin","developer"), async (req, res) => {
  try {
    const { studentId } = req.params;
    const student = await studentSvc.getOne(studentId);
    const denied = checkNotesAccess(req, student);
    if (denied) return res.status(denied.status).json(denied.body);

    const { note } = req.body || {};
    if (!note?.trim()) return res.status(400).json({ success: false, error: "Note text required." });
    const createdBy = req.user?.name || req.user?.email || "Staff";
    const { actorUserId } = resolveContext(req);
    const entry = await studentNotesSvc.addNote(studentId, note, actorUserId || createdBy);
    res.json({ success: true, note: entry });
  } catch (e) {
    console.error("[POST /api/student-notes]", e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.delete("/api/student-notes/:studentId/:noteId", authenticate, authorize("admin","center_admin","teacher","super_admin","developer"), async (req, res) => {
  try {
    const { studentId, noteId } = req.params;
    const student = await studentSvc.getOne(studentId);
    const denied = checkNotesAccess(req, student);
    if (denied) return res.status(denied.status).json(denied.body);

    const deleted = await studentNotesSvc.deleteNote(studentId, noteId);
    if (!deleted) return res.status(404).json({ success: false, error: "Note not found." });
    res.json({ success: true });
  } catch (e) {
    console.error("[DELETE /api/student-notes]", e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ============================================================
// SETTINGS
// ============================================================

// NOTE: /api/settings/users must come BEFORE /api/settings/:section
// so the literal "users" path isn't treated as a section param.

app.get("/api/settings/users", authenticate, authorize("admin","center_admin","super_admin","developer"), async (req, res) => {
  try {
    const { schoolId } = resolveContext(req);
    const users = await settingsSvc.getUsers({ schoolId });
    res.json({ success: true, users });
  } catch (e) {
    logRouteError("GET /api/settings/users", e);
    res.status(500).json({ error: "Failed to load users", details: e.message });
  }
});

// Creating logins and changing their roles here is retired. These wrote only
// to users/*: a person "invited" here had no employee record and no sign-in
// account, and a role changed here never reached their employee record. The
// Employees page (/api/staff/:id/invite, link-user, and PUT /api/staff/:id
// for the role) is the one place for both. Answering 410 rather than removing
// the routes keeps an old cached frontend from falling through to
// /api/settings/:section below and writing a "users" settings section.
const RETIRED_USERS_WRITE = {
  error: "Logins and roles are managed on Employees now.",
  code:  "MOVED_TO_EMPLOYEES",
};
app.post("/api/settings/users", authenticate, authorize("admin","super_admin","developer"), (req, res) => {
  res.status(410).json(RETIRED_USERS_WRITE);
});
app.put("/api/settings/users/:id", authenticate, authorize("admin","super_admin","developer"), (req, res) => {
  res.status(410).json(RETIRED_USERS_WRITE);
});

// Every section goes only to people who can open the Settings page. Everyone
// else signed in (teachers, parents) gets the school's name and logo, which is
// all the topbar shows.
app.get("/api/settings", authenticate, blockUnknown, async (req, res) => {
  try {
    const { schoolId } = resolveContext(req);
    const { role, permissions = [] } = req.user;
    const canOpenSettings = isBypassRole(role) ||
      (role !== "parent" && (permissions.includes("*") || permissions.includes("settings")));
    res.json(canOpenSettings
      ? await settingsSvc.getAllSettings(schoolId)
      : await settingsSvc.getIdentitySettings(schoolId));
  } catch (e) {
    logRouteError("GET /api/settings", e);
    res.status(500).json({ error: "Failed to load settings", details: e.message });
  }
});

app.put("/api/settings/:section", authenticate, authorize("admin","super_admin","developer"), async (req, res) => {
  try {
    const { schoolId } = resolveContext(req);
    const { section } = req.params;
    const data = req.body?.data || req.body || {};
    if (!settingsSvc.isSection(section)) {
      return res.status(400).json({ error: "Unknown settings section.", code: "UNKNOWN_SECTION" });
    }
    if (typeof data !== "object" || Array.isArray(data)) {
      return res.status(400).json({ error: "section param and data body are required" });
    }
    await settingsSvc.saveSection(schoolId, section, data);
    res.json({ success: true, section });
  } catch (e) {
    logRouteError(`PUT /api/settings/${req.params.section}`, e);
    res.status(500).json({ error: "Failed to save settings", details: e.message });
  }
});

// ============================================================
// MEMORIES — staff write endpoint
// Parents read via GET /api/parent/memories (parentRoutes.js).
// Staff create/delete memories here; notifications fire on create.
// ============================================================

app.get("/api/memories", authenticate, blockUnknown, staffOnly, async (req, res) => {
  try {
    const { schoolId } = resolveContext(req);
    const { studentId, limit } = req.query;
    const memories = await memoriesSvc.getForChildren({
      schoolId,
      studentIds: studentId ? [studentId] : [],
      limit: Number(limit) || 100,
    });
    res.json({ success: true, memories });
  } catch (e) {
    logRouteError("GET /api/memories", e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post("/api/memories", authenticate, blockUnknown, authorize("admin","center_admin","super_admin","developer","teacher"), async (req, res) => {
  try {
    const { schoolId, actorUserId } = resolveContext(req);
    const memory = await memoriesSvc.createMemory(req.body || {}, { schoolId, actorUserId });

    notif.notifyAsync(() => notif.fireForStudent(memory.studentId, schoolId, {
      type:     notif.TYPES.NEW_MEMORY,
      childId:  memory.studentId,
      ...text("newMemory", { name: memory.studentName || memory.studentId }),
      deepLink: "/parent-memories",
      batchKey: `memory-${schoolId}-${memory.studentId}-${memory.date || new Date().toISOString().slice(0, 10)}`,
      batchText: (count) => text("newMemory", { name: memory.studentName || memory.studentId, count }),
    }));

    res.json({ success: true, memory });
  } catch (e) {
    logRouteError("POST /api/memories", e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.delete("/api/memories/:id", authenticate, blockUnknown, authorize("admin","center_admin","super_admin","developer"), async (req, res) => {
  try {
    await memoriesSvc.deleteMemory(req.params.id);
    res.json({ success: true });
  } catch (e) {
    logRouteError("DELETE /api/memories/:id", e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// ============================================================
// PAYMENT RECEIPT (stub)
// ============================================================

// ============================================================
// GLOBAL ERROR HANDLER
// ============================================================

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error("[global-error]", err.message, err.stack);
  // A refused origin or a malformed body is the caller's mistake, not a fault here.
  if (err.message?.startsWith("CORS:") || (err.status >= 400 && err.status < 500)) res.locals.notAFault = true;
  res.locals.error = err;
  res.status(500).json({ error: "Internal server error", details: err.message });
});

// ============================================================
// STARTUP  (only when run directly, not when imported by the test suite)
// ============================================================

function runStartupDiagnostics() {
  const hasCreds = !!(process.env.FIREBASE_SERVICE_ACCOUNT || process.env.GOOGLE_APPLICATION_CREDENTIALS);
  if (!hasCreds) {
    console.warn("⚠️   No Firebase credentials found. Set FIREBASE_SERVICE_ACCOUNT in .env");
  } else {
    console.log("    Firebase Admin credentials configured ✓");
  }
  console.log(`    School ID: ${process.env.SCHOOL_ID || "(not set)"}`);
}

// When run directly (`node server.js` or `npm start`) → start HTTP server.
// When imported by a test file (supertest against the exported `app`) → just
// export the Express app, no side effects. This guard also served index.js,
// the Cloud Functions wrapper, until that path was retired; the test suite is
// now its only consumer, so do not remove it with the functions code.
if (require.main === module) {
  // Live only (errorMonitor.shouldRun). Tests and local work never alert.
  if (errorMonitor.shouldRun()) {
    errorMonitor.start();
    downtimeMonitor.start();
    // An unhandled promise rejection arrives here too. Node would print it and
    // exit with 1; this does the same, having told someone first.
    let crashing = false;
    process.on("uncaughtException", err => {
      console.error("[crash]", err);
      if (crashing) return;
      crashing = true;
      errorMonitor.recordCrash(err).catch(() => {}).finally(() => process.exit(1));
    });
  }

  app.listen(PORT, () => {
    console.log(`\n🚀  Server Running On Port ${PORT}`);
    runStartupDiagnostics();

    // Inside this guard on purpose: the test suite imports `app` and must
    // never arm a timer that could raise invoices mid-run. It is also inert
    // until a school sets settings/billing_{schoolId}.autoGenerateDay, so arming it here
    // changes nothing by itself.
    billingScheduler.start();
    // Same guard: tests import `app` and must never ring the staff bell.
    medicationReminders.start();
    enquiryFollowUps.start();
    visitorRemarksReminders.start();
    // Same guard: tests must never post birthdays to real Journeys.
    milestoneScheduler.start();
    // Same guard: tests must never ring the staff bell about checklists.
    staffChecklistScheduler.start();
    // Same guard: tests must never send Monday reel ideas.
    reelIdeaReminders.start();
    // Same guard: tests must never send training or interview reminders.
    staffDevelopmentReminders.start();
    extraHoursScheduler.start();
    billingNotifications.start();
    // Same guard: tests must never push vaccine reminders to parents.
    vaccineReminders.start();
    homeActivityReminders.start();
    // Same guard: tests must never remind or message parents.
    dayBeforeReminders.start();
    parentMessages.start();
  });

}

module.exports = app;
