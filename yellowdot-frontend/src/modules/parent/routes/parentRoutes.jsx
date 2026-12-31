/**
 * parentRoutes.jsx — Parent Module route table
 *
 * V2 additions:
 *   /parent-journey   — Unified Child Journey timeline (replaces /parent-memories)
 *   /parent-memories  — Redirects to /parent-journey (V1 backwards compat)
 */

import { lazy } from "react";
import { Route, Navigate } from "react-router-dom";
import ProtectedRoute from "../../../components/auth/ProtectedRoute";
import ParentLayout from "../components/ParentLayout";
import SharedView from "../components/SharedView";

const HomeFeed       = lazy(() => import("../pages/HomeFeed"));
const ParentProfile  = lazy(() => import("../pages/ParentProfile"));
const ChildProfile   = lazy(() => import("../pages/ChildProfile"));
const Attendance     = lazy(() => import("../pages/Attendance"));
const ParentJourney  = lazy(() => import("../pages/ParentJourney"));
const DailyCare      = lazy(() => import("../pages/DailyCare"));
const FoodMenu       = lazy(() => import("../pages/FoodMenu"));
const Consumption    = lazy(() => import("../pages/Consumption"));
const NapTracker     = lazy(() => import("../pages/NapTracker"));
const Holidays       = lazy(() => import("../pages/Holidays"));
const Notifications  = lazy(() => import("../pages/Notifications"));
const CareHygiene    = lazy(() => import("../pages/CareHygiene"));
const Medication     = lazy(() => import("../pages/Medication"));
const Chat           = lazy(() => import("../pages/Chat"));
const ParentEvents   = lazy(() => import("../pages/Events"));
const ParentPTM      = lazy(() => import("../pages/PTM"));
const ParentIncidents  = lazy(() => import("../pages/Incidents"));
const PickupApproval   = lazy(() => import("../pages/PickupApproval"));
const LiveView         = lazy(() => import("../pages/LiveView"));
const Fees             = lazy(() => import("../pages/Fees"));
const FeeDocument      = lazy(() => import("../pages/FeeDocument"));
const ParentConsent    = lazy(() => import("../pages/ConsentForms"));
const ParentLessons    = lazy(() => import("../pages/LessonPlans"));
const ParentHomeActs   = lazy(() => import("../pages/HomeActivities"));
const ParentTimetable  = lazy(() => import("../pages/Timetable"));
const ParentTransport  = lazy(() => import("../pages/Transport"));
const ParentExtraHours = lazy(() => import("../pages/ExtraHours"));
const ParentStore      = lazy(() => import("../pages/Store"));
const ParentHealth     = lazy(() => import("../pages/Health"));
const ParentReports    = lazy(() => import("../pages/ProgressReports"));

// Wrap with ParentLayout; guard with ProtectedRoute unless in DEV.
// `feature` names the plan-limited feature a screen belongs to, if any.
function wrap(node, routeKey, feature) {
  return import.meta.env.DEV
    ? <ParentLayout>{node}</ParentLayout>
    : <ProtectedRoute routeKey={routeKey} feature={feature}><ParentLayout>{node}</ParentLayout></ProtectedRoute>;
}

