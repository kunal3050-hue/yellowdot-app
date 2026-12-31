import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import { useAuth } from "./contexts/AuthContext";
import { useIsMobile } from "./hooks/useIsMobile";

// ── Always-eager: infrastructure (tiny, needed on every render) ──────────────
import { AuthProvider }  from "./contexts/AuthContext";
import { InstallProvider } from "./contexts/InstallContext";
import ProtectedRoute    from "./components/auth/ProtectedRoute";
import PlatformRoute     from "./components/auth/PlatformRoute";
import { canManageTenants, canViewReleases } from "./config/permissions";
import Login             from "./pages/auth/Login";
import MainLayout        from "./layouts/MainLayout";
import PlatformLayout    from "./layouts/PlatformLayout";
import FranchiseRoute    from "./components/auth/FranchiseRoute";
import { parentRoutes } from "./modules/parent";
import DevRoleSwitch     from "./components/DevRoleSwitch";
import InstallPrompt     from "./components/InstallPrompt";
import StaffPushRegistrar from "./components/staffNotifications/StaffPushRegistrar";
import IosInstallGuide   from "./components/IosInstallGuide";
import SplashScreen      from "./components/SplashScreen";
import { MovedTo, PageSection } from "./components/PageSectionTabs";

// ── Lazy-loaded pages (each becomes its own chunk) ───────────────────────────
const SelectCenter        = lazy(() => import("./pages/auth/SelectCenter"));
const Profile             = lazy(() => import("./pages/auth/Profile"));
const SecuritySettings    = lazy(() => import("./pages/auth/SecuritySettings"));
const ProfileIncomplete   = lazy(() => import("./pages/auth/ProfileIncomplete"));
const AccountBlocked      = lazy(() => import("./pages/auth/AccountBlocked"));
const AcceptTerms         = lazy(() => import("./pages/auth/AcceptTerms"));
const PrivacyPolicyPage   = lazy(() => import("./pages/legal/LegalPage").then(m => ({ default: m.PrivacyPolicyPage })));
const TermsPage           = lazy(() => import("./pages/legal/LegalPage").then(m => ({ default: m.TermsPage })));
const PlatformLogin       = lazy(() => import("./pages/platform/PlatformLogin"));
const Unauthorized        = lazy(() => import("./pages/Unauthorized"));

const LiveDashboard       = lazy(() => import("./pages/LiveDashboard"));
const Dashboard           = lazy(() => import("./pages/Dashboard"));
const Care                = lazy(() => import("./pages/Care"));
const StaffHome           = lazy(() => import("./staffMobile/StaffHome"));
const QuickNav            = lazy(() => import("./pages/QuickNav"));
const QuickNavigation     = lazy(() => import("./pages/quickNavigation"));
const CCTV                = lazy(() => import("./pages/cctv/LiveClassrooms"));
const Students            = lazy(() => import("./pages/Students"));
const StudentWizard       = lazy(() => import("./pages/Students/StudentWizard"));
const StudentProfile      = lazy(() => import("./pages/StudentProfile"));

const StaffNotifications  = lazy(() => import("./pages/StaffNotifications"));
const ChildPresence       = lazy(() => import("./pages/ChildPresence"));
const NapTracker          = lazy(() => import("./pages/NapTracker"));
const FoodMenu            = lazy(() => import("./pages/FoodMenu"));
const FoodConsumption     = lazy(() => import("./pages/FoodConsumption"));
const CareHygiene         = lazy(() => import("./pages/CareHygiene"));
const Medication          = lazy(() => import("./pages/Medication"));
const ParentChat          = lazy(() => import("./pages/ParentChat"));




// Parent screens are defined in src/modules/parent (see parentRoutes).
// Parent Check-In is a gate screen run by staff; it is not part of the parent app.
const ParentCheckIn       = lazy(() => import("./pages/ParentCheckIn"));
const PickupAuthorization = lazy(() => import("./pages/PickupAuthorization"));
const PickupHistory       = lazy(() => import("./pages/PickupHistory"));
const StaffCheckout       = lazy(() => import("./pages/StaffCheckout"));
const PickupMigration     = lazy(() => import("./pages/PickupMigration"));

const Settings            = lazy(() => import("./pages/Settings"));
const RolesPermissions    = lazy(() => import("./pages/RolesPermissions"));
const ModuleExplorer      = lazy(() => import("./pages/dev/ModuleExplorer"));
const DataTablePlayground = lazy(() => import("./pages/dev/DataTablePlayground"));
const ComponentPlayground = lazy(() => import("./pages/dev/ComponentPlayground"));
const QRManagement        = lazy(() => import("./pages/QRManagement"));
const AcademicsClasses            = lazy(() => import("./pages/academics/AcademicsClasses"));
const AcademicsBatches            = lazy(() => import("./pages/academics/AcademicsBatches"));
const AcademicsTeacherAllocation  = lazy(() => import("./pages/academics/AcademicsTeacherAllocation"));
const AcademicsClassroomAllocation= lazy(() => import("./pages/academics/AcademicsClassroomAllocation"));
const AcademicsStudentAllocation  = lazy(() => import("./pages/academics/AcademicsStudentAllocation"));


const ChildJourney        = lazy(() => import("./pages/ChildJourney"));
const CertificateRegister = lazy(() => import("./pages/certificates/CertificateRegister"));
const IssueCertificates   = lazy(() => import("./pages/certificates/IssueCertificates"));
const BillingOverview      = lazy(() => import("./pages/billing/BillingOverview"));
const BillingInvoices      = lazy(() => import("./pages/billing/Invoices"));
const BillingInvoiceDetail = lazy(() => import("./pages/billing/InvoiceDetail"));
const BillingFeePlans      = lazy(() => import("./pages/billing/FeePlans"));
const BillingReceipt       = lazy(() => import("./pages/billing/Receipt"));
const BillingInvoiceDoc    = lazy(() => import("./pages/billing/InvoiceDocument"));
const BillingFeePlanForm   = lazy(() => import("./pages/billing/FeePlanForm"));
const BillingInvoiceForm   = lazy(() => import("./pages/billing/InvoiceForm"));
const NewObservation      = lazy(() => import("./pages/NewObservation"));
const NewArtwork          = lazy(() => import("./pages/NewArtwork"));
const NewMedia            = lazy(() => import("./pages/NewMedia"));
const NewMilestone        = lazy(() => import("./pages/NewMilestone"));

