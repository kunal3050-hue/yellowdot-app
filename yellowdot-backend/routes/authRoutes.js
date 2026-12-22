/**
 * authRoutes.js — Firebase-backed authentication endpoints
 * ──────────────────────────────────────────────────────────
 * Login / signup is handled client-side by the Firebase Auth SDK.
 * These routes handle profile lookup and session management.
 *
 * GET  /api/auth/me            — Verify Firebase token, return profile + permissions
 * POST /api/auth/logout        — Write audit log (token revoked client-side)
 * POST /api/auth/select-center — Switch active center (multi-center staff)
 * POST /api/auth/accept-policies — Record agreement to the Privacy Policy + Terms
 */

const express = require("express");
const router  = express.Router();
const { db, auth } = require("../firebaseAdmin");
const { authenticate } = require("../middleware/authMiddleware");
const { ROLE_HOME, ROLE_PERMISSIONS, isBypassRole } = require("../config/permissionsBackend");
const roleSvc = require("../services/roleService");
const { buildSyncUserResponse } = require("../services/authSyncService");
const tenantSvc  = require("../services/tenantService");
const { resolveAll } = require("../platform/features/resolveFeatures");
const { planLocks, withoutLocked } = require("../platform/features/planAccess");
const { buildScope } = require("../platform/scope/resolveScope");
const policySvc  = require("../services/policyAcceptanceService");
const languageSvc = require("../services/languageService");

// ── Tenant feature resolution (PLATFORM ARCHITECTURE §2c.2) ───────────────────
// 60 s in-process cache, matching roleService's cadence, so adding feature
// resolution to /api/auth/me does not add a Firestore read per sign-in.
const _tenantCache = new Map();   // schoolId → { tenant, exp }

async function _loadTenant(schoolId) {
  if (!schoolId) return null;
  const hit = _tenantCache.get(schoolId);
  if (hit && Date.now() < hit.exp) return hit.tenant;

  let tenant = null;
  try {
    // schoolId doubles as tenantId today — see §2c.1 caveat 1.
    tenant = await tenantSvc.getById(schoolId);
  } catch (err) {
    console.warn(`[AUTH /me] tenant lookup failed for '${schoolId}': ${err.message}`);
  }
  _tenantCache.set(schoolId, { tenant, exp: Date.now() + 60_000 });
  return tenant;
}

/**
 * Never allowed to break sign-in. A missing or unreadable tenant resolves to
 * platform defaults, which are seeded to today's values — so the failure mode
 * is "exactly current behaviour", not a locked-out school.
 */
async function resolveFeaturesForUser(user) {
  try {
    return resolveAll(await _loadTenant(user?.schoolId));
  } catch (err) {
    console.warn(`[AUTH /me] feature resolution failed: ${err.message} — using platform defaults`);
    return resolveAll(null);
  }
}

/**
 * What this user's school has not bought. Same failure mode as above: if the
 * tenant cannot be read, nothing is locked. Bypass roles are never limited,
 * matching enforceTenant.
 */