export const parentRoutes = [
  <Route key="parent-home"            path="/parent-home"              element={wrap(<HomeFeed />, "dashboard")} />,
  <Route key="parent-profile"         path="/parent-profile"           element={wrap(<ParentProfile />,  "profile")} />,
  <Route key="parent-child"           path="/parent-child/:studentId"  element={wrap(<ChildProfile />, "profile")} />,
  <Route key="parent-attendance"      path="/parent-attendance"        element={wrap(<SharedView view="attendance"><Attendance /></SharedView>, "dashboard")} />,
  // V2: unified Child Journey timeline
  <Route key="parent-journey"         path="/parent-journey"           element={wrap(<ParentJourney />, "dashboard", "CHILD_JOURNEY")} />,
  // V1 redirect: /parent-memories → /parent-journey
  <Route key="parent-memories"        path="/parent-memories"          element={<Navigate to="/parent-journey" replace />} />,
  <Route key="parent-daily-care"      path="/parent-daily-care"        element={wrap(<DailyCare />, "dashboard")} />,
  <Route key="parent-food-menu"       path="/parent-food-menu"         element={wrap(<SharedView view="foodMenu"><FoodMenu /></SharedView>, "dashboard")} />,
  <Route key="parent-consumption"     path="/parent-consumption"       element={wrap(<Consumption />, "dashboard")} />,
  <Route key="parent-nap"             path="/parent-nap"               element={wrap(<SharedView view="naps"><NapTracker /></SharedView>, "dashboard")} />,
  <Route key="parent-holidays"        path="/parent-holidays"          element={wrap(<Holidays />, "dashboard")} />,
  <Route key="parent-notifications"   path="/parent-notifications"     element={wrap(<Notifications />, "dashboard")} />,
  <Route key="parent-care"            path="/parent-care"              element={wrap(<CareHygiene />, "dashboard")} />,
  <Route key="parent-medication"      path="/parent-medication"        element={wrap(<Medication />, "dashboard")} />,
  <Route key="parent-chat"            path="/parent-chat"              element={wrap(<Chat />, "dashboard", "PARENT_CHAT")} />,
  <Route key="parent-events"          path="/parent-events"            element={wrap(<ParentEvents />, "dashboard", "EVENTS")} />,
  <Route key="parent-ptm"             path="/parent-ptm"               element={wrap(<ParentPTM />, "dashboard", "PTM")} />,
  <Route key="parent-forms"           path="/parent-forms"             element={wrap(<ParentConsent />, "dashboard", "CONSENT_FORMS")} />,
  <Route key="parent-store"           path="/parent-store"             element={wrap(<ParentStore />, "dashboard", "INVENTORY")} />,
  <Route key="parent-health"          path="/parent-health"            element={wrap(<ParentHealth />, "dashboard", "VACCINATION")} />,
  <Route key="parent-timetable"       path="/parent-timetable"         element={wrap(<ParentTimetable />, "dashboard", "TIMETABLE")} />,
  <Route key="parent-transport"       path="/parent-transport"         element={wrap(<ParentTransport />, "dashboard", "TRANSPORT")} />,
  <Route key="parent-home-activities" path="/parent-home-activities"   element={wrap(<ParentHomeActs />, "dashboard", "HOME_ACTIVITIES")} />,
  <Route key="parent-extra-hours"     path="/parent-extra-hours"       element={wrap(<ParentExtraHours />, "dashboard", "EXTRA_HOURS")} />,
  <Route key="parent-lessons"         path="/parent-lessons"           element={wrap(<ParentLessons />, "dashboard", "LESSON_PLANS")} />,
  <Route key="parent-reports"         path="/parent-reports"           element={wrap(<ParentReports />, "dashboard", "ASSESSMENTS")} />,
  <Route key="parent-incidents"       path="/parent-incidents"         element={wrap(<ParentIncidents />, "dashboard")} />,
  <Route key="parent-pickup-approval" path="/parent-pickup-approval"   element={wrap(<PickupApproval />, "dashboard")} />,
  <Route key="parent-live"            path="/parent-live"              element={wrap(<LiveView />,       "dashboard", "CCTV")} />,
  // Fees: what this family owes and what they have paid. Guarded by the same
  // "dashboard" routeKey every other parent screen uses; the real isolation is
  // server-side, where GET /api/parent/billing resolves the child from the
  // parent's own link and ignores any studentId in the query.
  <Route key="parent-fees"            path="/parent-fees"              element={wrap(<Fees />,           "dashboard", "BILLING")} />,
  // One bill or receipt, to read and download. The parent-scoped document
  // routes behind these answer 404 for anything not this family's own child's.
  <Route key="parent-fee-invoice"     path="/parent-fees/invoice/:invoiceId" element={wrap(<FeeDocument kind="invoice" />, "dashboard", "BILLING")} />,
  <Route key="parent-fee-receipt"     path="/parent-fees/receipt/:paymentId" element={wrap(<FeeDocument kind="receipt" />, "dashboard", "BILLING")} />,
];

export default parentRoutes;