const Holidays            = lazy(() => import("./pages/Holidays"));
const Notices             = lazy(() => import("./pages/Notices"));
const Announcements       = lazy(() => import("./pages/Announcements"));
const Events              = lazy(() => import("./pages/Events"));
const PTM                 = lazy(() => import("./pages/PTM"));
const Incidents           = lazy(() => import("./pages/incidents/Incidents"));
const Visitors            = lazy(() => import("./pages/visitors/Visitors"));
const MyVisitors          = lazy(() => import("./pages/visitors/MyVisitors"));
const ConsentForms        = lazy(() => import("./pages/consentForms/ConsentForms"));
const HomeActivities      = lazy(() => import("./pages/homeActivities/HomeActivities"));
const LessonPlans         = lazy(() => import("./pages/lessonPlans/LessonPlans"));
const MyClasses           = lazy(() => import("./pages/academics/MyClasses"));
const Timetable           = lazy(() => import("./pages/timetable/Timetable"));
const Transport           = lazy(() => import("./pages/transport/Transport"));
const VaccinationGrowth   = lazy(() => import("./pages/vaccination/VaccinationGrowth"));
const Assessments         = lazy(() => import("./pages/assessments/Assessments"));
const Admissions          = lazy(() => import("./pages/admissions/Admissions"));
const ReportCenter        = lazy(() => import("./pages/reportCenter/ReportCenter"));
const MyFranchise         = lazy(() => import("./pages/franchise/MyFranchise"));
const HqOverview          = lazy(() => import("./pages/franchise/HqOverview"));
const HqFranchises        = lazy(() => import("./pages/franchise/HqFranchises"));
const HqRoyalty           = lazy(() => import("./pages/franchise/HqRoyalty"));
const HqAudits            = lazy(() => import("./pages/franchise/HqAudits"));
const HqAudit             = lazy(() => import("./pages/franchise/HqAudit"));
const HqCurriculum        = lazy(() => import("./pages/franchise/HqCurriculum"));
const HqEnquiries         = lazy(() => import("./pages/franchise/HqEnquiries"));
const HqEnquiry           = lazy(() => import("./pages/franchise/HqEnquiry"));
const MultiBranch         = lazy(() => import("./pages/multiBranch/MultiBranch"));
const ReelMaker           = lazy(() => import("./pages/reelMaker/ReelMaker"));
const WhatsappSms         = lazy(() => import("./pages/whatsappSms/WhatsappSms"));
const ExpenseProfit       = lazy(() => import("./pages/expenseProfit/ExpenseProfit"));
const Inventory           = lazy(() => import("./pages/inventory/Inventory"));
const FeeAdjustments      = lazy(() => import("./pages/feeAdjustments/FeeAdjustments"));
const Families            = lazy(() => import("./pages/families/Families"));
const FamilyProfile       = lazy(() => import("./pages/families/FamilyProfile"));
const ExtraHours          = lazy(() => import("./pages/extraHours/ExtraHours"));

// ── Staff Management pages ──────────────────────────────────────────────────
const StaffDashboard      = lazy(() => import("./pages/staff/StaffDashboard"));
const StaffProfilePage    = lazy(() => import("./pages/staff/StaffProfile"));
// Phase 2 — Attendance
const AttendanceHome      = lazy(() => import("./pages/staff/attendance/AttendanceToday").then(m => ({ default: m.AttendanceHome })));
const AttendanceToday     = lazy(() => import("./pages/staff/attendance/AttendanceToday"));
const AttendanceCalendar  = lazy(() => import("./pages/staff/attendance/AttendanceCalendar"));
const AttendanceHistory   = lazy(() => import("./pages/staff/attendance/AttendanceHistory"));
const AttendanceReports   = lazy(() => import("./pages/staff/attendance/AttendanceReports"));
const StaffShifts         = lazy(() => import("./pages/staff/attendance/StaffShifts"));
// Phase 3 — Leave
const LeavePage           = lazy(() => import("./pages/staff/leave/LeavePage"));
const LeaveTypes          = lazy(() => import("./pages/staff/leave/LeaveTypes"));
const LeaveApply          = lazy(() => import("./pages/staff/leave/LeaveApply"));
const LeaveReports        = lazy(() => import("./pages/staff/leave/LeaveReports"));
const StaffChecklists     = lazy(() => import("./pages/staffChecklists/StaffChecklists"));
const StaffHiring         = lazy(() => import("./pages/staffHiring/StaffHiring"));
const StaffTraining       = lazy(() => import("./pages/staffTraining/StaffTraining"));
const JobApply            = lazy(() => import("./pages/public/JobApply"));
const JoinSchool          = lazy(() => import("./pages/public/JoinSchool"));
const DemoSchool          = lazy(() => import("./pages/public/DemoSchool"));
// Phase 4 — Payroll
const PayrollDashboard    = lazy(() => import("./pages/staff/payroll/PayrollDashboard"));
const SalaryComponents    = lazy(() => import("./pages/staff/payroll/SalaryComponents"));
const SalaryStructures    = lazy(() => import("./pages/staff/payroll/SalaryStructures"));
const StaffSalaryPage     = lazy(() => import("./pages/staff/payroll/StaffSalary"));
const PayrollRun          = lazy(() => import("./pages/staff/payroll/PayrollRun"));
const PayrollHistory      = lazy(() => import("./pages/staff/payroll/PayrollHistory"));
const BankReport          = lazy(() => import("./pages/staff/payroll/BankReport"));
// Phase 5 — Performance
const StaffDevelopment    = lazy(() => import("./pages/staff/development/StaffDevelopment"));
const PerformanceHome     = lazy(() => import("./pages/staff/development/StaffDevelopment").then(m => ({ default: m.PerformanceHome })));
const PerformanceKpis     = lazy(() => import("./pages/staff/performance/PerformanceKpis"));
const PerformanceReviews  = lazy(() => import("./pages/staff/performance/PerformanceReviews"));
const PerformanceGoals    = lazy(() => import("./pages/staff/performance/PerformanceGoals"));
const ParentFeedback      = lazy(() => import("./pages/staff/performance/ParentFeedback"));
const AwardsPromotions    = lazy(() => import("./pages/staff/performance/AwardsPromotions"));
const PerformanceTimelinePage = lazy(() => import("./pages/staff/performance/PerformanceTimeline"));