async function planLocksForUser(user) {
  if (isBypassRole(user?.role)) return [];
  return planLocks(await _loadTenant(user?.schoolId));
}

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
// Verifies the Firebase ID token and returns the user's profile + permissions.
// Called immediately after every Firebase Auth sign-in.
router.get("/api/auth/me", authenticate, async (req, res) => {
  try {
    // ── Tenant blocked early return ──────────────────────────────────────
    // This route is exempt from the tenant gate on purpose (see
    // TENANT_GATE_EXEMPT): if the boot call 403s, a suspended school sees a
    // broken app rather than an explanation. attachTenantStatus puts the
    // verdict on req.tenantBlock, so answer 200 with the reason and let the
    // client render it — the same shape profileMissing uses just below, for
    // the same reason.
    if (req.tenantBlock) {
      console.warn(
        `[AUTH /me] Tenant blocked — uid=${req.user.userId} school=${req.user.schoolId}` +
        ` code=${req.tenantBlock.code}`,
      );
      return res.status(200).json({
        user: {
          userId:    req.user.userId,
          email:     req.user.email,
          name:      req.user.name || "",
          photoUrl:  req.user.photoUrl || "",
          role:      req.user.role,
          homeRoute: "/account-blocked",
        },
        permissions: [],
        roleMatrix:  {},
        homeRoute:   "/account-blocked",
        tenantBlocked: {
          code:       req.tenantBlock.code,
          message:    req.tenantBlock.error,
          contact:    req.tenantBlock.contact || null,
          schoolName: req.tenant?.schoolName || "",
        },
      });
    }

    // ── Profile-missing early return ─────────────────────────────────────────
    // authMiddleware sets profileMissing=true when Firebase auth succeeds but
    // no matching Firestore staff doc or parent link was found.
    // Return a structured 200 so the frontend can show a user-friendly message
    // instead of a generic 403 "access denied" screen.

    if (req.user.profileMissing || req.user.role === "unknown") {
      console.warn(
        `[AUTH /me] Profile missing — uid=${req.user.userId} email=${req.user.email}` +
        ` — returning profileMissing response`,
      );
      return res.status(200).json({
        user: {
          userId:   req.user.userId,
          email:    req.user.email,
          name:     req.user.name || "",
          photoUrl: req.user.photoUrl || "",
          role:     "unknown",
          homeRoute: "/profile-incomplete",
        },
        permissions:    [],
        roleMatrix:     {},
        homeRoute:      "/profile-incomplete",
        profileMissing: true,
        message: "Your account was authenticated but your profile is not set up yet. Contact your administrator.",
      });
    }

    const { userId, role, name, email, photoUrl, centers, center, student } = req.user;

    // Use permissions resolved by authMiddleware (Firestore-backed with static fallback).
    // req.user.permissions is set by roleSvc.getPermissionsForRole() — do NOT re-derive
    // from the static ROLE_PERMISSIONS map here, as that would discard dynamic roles.
    // Modules outside the school's plan are removed here, so every menu, tile
    // and search result that asks can() hides them without knowing about plans.
    const locks = await planLocksForUser(req.user);
    const { permissions, roleMatrix } = withoutLocked({
      permissions: req.user.permissions || ROLE_PERMISSIONS[role] || [],
      roleMatrix:  req.user.roleMatrix  || {},
    }, locks);
    const homeRoute   = ROLE_HOME[role]      || "/";

    const response = {
      user: {
        userId,
        name,
        email,
        role,
        center:       center || centers?.[0] || "",
        centers:      centers || [],
        activeCenter: center || centers?.[0] || null,
        photoUrl:     photoUrl || "",
        homeRoute,
        ...(role === "parent" && student ? { student } : {}),
      },
      permissions,
      roleMatrix,   // granular { moduleId: { action: bool } } for button-level UI enforcement
      homeRoute,
      requiresCenterSelect: centers?.length > 1 && !center,
      // ── PLATFORM ARCHITECTURE §2c.1 / §2c.2 (Phase 2) ────────────────────
      // Both fields are ADDITIVE. Existing clients ignore them; the frontend
      // prefers `features` over its build-time flags only when present, and
      // the catalogue's defaults are seeded to today's resolved values, so
      // nothing changes for anyone on the day this ships.
      features: await resolveFeaturesForUser(req.user),
      scope:    buildScope(req.user, { isBypass: isBypassRole(role) }),
      planLocks: locks,
      // Whether this person still has to agree to the current Privacy Policy
      // and Terms. ProtectedRoute sends them to /accept-terms while required.
      legal: await policySvc.statusForUser(req.user),
      // Which language to show: { preferred, effective, school: { enabled, default } }.
      // Additive like the fields above; a client that ignores it stays in English.
      language: await languageSvc.statusForUser(req.user),
    };

    return res.json(response);
  } catch (err) {
    console.error("[AUTH /me]", err);
    return res.status(500).json({ error: "Failed to fetch user profile." });
  }
});

