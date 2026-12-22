/**
 * AuthContext.jsx — Yellow Dot unified authentication state (Firebase)
 * ─────────────────────────────────────────────────────────────────────
 * Firebase Auth handles all token lifecycle. onAuthStateChanged drives
 * the loading / authenticated state. After Firebase sign-in the backend
 * /api/auth/me endpoint is called to resolve role, permissions, center.
 *
 * Provides:
 *   currentUser   — full user object (userId, name, email, role, centers, photoUrl, ...)
 *   role          — shortcut: currentUser?.role
 *   permissions   — array of allowed route keys (or ["*"] for super_admin)
 *   isAuthenticated
 *   loading       — true until Firebase first fires onAuthStateChanged
 *
 * Login methods:
 *   loginWithGoogle()         — popup-based Google sign-in
 *   loginWithEmail(email, pw) — email + password sign-in
 *
 * Other actions:
 *   logout(reason?)           — Firebase signOut + audit log
 *   selectCenter(centerId)    — switch active center (multi-center staff)
 *   can(routeKey)             — permission check helper
 *   setDevRole(role)          — developer-only role override for testing
 *   setLanguage(code)         — change my own app language (module 62)
 */

import {
  createContext, useContext, useState, useEffect, useCallback, useRef,
} from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase/firebase";
import authService from "../services/authService";
import languageService from "../services/languageService";
import { applyLanguage } from "../i18n";
import { checkPermission, isBypassRole, getPermissionsForRole } from "../config/permissions";
import { checkCapability, resolveLevel, isCapability } from "../platform/permissions/capabilities.js";

const AuthContext = createContext(null);

const INACTIVITY_MS = 30 * 60 * 1000; // 30 minutes

// ── DEV-ONLY headless test bypass ─────────────────────────────────────────────
// Set localStorage key  yd_test_bypass_role = "developer"  before navigation.
// import.meta.env.DEV is compiled to `false` in production builds (tree-shaken).
// This code path is COMPLETELY absent from any production bundle.
const _DEV_BYPASS_ROLE = import.meta.env.DEV
  ? (typeof window !== "undefined" && window.localStorage.getItem("yd_test_bypass_role")) || null
  : null;
const _DEV_BYPASS_USER = _DEV_BYPASS_ROLE
  ? { uid: "test-dev-user", email: "dev@test.local", name: "Dev Test",
      role: _DEV_BYPASS_ROLE, centers: [], activeCenter: "ydseawoods",
      photoUrl: null, schoolId: "ydseawoods" }
  : null;