// ── Super Admin pages ───────────────────────────────────────────────────────
const TenantList          = lazy(() => import("./pages/superadmin/TenantList"));
const SchoolSignups       = lazy(() => import("./pages/superadmin/SchoolSignups"));
const TenantCreate        = lazy(() => import("./pages/superadmin/TenantCreate"));
const TenantDetail        = lazy(() => import("./pages/superadmin/TenantDetail"));
const PlatformAnalytics   = lazy(() => import("./pages/superadmin/PlatformAnalytics"));
const AuditLogs           = lazy(() => import("./pages/superadmin/AuditLogs"));
const FranchiseOrgs       = lazy(() => import("./pages/superadmin/FranchiseOrgs"));
const CentreGroups        = lazy(() => import("./pages/superadmin/CentreGroups"));
const Packages            = lazy(() => import("./pages/superadmin/Packages"));
const ReleasesDashboard   = lazy(() => import("./pages/releases/ReleasesDashboard"));
const ReleaseBuild        = lazy(() => import("./pages/platform/ReleaseBuild"));
const PlatformHealth      = lazy(() => import("./pages/platform/Health"));
const ImpersonateLogin    = lazy(() => import("./pages/superadmin/ImpersonateLogin"));

/**
 * /super-admin/tenants/:tenantId -> /platform/tenants/:tenantId
 *
 * <Navigate to="..."> takes a literal path, so the one redirect that carries
 * a param needs to read it. Without this, a bookmarked link to a specific
 * school would land on the list instead of that school.
 */
