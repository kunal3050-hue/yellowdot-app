import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { isBypassRole } from "../../config/permissions";
import PlanLocked from "../../pages/PlanLocked";

/**
 * ProtectedRoute — wraps any route that requires authentication.
 *
 * Permission evaluation order (immutable):
 *   0. Loading session        → show spinner
 *   1. Not authenticated      → /login
 *   1c. School not active     → /account-blocked
 *   1d. Policies not agreed   → /accept-terms (asked once per policy version)
 *   2. isBypassRole(role)     → GRANT immediately (developer / super_admin never blocked)
 *   3. Multi-center, no seat  → /select-center
 *   3b. Not in the school's plan → say so, in place
 *   4. routeKey + can()=false → /unauthorized
 *   5. All checks pass        → render children
 *
 * Step 2 runs BEFORE center-selection and permission checks so developers
 * are never accidentally redirected anywhere other than their intended page.
 *
 * `feature` is for parent screens, which all share the "dashboard" routeKey
 * and so cannot be told apart by it.
 */
export default function ProtectedRoute({ children, routeKey, feature }) {
  const { isAuthenticated, loading, can, user, role, profileMissing, tenantBlocked, planLocks, policyAcceptanceRequired } = useAuth();
  const location = useLocation();

  // ── 0. Loading ───────────────────────────────────────────────────────
  if (loading) {
    return (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center",
        height: "100vh", background: "var(--yd-bg, #FFFDF7)",
      }}>
        <LoadingDots />
      </div>
    );
  }

  // ── 1. Not authenticated ─────────────────────────────────────────────
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // ── 1b. Authenticated but no Firestore profile ───────────────────────
  // Firebase auth succeeded but no matching staff doc or parent link was
  // found. Show the ProfileIncomplete page instead of a generic 403.
  if (profileMissing && location.pathname !== "/profile-incomplete") {
    return <Navigate to="/profile-incomplete" replace />;
  }

  // ── 1c. The school itself is not active ─────────────────────────────
  // Suspended, cancelled, or past the end of its trial. Checked before the
  // bypass below only for symmetry — the backend never reports a block for
  // super_admin or developer, so they cannot land here anyway.
  if (tenantBlocked && location.pathname !== "/account-blocked") {
    return <Navigate to="/account-blocked" replace />;
  }

  // ── 1d. Privacy Policy / Terms not yet agreed ───────────────────────
  // The server decides (it never asks bypass roles), and asks again only
  // when a policy's version changes. `from` brings them back afterwards.
  if (policyAcceptanceRequired && location.pathname !== "/accept-terms") {
    return <Navigate to="/accept-terms" state={{ from: location }} replace />;
  }

  // ── 1e. Franchise head office ────────────────────────────────────────
  // A login with no school: no school screen is for them, whatever its key.
  // The agreement step is the one shared page, and only while it is owed.
  if (role === "franchise_hq" && !policyAcceptanceRequired) {
    return <Navigate to="/franchise-hq" replace />;
  }

  // ── 2. Bypass roles (developer / super_admin) ────────────────────────
  // These roles NEVER get blocked — skip every remaining check.
  if (isBypassRole(role)) {
    return children;
  }

  // ── 3. Multi-center: user hasn't picked a center yet ─────────────────
  if (
    user?.centers?.length > 1 &&
    !user?.activeCenter &&
    location.pathname !== "/select-center"
  ) {
    return <Navigate to="/select-center" state={{ from: location }} replace />;
  }

  // ── 3b. Outside the school's subscription plan ───────────────────────
  // Before step 4: the server has already removed these keys from
  // `permissions`, and "ask your administrator for access" would be wrong.
  const lock = planLocks?.find(l => l.feature === feature || l.routeKeys.includes(routeKey));
  if (lock) {
    return <PlanLocked lock={lock} />;
  }

  // ── 4. Route-key permission check ────────────────────────────────────
  if (routeKey && !can(routeKey)) {
    return <Navigate to="/unauthorized" state={{ from: location }} replace />;
  }

  // ── 5. Authorized ────────────────────────────────────────────────────
  return children;
}

// ── Bouncing-dots loading indicator ──────────────────────────────────────────
function LoadingDots() {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      {[0, 1, 2].map(i => (
        <span
          key={i}
          style={{
            width: 10, height: 10, borderRadius: "50%",
            background: "var(--yd-yellow, #F4C400)",
            display: "inline-block",
            animation: `yd-bounce 1.2s ease-in-out ${i * 0.2}s infinite`,
          }}
        />
      ))}
      <style>{`
        @keyframes yd-bounce {
          0%, 80%, 100% { transform: scale(0.8); opacity: 0.4; }
          40%            { transform: scale(1.2); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