export function AuthProvider({ children }) {
  // user = Yellow Dot profile from /api/auth/me (not the raw Firebase user)
  const [user,           setUser]          = useState(null);
  const [permissions,    setPermissions]   = useState([]);
  const [roleMatrix,     setRoleMatrix]    = useState({});  // granular { moduleId: { action: bool } }
  // PLATFORM ARCHITECTURE §2c.1 / §2c.2 — server-resolved, added in Phase 2.
  // `null` means "the server did not send it", which is distinct from "sent
  // and empty": consumers fall back to build-time flags / client-derived scope
  // only in the null case, so an older backend keeps working unchanged.
  const [features,       setFeatures]      = useState(null);
  const [serverScope,    setServerScope]   = useState(null);
  // Modules the school's subscription plan does not include, from the server:
  // [{ feature, label, requiredPlan, routeKeys }]. `permissions` already has
  // them removed; this exists so a direct link can say why.
  const [planLocks,      setPlanLocks]     = useState([]);
  // Privacy Policy / Terms acceptance from the server:
  // { required, privacyVersion, termsVersion, acceptedAt } — or null when
  // the server did not send it (an older backend), which never gates anyone.
  const [legal,          setLegal]         = useState(null);
  // App language from the server: { preferred, effective, school: { enabled, default } },
  // or null when the server did not send it (an older backend) — the app then
  // stays in whatever language this device last used.
  const [language,       setLanguageStatus] = useState(null);
  const [loading,        setLoading]       = useState(true);  // always starts loading (SplashScreen needs true→false)
  const [devRole,        setDevRoleState]  = useState(null);
  const [profileMissing, setProfileMissing] = useState(false);
  // Set when the school itself is suspended/cancelled/past trial, as opposed
  // to anything about this user. /api/auth/me is exempt from the tenant gate
  // precisely so it can report this instead of the app just failing.
  const [tenantBlocked, setTenantBlocked] = useState(null);
  // True when the profile fetch could not reach the backend at all. Distinct
  // from an auth failure: the session may well be fine, we just cannot ask.
  // While this is set, `loading` stays true so the splash remains mounted and
  // shows the failure instead of a logo with nothing behind it.
  const [backendUnreachable, setBackendUnreachable] = useState(false);
  const inactivityTimer = useRef(null);

  // Fetches the Yellow Dot profile and folds it into context state.
  //
  // Declared above the auth listener that calls it, and shared with
  // retryProfile, so the two paths cannot drift — a retry applies exactly the
  // same handling as the first attempt, profile-missing branch included.
  // Takes the server's language answer and shows the app in it.
  const adoptLanguage = useCallback(status => {
    setLanguageStatus(status ?? null);
    if (status?.effective) applyLanguage(status.effective);
  }, []);

  const loadProfile = useCallback(async () => {
    if (!auth.currentUser) {
      // The session disappeared while we were failing. Nothing to fetch; let
      // the normal signed-out path render the login screen.
      setBackendUnreachable(false);
      setLoading(false);
      return;
    }
    try {
          setBackendUnreachable(false);
          // Fetch Yellow Dot profile (role, permissions, center assignments)
          const data = await authService.me();

          // Backend signals profile-missing: Firebase auth passed but no Firestore
          // staff doc or parent email match was found. Surface this state so
          // ProtectedRoute can redirect to the ProfileIncomplete page.
          // The school's account is not active. Checked before profileMissing:
          // a suspended school is the more specific explanation, and showing
          // "ask your administrator to set up your profile" to someone whose
          // whole school is paused would send them down the wrong path.
          if (data.tenantBlocked) {
            console.warn(`[AuthContext] tenantBlocked=${data.tenantBlocked.code} — school account is not active.`);
            setUser(data.user || null);
            setPermissions([]);
            setRoleMatrix({});
            setFeatures(null);
            setServerScope(null);
            setPlanLocks([]);
            setLegal(null);
            setProfileMissing(false);
            setTenantBlocked(data.tenantBlocked);
          } else if (data.profileMissing) {
            console.warn("[AuthContext] profileMissing=true — uid exists in Firebase but no Firestore profile.");
            setUser(data.user || null);
            setPermissions([]);
            setRoleMatrix({});
            setFeatures(null);
            setServerScope(null);
            setPlanLocks([]);
            setLegal(null);
            setProfileMissing(true);
          } else {
            setUser(data.user);
            setPermissions(data.permissions || []);
            setRoleMatrix(data.roleMatrix || {});
            setFeatures(data.features ?? null);
            setServerScope(data.scope ?? null);
            setPlanLocks(data.planLocks ?? []);
            setLegal(data.legal ?? null);
            adoptLanguage(data.language);
            setProfileMissing(false);
            setTenantBlocked(null);
          }
        } catch (err) {
          console.error("[AuthContext] Failed to fetch profile:", err.message);

          // Couldn't reach the server at all — a timeout or a dead connection.
          // This says nothing about whether the session is valid, so leave it
          // alone: signing out here would log people out over a network blip
          // and strand them on a login page that needs the same backend.
          //
          // `loading` deliberately stays true, which keeps the splash mounted
          // and lets it render the unreachable state with a retry. Without
          // this the request simply never settled and the splash sat there
          // forever with nothing on it — the bug this replaces.
          if (authService.isUnreachableError(err)) {
            setBackendUnreachable(true);
            return;
          }

          // The server did answer, and the answer was an error — the session
          // really is unusable, so clear it as before.
          await auth.signOut().catch(() => {});
          setUser(null);
          setPermissions([]);
          setRoleMatrix({});
          setFeatures(null);
          setServerScope(null);
          setPlanLocks([]);
          setLegal(null);
          setProfileMissing(false);
          setTenantBlocked(null);
      }
      setLoading(false);
  }, [adoptLanguage]);

  /**
   * Re-attempt the boot fetch after the backend was unreachable. Exposed on
   * the context so the splash can offer a retry in place, rather than leaving
   * a full page reload as the only way out.
   */
  const retryProfile = useCallback(async () => {
    setLoading(true);
    await loadProfile();
  }, [loadProfile]);

  // ── Firebase auth state listener ────────────────────────────────────────────
  useEffect(() => {
    if (_DEV_BYPASS_ROLE) {
      // DEV bypass: skip Firebase, inject mock user, resolve loading
      setUser(_DEV_BYPASS_USER);
      setPermissions(["*"]);
      setLoading(false);
      return; // no Firebase subscription to clean up
    }
    // loadProfile is useCallback([]) — a stable identity — so naming it as a
    // dependency documents the link without re-subscribing to Firebase.
    const unsubscribe = onAuthStateChanged(auth, async firebaseUser => {
      if (firebaseUser) {
        await loadProfile();
      } else {
        // Firebase user is signed out
        setUser(null);
        setPermissions([]);
        setRoleMatrix({});
        setFeatures(null);
        setServerScope(null);
        setPlanLocks([]);
        setLegal(null);
        setLanguageStatus(null);   // the device keeps showing its last language
        setDevRoleState(null);
        setProfileMissing(false);
        setTenantBlocked(null);
        setBackendUnreachable(false);
        setLoading(false);
      }
    });

    return unsubscribe; // cleanup on unmount
  }, [loadProfile]);

  // ── Permission refresh ─────────────────────────────────────────────────────
  // Flushes the server-side cache and returns a fresh permissions array.
  // Safe to call at any time; updates context state in-place (no logout needed).
  const refreshPermissions = useCallback(async () => {
    try {
      const data = await authService.refreshPermissions();
      if (Array.isArray(data.permissions)) setPermissions(data.permissions);
      if (data.roleMatrix) setRoleMatrix(data.roleMatrix);
      return data.permissions || [];
    } catch (err) {
      console.warn("[AuthContext] refreshPermissions failed:", err.message);
      return permissions;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-refresh stale sessions: if the user is an admin-level role but is
  // missing communications permissions, silently re-fetch once per session.
  // This handles users who were already logged in before the backend update.
  const _refreshedRef = useRef(false);
  const ADMIN_ROLES     = ["admin", "center_owner", "center_admin"];
  const COMMS_KEYS      = ["holidays", "notices", "announcements"];
  const ACADEMICS_KEYS  = ["academics-classes", "academics-batches"];
  useEffect(() => {
    if (loading || !user || _refreshedRef.current) return;
    const role = user?.role;
    const hasWildcard = permissions.includes("*");
    if (hasWildcard) return; // bypass roles never need refresh
    const missingComms     = ADMIN_ROLES.includes(role) && COMMS_KEYS.some(k => !permissions.includes(k));
    const missingAcademics = (ADMIN_ROLES.includes(role) || role === "teacher")
                             && ACADEMICS_KEYS.some(k => !permissions.includes(k));
    if (missingComms || missingAcademics) {
      _refreshedRef.current = true;
      console.log("[AuthContext] Stale permissions detected for", role, "— auto-refreshing…");
      refreshPermissions().then(fresh => {
        console.log("[AuthContext] Refreshed permissions:", fresh);
      });
    }
  }, [loading, user?.role]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Inactivity auto-logout ─────────────────────────────────────────────────
  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    inactivityTimer.current = setTimeout(() => logout("inactivity"), INACTIVITY_MS);
  }, []); // eslint-disable-line

  useEffect(() => {
    if (!user) return;
    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach(e => window.addEventListener(e, resetInactivityTimer));
    resetInactivityTimer();
    return () => {
      events.forEach(e => window.removeEventListener(e, resetInactivityTimer));
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };
  }, [user, resetInactivityTimer]);

  // ════════════════════════════════════════════════════════════════════════
  // LOGIN METHODS
  // ════════════════════════════════════════════════════════════════════════

  /** Google OAuth popup */
  async function loginWithGoogle() {
    const data = await authService.loginWithGoogle();
    setUser(data.user);
    setPermissions(data.permissions || []);
    setRoleMatrix(data.roleMatrix || {});
    setFeatures(data.features ?? null);
    setServerScope(data.scope ?? null);
    setPlanLocks(data.planLocks ?? []);
    setLegal(data.legal ?? null);
    adoptLanguage(data.language);
    return data;
  }

  /** Email + password (staff accounts) */
  async function loginWithEmail(email, password) {
    const data = await authService.loginWithEmail(email, password);
    setUser(data.user);
    setPermissions(data.permissions || []);
    setRoleMatrix(data.roleMatrix || {});
    setFeatures(data.features ?? null);
    setServerScope(data.scope ?? null);
    setPlanLocks(data.planLocks ?? []);
    setLegal(data.legal ?? null);
    adoptLanguage(data.language);
    return data;
  }

  // ── Stub: OTP not yet implemented with Firebase Phone Auth ────────────────
  async function requestOTP() {
    throw new Error("OTP login not available. Please use email or Google sign-in.");
  }
  async function loginWithOTP() {
    throw new Error("OTP login not available. Please use email or Google sign-in.");
  }

  // ════════════════════════════════════════════════════════════════════════
  // LOGOUT
  // ════════════════════════════════════════════════════════════════════════

  async function logout(reason) {
    try {
      await authService.logout();
    } catch { /* no-op */ }

    // State is cleared by the onAuthStateChanged listener (Firebase fires it after signOut)
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    window.location.href = "/login" + (reason === "inactivity" ? "?reason=inactivity" : "");
  }

  // ════════════════════════════════════════════════════════════════════════
  // PRIVACY POLICY / TERMS ACCEPTANCE
  // ════════════════════════════════════════════════════════════════════════

  /** Records agreement to the versions the server asked for; lifts the gate. */
  async function acceptPolicies() {
    const data = await authService.acceptPolicies({
      privacyVersion: legal?.privacyVersion,
      termsVersion:   legal?.termsVersion,
    });
    setLegal(data.legal ?? { ...legal, required: false });
    return data;
  }

  // ════════════════════════════════════════════════════════════════════════
  // APP LANGUAGE (module 62)
  // ════════════════════════════════════════════════════════════════════════

  /** Saves my language on the server, then shows the app in it. Throws on failure. */
  async function setLanguage(code) {
    const status = await languageService.setMine(code);
    adoptLanguage(status);
    return status;
  }

  // ════════════════════════════════════════════════════════════════════════
  // CENTER SELECTION
  // ════════════════════════════════════════════════════════════════════════

  async function selectCenter(centerId) {
    await authService.selectCenter(centerId);
    setUser(prev => prev ? { ...prev, activeCenter: centerId, center: centerId } : prev);
    return { activeCenter: centerId };
  }

  // ════════════════════════════════════════════════════════════════════════
  // PERMISSION CHECK
  // ════════════════════════════════════════════════════════════════════════

  /**
   * Route-level OR capability-level permission check.
   *
   * A capability contains a dot ("attendance.view"); a legacy routeKey does
   * not ("attendance"). The routeKey path below is unchanged — same order,
   * same result for every existing call site. Capability strings are the new
   * form (PLATFORM ARCHITECTURE §2b) and resolve against roleMatrix.
   *
   * Prefer usePermissions() in new code; this overload exists so the two
   * namespaces can coexist while call sites migrate (§12 Phase 11 removes the
   * routeKey path).
   */
  function can(routeKeyOrCapability) {
    const effectiveRole = devRole || user?.role;

    // Capability form — delegate to the shared resolver so level semantics
    // (none/self/team/all, §2c.1) are applied in exactly one place.
    if (isCapability(routeKeyOrCapability)) {
      if (isBypassRole(effectiveRole)) return true;
      return checkCapability(roleMatrix, routeKeyOrCapability);
    }

    // ── Legacy routeKey path — behaviour preserved exactly ──────────────
    if (isBypassRole(effectiveRole)) return true;
    if (devRole) {
      const devPerms = getPermissionsForRole(devRole);
      if (devPerms.includes("*")) return true;
      return devPerms.includes(routeKeyOrCapability);
    }
    return checkPermission(effectiveRole, permissions, routeKeyOrCapability);
  }

  /**
   * Granular action-level permission check.
   * canDo("students", "delete") — true if the current role's matrix has students.delete = true.
   * Bypass roles (developer / super_admin) always return true.
   * Falls back gracefully if roleMatrix is not yet populated (returns true for bypass roles, false otherwise).
   *
   * @param {string} moduleId  — e.g. "students", "fees", "attendance"
   * @param {string} action    — e.g. "view", "create", "edit", "delete", "export", "approve", "mark"
   * @returns {boolean}
   */
  function canDo(moduleId, action) {
    const effectiveRole = devRole || user?.role;
    if (isBypassRole(effectiveRole)) return true;
    // If roleMatrix has _bypass flag (wildcard roles) — allow all
    if (roleMatrix?._bypass) return true;
    // Resolved through the level model rather than Boolean(): identical for
    // the legacy true/false values stored today, but correct once a matrix
    // holds "none"/"self"/"team"/"all" (§2c.1) — Boolean("none") is true,
    // which would silently grant access.
    return checkCapability(roleMatrix, `${moduleId}.${action}`);
  }

  /**
   * Scope level for a capability — "none" | "self" | "team" | "all" (§2c.1).
   * Screens that must render differently for self vs team vs all use this;
   * everything else keeps using the boolean can()/canDo().
   */
  function levelOf(capability) {
    const effectiveRole = devRole || user?.role;
    if (isBypassRole(effectiveRole)) return "all";
    return resolveLevel(roleMatrix, capability);
  }

  // ════════════════════════════════════════════════════════════════════════
  // DEVELOPER ROLE OVERRIDE
  // ════════════════════════════════════════════════════════════════════════

  function setDevRole(role) {
    if (user?.role !== "developer" && user?.role !== "super_admin") return;
    setDevRoleState(role || null);
  }

  const effectiveRole = devRole || user?.role;
  const effectiveUser = user ? { ...user, role: effectiveRole } : null;
  const isDevBypass   = isBypassRole(user?.role);

  const value = {
    // State
    user:            effectiveUser,
    currentUser:     effectiveUser,
    role:            effectiveRole,
    // The signed-in role itself, never a devRole being previewed. Use it for
    // actions the backend checks against the real role (e.g. promoting a
    // release), so previewing "developer" cannot draw a button that 403s.
    realRole:        user?.role ?? null,
    permissions,
    roleMatrix,
    features,      // §2c.2 server-resolved flags, or null if the backend is older
    serverScope,   // §2c.1 hierarchical scope, or null
    planLocks,     // modules outside the school's plan
    legal,         // { required, privacyVersion, termsVersion, acceptedAt } or null
    policyAcceptanceRequired: !!legal?.required,
    acceptPolicies,
    language,      // { preferred, effective, school: { enabled, default } } or null
    setLanguage,
    loading,
    isAuthenticated: !!user,
    profileMissing,
    tenantBlocked,
    backendUnreachable,  // boot fetch could not reach the server; splash shows it
    retryProfile,        // re-attempt that fetch

    // Login
    loginWithGoogle,
    loginWithEmail,
    loginWithOTP,   // stub — kept so existing UI code doesn't crash
    requestOTP,     // stub

    // Session management
    logout,
    selectCenter,
    refreshPermissions,

    // Permission helpers
    can,      // routeKey: can("students") — or capability: can("students.view")
    canDo,    // action-level: canDo("students", "delete")
    levelOf,  // scope level: levelOf("staff_payroll.view") → "none"|"self"|"team"|"all"

    // Dev tools
    setDevRole,
    devRole,
    isDeveloper: isDevBypass,
    isDevBypass,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