// ── POST /api/auth/refresh-permissions ───────────────────────────────────────
// Clears the in-process permission cache for the calling user's role and returns
// a fresh permissions array + roleMatrix. Call this after any server-side role
// change to avoid waiting for the 60-second cache TTL to expire.
router.post("/api/auth/refresh-permissions", authenticate, async (req, res) => {
  try {
    const { role, roleId, schoolId } = req.user;

    // Drop cached entries so the next fetch goes straight to Firestore / static baseline.
    roleSvc.invalidateCache(role, schoolId);
    if (roleId && roleId !== role) roleSvc.invalidateCache(roleId, schoolId);

    // Re-resolve with the now-empty cache slots (custom role included).
    const { permissions, roleMatrix } = withoutLocked(
      await roleSvc.getLoginAccess(role, roleId || "", schoolId),
      await planLocksForUser(req.user),
    );
    const homeRoute   = ROLE_HOME[role] || "/";

    return res.json({ success: true, permissions, roleMatrix, homeRoute, role });
  } catch (err) {
    console.error("[AUTH /refresh-permissions]", err);
    return res.status(500).json({ error: "Failed to refresh permissions." });
  }
});

// ── POST /api/auth/logout ─────────────────────────────────────────────────────
// Writes an audit log. Token revocation happens client-side via Firebase Auth.
router.post("/api/auth/logout", authenticate, async (req, res) => {
  try {
    await db.collection("auditLogs").add({
      userId:    req.user.userId,
      action:    "LOGOUT",
      email:     req.user.email || "",
      ip:        req.ip || "",
      timestamp: new Date().toISOString(),
    });
  } catch { /* non-fatal */ }

  return res.json({ success: true });
});

// ── POST /api/auth/select-center ──────────────────────────────────────────────
// Saves the chosen center to the user doc and returns the updated profile.
router.post("/api/auth/select-center", authenticate, async (req, res) => {
  try {
    const { centerId } = req.body;
    if (!centerId) {
      return res.status(400).json({ error: "centerId is required." });
    }

    // Persist to Firestore
    await db.collection("users").doc(req.user.userId).update({
      center: centerId,
    });

    return res.json({ success: true, activeCenter: centerId });
  } catch (err) {
    console.error("[AUTH /select-center]", err);
    return res.status(500).json({ error: "Failed to switch center." });
  }
});

// ── POST /api/auth/accept-policies ───────────────────────────────────────────
// Records that the signed-in person agreed to the current Privacy Policy and
// Terms of Use. The body must name the exact versions they were shown, so an
// agreement to text that has since changed is refused instead of recorded.
router.post("/api/auth/accept-policies", authenticate, async (req, res) => {
  try {
    if (req.user.profileMissing || req.user.role === "unknown") {
      return res.status(403).json({ error: "Your profile is not set up yet." });
    }
    const problem = policySvc.validateAcceptance(req.body);
    if (problem) return res.status(409).json({ error: problem });

    const legal = await policySvc.recordAcceptance(req.user, {
      ip: req.ip || "",
      userAgent: req.get("user-agent") || "",
    });
    return res.json({ success: true, legal });
  } catch (err) {
    console.error("[AUTH /accept-policies]", err);
    return res.status(500).json({ error: "Could not save your agreement. Please try again." });
  }
});

// ── POST /api/auth/sync-user ──────────────────────────────────────────────────
// Reflects the server-resolved identity (req.user, built entirely by
// authMiddleware from Firestore/token data) back to the client after sign-in.
// Never reads role/permissions/schoolId/tenantId/center from the request body
// -- buildSyncUserResponse only accepts req.user, so those fields cannot
// influence the response even if a caller supplies them. Staff accounts are
// provisioned only through the admin-gated POST /api/users; parent identity
// is resolved automatically from the students collection by authMiddleware.
// This endpoint creates nothing and cannot elevate privilege.
router.post("/api/auth/sync-user", authenticate, async (req, res) => {
  try {
    return res.json(buildSyncUserResponse(req.user));
  } catch (err) {
    console.error("[AUTH /sync-user]", err);
    return res.status(500).json({ error: "Failed to sync user." });
  }
});

module.exports = router;