function NavigateTenantDetail() {
  const { tenantId } = useParams();
  return <Navigate to={`/platform/tenants/${tenantId}`} replace />;
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
       <InstallProvider>
        {/* DEV-only floating view switcher — tree-shaken in production builds */}
        <DevRoleSwitch />
        {/* PWA install banner (shows after 2.5s, respects 30-day dismissal) */}
        <InstallPrompt />
        {/* Staff only: urgent alerts also reach this device as pushes */}
        <StaffPushRegistrar />
        {/* iOS "Add to Home Screen" guide — opened from the banner, Login,
            Sidebar footer, or Settings → About; all share InstallContext */}
        <IosInstallGuide />
        {/* SplashScreen shown while Firebase auth resolves, then fades out */}
        <AuthSplash />
        <Suspense fallback={<SplashScreen />}>
          <Routes>

            {/* ── Public ───────────────────────────────────────────────────── */}
            <Route path="/login" element={<Login />} />

            {/* ── Profile incomplete (Firebase auth OK, but no Firestore profile) */}
            <Route path="/profile-incomplete" element={<ProfileIncomplete />} />
            <Route path="/account-blocked" element={<AccountBlocked />} />

            {/* ── Legal: public, readable before signing in ───────────────── */}
            <Route path="/privacy" element={<PrivacyPolicyPage />} />
            <Route path="/terms"   element={<TermsPage />} />
            {/* A job opening's apply page: the link schools share, no sign-in. */}
            <Route path="/jobs/:openingId" element={<JobApply />} />
            {/* The link a new preschool fills in to join. */}
            <Route path="/join/:token" element={<JoinSchool />} />
            {/* The sample school shown to prospects; needs its private password. */}
            <Route path="/demo" element={<DemoSchool />} />
            {/* One-time agreement step; ProtectedRoute sends people here */}
            <Route path="/accept-terms" element={<ProtectedRoute><AcceptTerms /></ProtectedRoute>} />

            <Route
              path="/unauthorized"
              element={
                <ProtectedRoute>
                  <Unauthorized />
                </ProtectedRoute>
              }
            />

            <Route
              path="/select-center"
              element={
                <ProtectedRoute>
                  <SelectCenter />
                </ProtectedRoute>
              }
            />

            {/* ── Profile & security ───────────────────────────────────────── */}
            <Route
              path="/profile"
              element={
                <ProtectedRoute routeKey="profile">
                  <Profile />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings/security"
              element={
                <ProtectedRoute routeKey="settings">
                  <SecuritySettings />
                </ProtectedRoute>
              }
            />

            {/* The staff bell. "profile" is the one key every staff role holds:
                the list is the person's own. */}
            <Route
              path="/notifications"
              element={
                <ProtectedRoute routeKey="profile">
                  <MainLayout><StaffNotifications /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Parent Module (src/modules/parent) ───────────────────────── */}
            {parentRoutes}

            {/* ── Root redirect ─────────────────────────────────────────────── */}
            <Route path="/" element={<RootRedirect />} />

            {/* ── Dashboard & analytics ────────────────────────────────────── */}
            {/* PLATFORM ARCHITECTURE §6 — the Widget Engine dashboard. Added
                alongside /live-dashboard rather than replacing it: swapping the
                landing page is a separate, riskier change, and LIVE_DASHBOARD
                is still pre-production only (§12 Phase 8). */}
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute routeKey="dashboard">
                  <MainLayout><Dashboard /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* PLATFORM ARCHITECTURE §7 — Care. Gated on the same "dashboard"
                routeKey as the surfaces it replaces: Care shows only what the
                user's own capabilities already allow, so it grants nothing new. */}
            <Route
              path="/care"
              element={
                <ProtectedRoute routeKey="dashboard">
                  <MainLayout><Care /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Staff Home plan (2026-07-31) — same "dashboard" routeKey gate
                as /dashboard and /care above: this grants nothing new, it's
                the Parent-Home-style mobile presentation of the same
                capability-driven content. NOT wrapped in MainLayout — it has
                its own shell (StaffHome), same pattern as Parent's own
                routes being outside MainLayout. */}
            <Route
              path="/staff-mobile"
              element={
                <ProtectedRoute routeKey="dashboard">
                  <StaffMobileRoute />
                </ProtectedRoute>
              }
            />
            <Route
              path="/live-dashboard"
              element={
                <ProtectedRoute routeKey="dashboard">
                  <MainLayout><LiveDashboard /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/quick-nav"
              element={
                <ProtectedRoute routeKey="dashboard">
                  <MainLayout><QuickNav /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/quick-navigation"
              element={
                <ProtectedRoute routeKey="dashboard">
                  <MainLayout><QuickNavigation /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Students ─────────────────────────────────────────────────── */}
            <Route
              path="/students"
              element={
                <ProtectedRoute routeKey="students">
                  <MainLayout><Students /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/students/new"
              element={
                <ProtectedRoute routeKey="students">
                  <StudentWizard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/add-student"
              element={
                <ProtectedRoute routeKey="students">
                  <StudentWizard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/edit-student/:id"
              element={
                <ProtectedRoute routeKey="students">
                  <StudentWizard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student-profile/:id"
              element={
                <ProtectedRoute routeKey="students">
                  <MainLayout><StudentProfile /></MainLayout>
                </ProtectedRoute>
              }
            />


            {/* ── Child Journey ────────────────────────────────────────────── */}
            <Route
              path="/child-journey"
              element={
                <ProtectedRoute routeKey="child-journey">
                  <MainLayout><ChildJourney /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/child-journey/observe"
              element={
                <ProtectedRoute routeKey="child-journey">
                  <MainLayout><NewObservation /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/child-journey/artwork"
              element={
                <ProtectedRoute routeKey="child-journey">
                  <MainLayout><NewArtwork /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/child-journey/media"
              element={
                <ProtectedRoute routeKey="child-journey">
                  <MainLayout><NewMedia /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/child-journey/milestone"
              element={
                <ProtectedRoute routeKey="child-journey">
                  <MainLayout><NewMilestone /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Certificates ─────────────────────────────────────────────── */}
            {/* Both routes share the "certificates" routeKey; the admin-tier
                gate on issuing is the certificates.create capability, checked
                in the page and enforced again by the API. */}
            <Route
              path="/certificates"
              element={
                <ProtectedRoute routeKey="certificates">
                  <MainLayout><CertificateRegister /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/certificates/issue"
              element={
                <ProtectedRoute routeKey="certificates">
                  <MainLayout><IssueCertificates /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Billing & Payments ───────────────────────────────────────── */}
            {/* All five routes share the "billing" routeKey. The tiers within
                it are capabilities checked in the pages — billing.create to
                record a payment or raise an invoice, billing.edit for the fee
                catalogue, billing.delete for the reversal actions — and
                routes/billingRoutes.js enforces the same four tiers again
                server-side, so a hidden button is never the only guard. */}
            <Route
              path="/billing"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><PageSection><BillingOverview /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/billing/invoices"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><PageSection><BillingInvoices /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Declared before /billing/invoices/:invoiceId so "plans" is
                never matched as an invoice id. */}
            <Route
              path="/billing/plans"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><PageSection><BillingFeePlans /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/billing/invoices/new"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><BillingInvoiceForm /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/billing/plans/new"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><BillingFeePlanForm /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/billing/plans/:planId/edit"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><BillingFeePlanForm /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/billing/invoices/:invoiceId"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><BillingInvoiceDetail /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* The printable bill, as distinct from the register page at
                /billing/invoices/:invoiceId. Same permission: anyone who can
                see the invoice can print it. */}
            <Route
              path="/billing/invoices/:invoiceId/print"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><BillingInvoiceDoc /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/billing/receipts/:paymentId"
              element={
                <ProtectedRoute routeKey="billing">
                  <MainLayout><BillingReceipt /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Attendance & daily ops ───────────────────────────────────── */}
            <Route
              path="/attendance"
              element={
                <ProtectedRoute routeKey="attendance">
                  {/* Attendance is kept from the Gate Register now. The old address
                      stays because saved role documents and bookmarks use it. */}
                  <Navigate to="/child-presence" replace />
                </ProtectedRoute>
              }
            />
            <Route
              path="/nap-tracker"
              element={
                <ProtectedRoute routeKey="nap-tracker">
                  <MainLayout><NapTracker /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/food-menu"
              element={
                <ProtectedRoute routeKey="food-menu">
                  <MainLayout><FoodMenu /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/food-consumption"
              element={
                <ProtectedRoute routeKey="food-consumption">
                  <MainLayout><FoodConsumption /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/care-hygiene"
              element={
                <ProtectedRoute routeKey="care-hygiene">
                  <MainLayout><CareHygiene /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/medication"
              element={
                <ProtectedRoute routeKey="medication">
                  <MainLayout><Medication /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/chat"
              element={
                <ProtectedRoute routeKey="parent-chat">
                  <MainLayout><ParentChat /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Finance Platform (new, additive; disabled feature flag server-side) ── */}

            {/* ── CCTV — live classrooms and camera set-up ─────── */}
            <Route
              path="/cctv"
              element={
                <ProtectedRoute routeKey="cctv">
                  <MainLayout><CCTV /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Child Presence (unified: Attendance + Parent Entry + Staff Checkout) */}
            <Route
              path="/child-presence"
              element={
                <ProtectedRoute routeKey="attendance">
                  <MainLayout><ChildPresence /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Presence & Safety ────────────────────────────────────────── */}
            <Route
              path="/qr-management"
              element={
                <ProtectedRoute routeKey="qr-management">
                  <MainLayout><QRManagement /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Pickup ───────────────────────────────────────────────────── */}
            <Route
              path="/pickup-authorization"
              element={
                <ProtectedRoute routeKey="pickup-authorization">
                  <MainLayout><PickupAuthorization /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/pickup-history"
              element={
                <ProtectedRoute routeKey="pickup-history">
                  <MainLayout><PickupHistory /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* Full-page gate screen with its own header, so no MainLayout. */}
            <Route
              path="/parent-checkin"
              element={
                <ProtectedRoute routeKey="parent-checkin">
                  <ParentCheckInRoute />
                </ProtectedRoute>
              }
            />

            <Route
              path="/staff-checkout"
              element={
                <ProtectedRoute routeKey="staff-checkout">
                  <MainLayout><StaffCheckout /></MainLayout>
                </ProtectedRoute>
              }
            />

            <Route
              path="/pickup-migration"
              element={
                <ProtectedRoute routeKey="attendance">
                  <MainLayout><PickupMigration /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Academics ────────────────────────────────────────────────── */}
            <Route
              path="/academics/classes"
              element={
                <ProtectedRoute routeKey="academics-classes">
                  <MainLayout><PageSection><AcademicsClasses /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/academics/batches"
              element={
                <ProtectedRoute routeKey="academics-batches">
                  <MainLayout><PageSection><AcademicsBatches /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/academics/teacher-allocation"
              element={
                <ProtectedRoute routeKey="academics-teacher-allocation">
                  <MainLayout><PageSection><AcademicsTeacherAllocation /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/academics/classroom-allocation"
              element={
                <ProtectedRoute routeKey="academics-classroom-allocation">
                  <MainLayout><PageSection><AcademicsClassroomAllocation /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/academics/student-allocation"
              element={
                <ProtectedRoute routeKey="academics-student-allocation">
                  <MainLayout><PageSection><AcademicsStudentAllocation /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Communication ────────────────────────────────────────────── */}
            <Route
              path="/holidays"
              element={
                <ProtectedRoute routeKey="holidays">
                  <MainLayout><Holidays /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/notices"
              element={
                <ProtectedRoute routeKey="notices">
                  <MainLayout><Notices /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/announcements"
              element={
                <ProtectedRoute routeKey="announcements">
                  <MainLayout><Announcements /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/events"
              element={
                <ProtectedRoute routeKey="events">
                  <MainLayout><Events /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/ptm"
              element={
                <ProtectedRoute routeKey="ptm">
                  <MainLayout><PTM /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/incidents"
              element={
                <ProtectedRoute routeKey="incidents">
                  <MainLayout><Incidents /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* The visitors who came to see me: any staff, like /notifications. */}
            <Route
              path="/my-visitors"
              element={
                <ProtectedRoute routeKey="profile">
                  <MainLayout><MyVisitors /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/visitors"
              element={
                <ProtectedRoute routeKey="visitors">
                  <MainLayout><Visitors /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/consent-forms"
              element={
                <ProtectedRoute routeKey="consent-forms">
                  <MainLayout><ConsentForms /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-classes"
              element={
                <ProtectedRoute routeKey="academics-classes">
                  <MainLayout><MyClasses /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/lesson-plans"
              element={
                <ProtectedRoute routeKey="lesson-plans">
                  <MainLayout><LessonPlans /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Home activities — teachers pick and send on the phone too. */}
            <Route
              path="/home-activities"
              element={
                <ProtectedRoute routeKey="home-activities">
                  <MainLayout><HomeActivities /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Transport — routes set up on a computer; on a phone, the attendant runs a trip. */}
            <Route
              path="/transport"
              element={
                <ProtectedRoute routeKey="transport">
                  <MainLayout><Transport /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Vaccination & growth — on a phone, teachers measure the class and record doses. */}
            <Route
              path="/vaccination-growth"
              element={
                <ProtectedRoute routeKey="vaccination-growth">
                  <MainLayout><VaccinationGrowth /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Timetable — admins edit on a computer; on a phone, a day's schedule. */}
            <Route
              path="/timetable"
              element={
                <ProtectedRoute routeKey="timetable">
                  <MainLayout><Timetable /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/assessments"
              element={
                <ProtectedRoute routeKey="assessments">
                  <MainLayout><Assessments /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admissions"
              element={
                <ProtectedRoute routeKey="admissions">
                  <MainLayout><Admissions /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Desktop only: the page asks for a computer on a phone-sized screen. */}
            <Route
              path="/report-center"
              element={
                <ProtectedRoute routeKey="report-center">
                  <MainLayout><ReportCenter /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Reel Maker — owners/admins; the reel is rendered in the browser. */}
            <Route
              path="/reel-maker"
              element={
                <ProtectedRoute routeKey="reel-maker">
                  <MainLayout><ReelMaker /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Multi-branch Dashboard — owners only, desktop only. */}
            <Route
              path="/multi-branch"
              element={
                <ProtectedRoute routeKey="multi-branch">
                  <MainLayout><MultiBranch /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* My Franchise — a franchise owner's agreement and royalty statements. */}
            <Route
              path="/my-franchise"
              element={
                <ProtectedRoute routeKey="my-franchise">
                  <MainLayout><MyFranchise /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Franchise head office — its own login, no school. FranchiseRoute
                guards and frames these; the API refuses every other login. */}
            <Route path="/franchise-hq"            element={<FranchiseRoute><HqOverview /></FranchiseRoute>} />
            <Route path="/franchise-hq/franchises" element={<FranchiseRoute><HqFranchises /></FranchiseRoute>} />
            <Route path="/franchise-hq/royalty"    element={<FranchiseRoute><HqRoyalty /></FranchiseRoute>} />
            <Route path="/franchise-hq/audits"     element={<FranchiseRoute><HqAudits /></FranchiseRoute>} />
            <Route path="/franchise-hq/audits/:id" element={<FranchiseRoute><HqAudit /></FranchiseRoute>} />
            <Route path="/franchise-hq/curriculum" element={<FranchiseRoute><HqCurriculum /></FranchiseRoute>} />
            <Route path="/franchise-hq/enquiries"  element={<FranchiseRoute><HqEnquiries /></FranchiseRoute>} />
            <Route path="/franchise-hq/enquiries/:id" element={<FranchiseRoute><HqEnquiry /></FranchiseRoute>} />
            {/* Inventory & School Store — desktop only, like Expense & Profit. */}
            <Route
              path="/inventory"
              element={
                <ProtectedRoute routeKey="inventory">
                  <MainLayout><Inventory /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* WhatsApp & SMS to parents — desktop only, like Report Center. */}
            <Route
              path="/whatsapp-sms"
              element={
                <ProtectedRoute routeKey="whatsapp-sms">
                  <MainLayout><WhatsappSms /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Expense & Profit — desktop only, like Report Center. */}
            <Route
              path="/expense-profit"
              element={
                <ProtectedRoute routeKey="expense-profit">
                  <MainLayout><ExpenseProfit /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Discounts, Late Fees, Refunds & GST — desktop only. */}
            <Route
              path="/fee-adjustments"
              element={
                <ProtectedRoute routeKey="fee-adjustments">
                  <MainLayout><FeeAdjustments /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Families — brothers and sisters linked to one set of parents; desktop only. */}
            <Route
              path="/families"
              element={
                <ProtectedRoute routeKey="families">
                  <MainLayout><Families /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/families/:familyId"
              element={
                <ProtectedRoute routeKey="families">
                  <MainLayout><FamilyProfile /></MainLayout>
                </ProtectedRoute>
              }
            />
            {/* Daycare Extra Hours — desktop only. */}
            <Route
              path="/extra-hours"
              element={
                <ProtectedRoute routeKey="extra-hours">
                  <MainLayout><ExtraHours /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Dev tools (super_admin / developer only) ─────────────────── */}
            <Route
              path="/dev/modules"
              element={
                import.meta.env.DEV
                  ? <MainLayout><ModuleExplorer /></MainLayout>
                  : <ProtectedRoute routeKey="dev-tools"><MainLayout><ModuleExplorer /></MainLayout></ProtectedRoute>
              }
            />
            <Route
              path="/dev/datatable-playground"
              element={
                import.meta.env.DEV
                  ? <MainLayout><DataTablePlayground /></MainLayout>
                  : <ProtectedRoute routeKey="dev-tools"><MainLayout><DataTablePlayground /></MainLayout></ProtectedRoute>
              }
            />
            <Route
              path="/dev/component-playground"
              element={
                import.meta.env.DEV
                  ? <MainLayout><ComponentPlayground /></MainLayout>
                  : <ProtectedRoute routeKey="dev-tools"><MainLayout><ComponentPlayground /></MainLayout></ProtectedRoute>
              }
            />

            {/* ── Admin ────────────────────────────────────────────────────── */}
            {/* /user-management (Login Users) retired — Employees
                (/staff/employees) is the single place staff are managed, with
                login as an attribute of an employee. See the note in
                platform/registry/modules/people.js. */}
            <Route
              path="/roles-permissions"
              element={
                <ProtectedRoute routeKey="roles-permissions">
                  <MainLayout><RolesPermissions /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute routeKey="settings">
                  <MainLayout><Settings /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Staff Management ─────────────────────────────────────────── */}
            <Route
              path="/staff/dashboard"
              element={
                <ProtectedRoute routeKey="staff-dashboard">
                  <MainLayout><PageSection><StaffDashboard /></PageSection></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/staff/employees"
              element={
                <ProtectedRoute routeKey="staff-management">
                  <MovedTo path="/staff/dashboard" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/staff/employees/new"
              element={
                <ProtectedRoute routeKey="staff-management">
                  <MainLayout><StaffProfilePage /></MainLayout>
                </ProtectedRoute>
              }
            />
            <Route
              path="/staff/employees/:staffId"
              element={
                <ProtectedRoute routeKey="staff-management">
                  <MainLayout><StaffProfilePage /></MainLayout>
                </ProtectedRoute>
              }
            />

            {/* ── Staff Attendance (Phase 2) ─────────────────────────────── */}
            <Route path="/staff/attendance"          element={<ProtectedRoute routeKey="staff-attendance"><MainLayout><AttendanceHome /></MainLayout></ProtectedRoute>} />
            <Route path="/staff/attendance/today"    element={<ProtectedRoute routeKey="staff-attendance-manage"><MainLayout><PageSection><AttendanceToday /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/attendance/calendar" element={<ProtectedRoute routeKey="staff-attendance"><MainLayout><PageSection><AttendanceCalendar /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/attendance/history"  element={<ProtectedRoute routeKey="staff-attendance"><MainLayout><PageSection><AttendanceHistory /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/attendance/reports"  element={<ProtectedRoute routeKey="staff-attendance-manage"><MainLayout><PageSection><AttendanceReports /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/shifts"              element={<ProtectedRoute routeKey="staff-shifts"><MainLayout><PageSection><StaffShifts /></PageSection></MainLayout></ProtectedRoute>} />

            {/* ── Leave Management (Phase 3) ───────────────────────────── */}
            <Route path="/staff/leave"             element={<ProtectedRoute routeKey="staff-leave"><MainLayout><PageSection><LeavePage /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/leave/types"       element={<ProtectedRoute routeKey="staff-leave-types"><MainLayout><PageSection><LeaveTypes /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/leave/apply"       element={<ProtectedRoute routeKey="staff-leave"><MainLayout><PageSection><LeaveApply /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/leave/approvals"   element={<ProtectedRoute routeKey="staff-leave"><MovedTo path="/staff/leave" /></ProtectedRoute>} />
            <Route path="/staff/leave/calendar"    element={<ProtectedRoute routeKey="staff-leave-approve"><MainLayout><PageSection><AttendanceCalendar /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/leave/reports"     element={<ProtectedRoute routeKey="staff-leave-approve"><MainLayout><PageSection><LeaveReports /></PageSection></MainLayout></ProtectedRoute>} />

            {/* ── Staff Checklists — everyone ticks their lists; managers build them (desktop). ── */}
            <Route path="/staff/checklists"        element={<ProtectedRoute routeKey="staff-checklists"><MainLayout><StaffChecklists /></MainLayout></ProtectedRoute>} />
            {/* Managers' view of everyone's lists today (the overdue alert opens it). */}
            <Route path="/staff/checklists/today"  element={<ProtectedRoute routeKey="staff-checklists-manage"><Navigate to="/staff/checklists?tab=today" replace /></ProtectedRoute>} />

            {/* ── Hiring (owners and admins, desktop) and Training (everyone sees their own). ── */}
            <Route path="/staff/hiring"            element={<ProtectedRoute routeKey="staff-hiring"><MainLayout><PageSection><StaffHiring /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/training"          element={<ProtectedRoute routeKey="staff-training"><MainLayout><PageSection><StaffTraining /></PageSection></MainLayout></ProtectedRoute>} />
            {/* Managers' view of who is missing what (the Monday alert opens it). */}
            <Route path="/staff/training/manage"   element={<ProtectedRoute routeKey="staff-training-manage"><MainLayout><PageSection><StaffDevelopment /></PageSection></MainLayout></ProtectedRoute>} />

            {/* ── Payroll (Phase 4) ─────────────────────────────────────── */}
            <Route path="/staff/payroll"            element={<ProtectedRoute routeKey="staff-payroll"><MainLayout><PageSection><PayrollDashboard /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/payroll/components" element={<ProtectedRoute routeKey="staff-payroll-process"><MainLayout><PageSection><SalaryComponents /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/payroll/structures" element={<ProtectedRoute routeKey="staff-payroll-process"><MainLayout><PageSection><SalaryStructures /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/payroll/staff"      element={<ProtectedRoute routeKey="staff-payroll-process"><MainLayout><PageSection><StaffSalaryPage /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/payroll/run"        element={<ProtectedRoute routeKey="staff-payroll-process"><MainLayout><PageSection><PayrollRun /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/payroll/history"    element={<ProtectedRoute routeKey="staff-payroll"><MainLayout><PageSection><PayrollHistory /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/payroll/bank"       element={<ProtectedRoute routeKey="staff-payroll"><MainLayout><PageSection><BankReport /></PageSection></MainLayout></ProtectedRoute>} />

            {/* ── Performance Management (Phase 5) ─────────────────────── */}
            <Route path="/staff/performance"          element={<ProtectedRoute routeKey="staff-performance"><MainLayout><PageSection><PerformanceHome /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/performance/kpis"     element={<ProtectedRoute routeKey="staff-performance-manage"><MainLayout><PageSection><PerformanceKpis /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/performance/reviews"  element={<ProtectedRoute routeKey="staff-performance"><MainLayout><PageSection><PerformanceReviews /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/performance/goals"    element={<ProtectedRoute routeKey="staff-performance"><MainLayout><PageSection><PerformanceGoals /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/performance/feedback" element={<ProtectedRoute routeKey="staff-performance"><MainLayout><PageSection><ParentFeedback /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/performance/awards"   element={<ProtectedRoute routeKey="staff-performance"><MainLayout><PageSection><AwardsPromotions /></PageSection></MainLayout></ProtectedRoute>} />
            <Route path="/staff/performance/timeline" element={<ProtectedRoute routeKey="staff-performance"><MainLayout><PageSection><PerformanceTimelinePage /></PageSection></MainLayout></ProtectedRoute>} />

            {/* ── Platform operator console ─────────────────────────────────
                These manage preschools ACROSS tenants — which are live, what
                plan they are on, suspending them. They used to render inside
                MainLayout, so platform work happened while wearing one
                school's sidebar, branding and tenant switcher. Now they have
                their own door, their own shell and their own guard.

                PlatformRoute, not ProtectedRoute: the school guard routes
                through school concerns (pick a centre, finish your profile,
                your school is suspended) and the last of those would be
                actively wrong here, since un-suspending a school is done
                from this console. */}
            <Route path="/platform/login" element={<PlatformLogin />} />
            <Route
              path="/platform/tenants"
              element={<PlatformRoute><PlatformLayout><TenantList /></PlatformLayout></PlatformRoute>}
            />
            <Route
              path="/platform/tenants/new"
              element={
                /* Creating a school is POST /api/tenants, which the backend
                   guards with superAdminOnly — so this route is refused at
                   the door rather than rendering a form that 403s. */
                <PlatformRoute requires={canManageTenants}>
                  <PlatformLayout><TenantCreate /></PlatformLayout>
                </PlatformRoute>
              }
            />
            <Route
              path="/platform/tenants/:tenantId"
              element={<PlatformRoute><PlatformLayout><TenantDetail /></PlatformLayout></PlatformRoute>}
            />
            <Route
              path="/platform/signups"
              element={
                <PlatformRoute requires={canManageTenants}>
                  <PlatformLayout><SchoolSignups /></PlatformLayout>
                </PlatformRoute>
              }
            />
            <Route
              path="/platform/centre-groups"
              element={
                /* /api/centre-groups is super_admin / developer only, so a
                   platform_admin is refused here rather than shown a 403. */
                <PlatformRoute requires={canManageTenants}>
                  <PlatformLayout><CentreGroups /></PlatformLayout>
                </PlatformRoute>
              }
            />
            <Route
              path="/platform/head-offices"
              element={
                <PlatformRoute requires={canManageTenants}>
                  <PlatformLayout><FranchiseOrgs /></PlatformLayout>
                </PlatformRoute>
              }
            />
            <Route
              path="/platform/packages"
              element={
                <PlatformRoute requires={canManageTenants}>
                  <PlatformLayout><Packages /></PlatformLayout>
                </PlatformRoute>
              }
            />
            <Route
              path="/platform/analytics"
              element={<PlatformRoute><PlatformLayout><PlatformAnalytics /></PlatformLayout></PlatformRoute>}
            />
            <Route
              path="/platform/audit"
              element={<PlatformRoute><PlatformLayout><AuditLogs /></PlatformLayout></PlatformRoute>}
            />
            {/* Release tooling, moved here from the school's Settings: it
                describes and changes the whole platform, not one school.
                Readable by developer and super_admin (not platform_admin);
                promote/rollback inside it is developer only. */}
            <Route
              path="/platform/releases"
              element={
                <PlatformRoute requires={canViewReleases}>
                  <PlatformLayout><ReleasesDashboard /></PlatformLayout>
                </PlatformRoute>
              }
            />
            <Route
              path="/platform/health"
              element={
                <PlatformRoute requires={canViewReleases}>
                  <PlatformLayout><PlatformHealth /></PlatformLayout>
                </PlatformRoute>
              }
            />
            <Route
              path="/platform/build"
              element={
                <PlatformRoute requires={canViewReleases}>
                  <PlatformLayout><ReleaseBuild /></PlatformLayout>
                </PlatformRoute>
              }
            />

            {/* The old paths stay as redirects. They are in the sidebar, in
                browser history and quite possibly in a bookmark; silently
                404ing them would look like the console had been removed. */}
            <Route path="/super-admin/tenants"            element={<Navigate to="/platform/tenants" replace />} />
            <Route path="/super-admin/tenants/new"        element={<Navigate to="/platform/tenants/new" replace />} />
            <Route path="/super-admin/tenants/:tenantId"  element={<NavigateTenantDetail />} />
            <Route path="/super-admin/analytics"          element={<Navigate to="/platform/analytics" replace />} />
            <Route path="/super-admin/audit"              element={<Navigate to="/platform/audit" replace />} />

            {/* Public impersonation landing — exchanges custom token */}
            <Route path="/impersonate" element={<ImpersonateLogin />} />

          </Routes>
        </Suspense>
       </InstallProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;

// ── AuthSplash — shows the branded splash while Firebase auth initialises ─────
// Mounted once above <Routes>; passes live `loading` to SplashScreen which
// plays its own fade-out animation when loading flips false, then self-removes.
function AuthSplash() {
  const { loading, backendUnreachable, retryProfile } = useAuth();
  return (
    <SplashScreen
      authLoading={loading}
      unreachable={backendUnreachable}
      onRetry={retryProfile}
    />
  );
}

// ── Smart root redirect ───────────────────────────────────────────────────────
// Parents → /parent-home  |  Super Admin → Control Center
// Other staff → Staff Home on a phone, Control Center on anything wider.
function RootRedirect() {
  const { role, isAuthenticated, loading } = useAuth();
  const isMobile = useIsMobile();   // hooks before the early returns
  if (loading) return null; // splash handles the loading UI
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (role === "parent") return <Navigate to="/parent-home" replace />;
  if (role === "franchise_hq") return <Navigate to="/franchise-hq" replace />;
  // Item 6 of the approved staff-review priority list (S1, 2026-07-30): a
  // Super Admin's job is platform health across every tenant school, not one
  // school's day-to-day operations — landing them on the single-school
  // Control Center buried their actual tools (Preschools, Platform
  // Analytics, Audit Logs) at the bottom of an unrelated 13-group sidebar.
  // Platform Analytics already existed as a real, working platform-level
  // overview (total schools, plan/status breakdown, recent preschools) — no
  // new page needed, just pointing the front door at it.
  //
  // `role` is the *effective* role (devRole-aware, see AuthContext), so a
  // Super Admin using the Role Switcher to preview as another role still
  // lands on that role's normal experience for testing, exactly as before.
  // NOTE (2026-11-26): this used to send a Super Admin to
  // /super-admin/analytics, for the reason above. a164e4d then moved the
  // platform pages to /platform/* and left /super-admin/* as redirects — so
  // this line became `/` -> /super-admin/analytics -> /platform/analytics,
  // and a Super Admin could no longer reach the school app at all by normal
  // navigation. Every visit to the root landed in the operator console.
  //
  // The premise above also no longer holds. It was written when the platform
  // pages were buried at the bottom of the school sidebar, so the front door
  // had to point at them. They now have their own door (/platform/login),
  // their own shell and a sidebar link of their own, which is the whole point
  // of separating them — so the school app's front door goes to the school.
  // A Super Admin reaches the console deliberately, which is how it should
  // read for an action set that includes suspending a school.
  //
  // Landing them on Staff Home (the fall-through below) was the first attempt
  // and was also wrong: it is a phone-shaped home screen with a bottom tab
  // bar, deliberately so for staff on their feet, and it carries none of the
  // management surface. Someone who runs the school needs the sidebar —
  // Students, Staff, Academics, Daily Ops — not "Your day".
  //
  // Control Center is that hub, it renders in MainLayout, and it is a real
  // page rather than a path that forwards somewhere else. That last part is
  // what broke this the first time: the target must not itself be a redirect.
  if (role === "super_admin") return <Navigate to="/quick-navigation" replace />;
  // Staff Home is a phone-shaped screen (bottom tab bar, no sidebar). The
  // 2026-07-31 plan made it the landing page for every staff login, desktop
  // included. Reversed 2026-12-14 by the owner: on a laptop or desktop it
  // reads as a mobile app stretched across the screen, with none of the
  // management surface. So phones (≤768px, useIsMobile) keep Staff Home and
  // everything wider lands on Control Center, the same hub Super Admin uses.
  // Both routes require routeKey "dashboard", which every staff role holds,
  // so this changes where people land, never what they can open.
  return <Navigate to={isMobile ? "/staff-mobile" : "/quick-navigation"} replace />;
}

// /staff-mobile on a desktop-width screen (a bookmark, history, or a window
// resized wider) goes to Control Center rather than drawing the phone shell
// across a desktop. On a phone it renders Staff Home exactly as before.
function StaffMobileRoute() {
  const isMobile = useIsMobile();
  return isMobile ? <StaffHome /> : <Navigate to="/quick-navigation" replace />;
}

// The server still grants parents the "parent-checkin" key, so the route key
// alone would let them in. Self check-in was removed from the parent app on
// purpose (docs/PARENT_MODULE_ROADMAP.md), so parents go to their own home.
function ParentCheckInRoute() {
  const { role } = useAuth();
  return role === "parent" ? <Navigate to="/parent-home" replace /> : <ParentCheckIn />;
}

