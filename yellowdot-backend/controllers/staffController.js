/**
 * staffController.js — HTTP handlers for the Staff Management module
 * ────────────────────────────────────────────────────────────────────
 * Thin wrappers around staffService — extracted so routes stay declarative.
 *
 * Every handler is shaped like (req, res) and assumes:
 *   • authenticate middleware ran first → req.user is populated
 *   • staffOnly + authorizeRoute ran → role-level access already enforced
 *
 * Tenant context (schoolId, tenantId, centerId, actorUserId) is read from req.user.
 */

const staffSvc    = require("../services/staffService");
const timelineSvc = require("../services/employeeTimelineService");
const { auth, db } = require("../firebaseAdmin");
const { checkTenantAccess } = require("../middleware/tenantRecordAccess");
const { _resolveAssignableRole, ASSIGNABLE_ROLES, assertEmailNotTaken } = require("../services/userService");
const roleSvc = require("../services/roleService");
const { BYPASS_ROLES, isBypassRole } = require("../config/permissionsBackend");
const overviewSvc = require("../services/staffOverviewService");
const developmentSvc = require("../services/staffDevelopmentOverviewService");
const { planLocks } = require("../platform/features/planAccess");

function _ctx(req) {
  return {
    schoolId:    req.user?.schoolId || process.env.SCHOOL_ID || "yd-main",
    tenantId:    req.user?.schoolId || process.env.SCHOOL_ID || "yd-main", // tenantId === schoolId
    centerId:    req.query?.centerId || req.user?.centerId || "",
    actorUserId: req.user?.userId   || "system",
  };
}

/** key => may the caller open the page behind it: their permissions, and the school's plan. */
function _may(req) {
  const bypass = isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
  const perms  = req.user.permissions || [];
  const locked = new Set(bypass ? [] : planLocks(req.tenant).flatMap(l => l.routeKeys));
  return key => bypass || (!locked.has(key) && (perms.includes("*") || perms.includes(key)));
}

function _err(res, route, err) {
  let code = 500;
  if (err.code === "VALIDATION") code = 400;
  if (err.code === "DUPLICATE")  code = 409;
  console.error(`[${route}]`, err.message);
  res.status(code).json({ success: false, error: err.message || "Server error.", field: err.field });
}

// ── Who may hand out which role ───────────────────────────────────
//
// Employees opens with one key, "staff-management", which centre admins hold
// too. Without this, anyone holding it could give themselves the owner's role,
// or take an owner's login over with an invite link. Only the owner tier may
// give, change or act on the login of someone in the owner tier.
const OWNER_TIER = new Set(["admin", "center_owner"]);
const OWNER_ONLY = "Only the centre owner can do this for an owner or principal.";
const _isOwnerTier = req => isBypassRole(req.user?.role) || OWNER_TIER.has(req.user?.role);

async function _isSenior(roleId, schoolId) {
  if (!roleId) return false;
  if (OWNER_TIER.has(roleId) || BYPASS_ROLES.has(roleId)) return true;
  const r = await roleSvc.resolveAssignable(roleId, schoolId);
  return OWNER_TIER.has(r?.baseRole);
}

/** Route guard for every write on an employee. Runs after canManage. */
async function guardOwnerTier(req, res, next) {
  try {
    if (_isOwnerTier(req)) return next();
    const refuse = () => res.status(403).json({ success: false, error: OWNER_ONLY });
    const { schoolId } = _ctx(req);
    const asked = typeof req.body?.role === "string" ? req.body.role.trim() : undefined;
    if (!req.params.staffId) return (await _isSenior(asked, schoolId)) ? refuse() : next();

    const staff = await staffSvc.getOne(req.params.staffId);
    if (!staff || !checkTenantAccess(req, staff).allowed) return next();   // the handler answers 404
    // Editing anything but the role is ordinary HR work.
    const editing = req.method === "PUT";
    if (editing && (asked === undefined || asked === (staff.role || ""))) return next();
    if (editing && await _isSenior(asked, schoolId)) return refuse();
    const login = staff.linkedUserId ? (await db.collection("users").doc(staff.linkedUserId).get()).data() : null;
    if (await _isSenior(staff.role, schoolId) || await _isSenior(login?.role, schoolId)) return refuse();
    next();
  } catch (err) {
    _err(res, "staff role guard", err);
  }
}

/** The same rule for writes made straight on a login (/api/users). */
async function guardOwnerLogin(req, res, next) {
  try {
    if (_isOwnerTier(req)) return next();
    const refuse = () => res.status(403).json({ success: false, error: OWNER_ONLY });
    const { schoolId } = _ctx(req);
    if (await _isSenior(req.body?.role, schoolId)) return refuse();
    if (!req.params.userId) return next();
    const login = (await db.collection("users").doc(req.params.userId).get()).data();
    if (!login || !checkTenantAccess(req, login).allowed) return next();   // the handler answers 404
    return (await _isSenior(login.role, schoolId)) ? refuse() : next();
  } catch (err) {
    _err(res, "login role guard", err);
  }
}

// ── List + counts ─────────────────────────────────────────────────

async function list(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const {
      centerId, departmentId, designationId,
      employmentStatus, employmentType, active, search,
    } = req.query;

    const staff = await staffSvc.getAll({
      schoolId,
      centerId,
      departmentId,
      designationId,
      employmentStatus,
      employmentType,
      active,
      search,
    });
    res.json({ success: true, staff, total: staff.length });
  } catch (err) {
    _err(res, "GET /api/staff", err);
  }
}

async function count(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const total = await staffSvc.count(schoolId);
    res.json({ success: true, total });
  } catch (err) {
    _err(res, "GET /api/staff/count", err);
  }
}

async function dashboard(req, res) {
  try {
    const { schoolId, centerId } = _ctx(req);
    const stats = await staffSvc.dashboardStats({ schoolId, centerId });
    res.json({ success: true, ...stats });
  } catch (err) {
    _err(res, "GET /api/staff/dashboard", err);
  }
}

/**
 * The Staff Overview page. Opened by "staff-dashboard"; each part also needs
 * the page it comes from, and that page's place in the school's plan.
 */
async function overview(req, res) {
  try {
    const { schoolId, centerId } = _ctx(req);
    const may = _may(req);
    const data = await overviewSvc.overview({
      schoolId, centerId,
      centres: [req.user.centerId, ...(req.user.centers || [])],
      can: {
        attendance: may("staff-attendance-manage"),
        leave:      may("staff-leave-approve"),
        records:    may("staff-management"),
        checklists: may("staff-checklists-manage"),
        training:   may("staff-training-manage"),
        hiring:     may("staff-hiring"),
      },
    });
    res.json({ success: true, ...data });
  } catch (err) {
    _err(res, "GET /api/staff/overview", err);
  }
}

/**
 * GET /api/staff/development — Training & Reviews, one row per person.
 * Opened by either manager key; the other half is left out if not held.
 */
async function development(req, res) {
  try {
    const may = _may(req);
    const can = { training: may("staff-training-manage"), reviews: may("staff-performance-manage") };
    if (!can.training && !can.reviews) return res.status(403).json({ success: false, error: "You do not have access to this page." });
    res.json({ success: true, ...(await developmentSvc.development({ schoolId: _ctx(req).schoolId, can })) });
  } catch (err) {
    _err(res, "GET /api/staff/development", err);
  }
}

/**
 * Name + calendar day only, for the Birthdays card. Open to any signed-in
 * staff member by design — see staffService.upcomingBirthdays for why this is
 * not folded into the permissioned dashboard read.
 */
async function birthdays(req, res) {
  try {
    const { schoolId, centerId } = _ctx(req);
    const staff = await staffSvc.upcomingBirthdays({ schoolId, centerId });
    res.json({ success: true, staff });
  } catch (err) {
    _err(res, "GET /api/staff/birthdays", err);
  }
}

async function recentActivity(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const events = await timelineSvc.getRecent({ schoolId, limit });
    res.json({ success: true, events });
  } catch (err) {
    _err(res, "GET /api/staff/recent-activity", err);
  }
}

// ── Self ───────────────────────────────────────────────────────────

async function getSelf(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const staff = await staffSvc.getForUser(req.user, schoolId);
    if (!staff) return res.json({ success: true, staff: null });
    res.json({ success: true, staff });
  } catch (err) {
    _err(res, "GET /api/staff/me", err);
  }
}

// ── Single record ─────────────────────────────────────────────────

async function getOne(req, res) {
  try {
    const staff = await staffSvc.getOne(req.params.staffId);
    if (!staff || !checkTenantAccess(req, staff).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }

    // Teachers may only view their own profile via this route.
    const isSelf      = staffSvc.isLinkedTo(staff, req.user);
    const canViewAll  = ["developer","super_admin","admin","center_owner","center_admin"].includes(req.user.role);
    if (!isSelf && !canViewAll) {
      return res.status(403).json({ success: false, error: "You may only view your own profile." });
    }

    res.json({ success: true, staff });
  } catch (err) {
    _err(res, "GET /api/staff/:staffId", err);
  }
}

async function getTimeline(req, res) {
  try {
    const staff = await staffSvc.getOne(req.params.staffId);
    if (!staff || !checkTenantAccess(req, staff).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const events = await timelineSvc.getForStaff(staff.staffId, { limit });
    res.json({ success: true, events });
  } catch (err) {
    _err(res, "GET /api/staff/:staffId/timeline", err);
  }
}

// ── Write ──────────────────────────────────────────────────────────

async function create(req, res) {
  try {
    const { schoolId, tenantId, centerId, actorUserId } = _ctx(req);
    const body = { ...req.body };
    if (!body.centerId) body.centerId = centerId;
    const result = await staffSvc.create(body, { schoolId, tenantId, actorUserId });
    res.status(201).json(result);
  } catch (err) {
    _err(res, "POST /api/staff", err);
  }
}

/**
 * Push an employee's role onto the login it is linked to.
 *
 * Until this existed, users/{uid}.role was written once — by _ensureAuthUser
 * during invite, behind `if (!userSnap.exists)` — and never again. Changing an
 * employee's role afterwards updated the HR record and silently left their
 * actual permissions untouched: the edit saved, the UI showed the new role, and
 * authMiddleware kept resolving the old one.
 *
 * Three cases deliberately do NOT write, because "Employees is master" must not
 * become a way to lose access:
 *
 *   1. The employee has no assignable role. Real data: the super_admin's staff
 *      record carries role "" — staffService.create routed it through
 *      _resolveAssignableRole, which refuses bypass roles, so nothing was
 *      stored. Copying that blank over the login would resolve to the "teacher"
 *      fallback and demote the account on the next save of an unrelated field.
 *   2. The login currently holds a bypass role (developer, super_admin). Those
 *      grant unscoped cross-tenant access and are provisioned outside these
 *      APIs; the HR screen must not be able to take one away any more than it
 *      can grant one.
 *   3. Nothing changed.
 *
 * Only the role is synced. centerId drifts the same way and is the same class
 * of bug, but several staff records carry a centerId that does not match their
 * login's, and writing those through would move people between centers — a
 * visibility change that needs deciding, not inferring.
 */
/**
 * What a login should hold for an employee's role: { role, roleId }. A custom
 * role is stored as its built-in base (role) plus its id (roleId) — see
 * roleService.getLoginAccess. null when the employee's role is not assignable.
 */
async function _loginRoleFor(staff) {
  const target = await roleSvc.resolveAssignable(staff.role, staff.schoolId);
  if (target) return { role: target.baseRole, roleId: target.custom ? target.roleId : "" };
  const builtIn = _resolveAssignableRole(staff.role, null);   // e.g. parent
  return builtIn ? { role: builtIn, roleId: "" } : null;
}

async function _syncLoginRole(staff, actorUserId) {
  if (!staff || !staff.linkedUserId) return;

  const want = await _loginRoleFor(staff);
  if (!want) return;                                  // case 1
  const desired = want.role;

  const ref  = db.collection("users").doc(staff.linkedUserId);
  const snap = await ref.get();
  if (!snap.exists) return;

  const current   = snap.data().role || "";
  const currentId = snap.data().roleId || "";
  if (BYPASS_ROLES.has(current)) return;              // case 2
  if (current === desired && currentId === want.roleId) return;   // case 3

  const nowISO = new Date().toISOString();
  await ref.update({ role: desired, roleId: want.roleId, updatedAt: nowISO, updatedBy: actorUserId });
  console.log(
    `[staff] role sync — login ${staff.linkedUserId}: ${current || "(none)"}${currentId ? `/${currentId}` : ""}` +
    ` -> ${desired}${want.roleId ? `/${want.roleId}` : ""} (staff ${staff.staffId})`,
  );

  // Mirrors too. When someone with a password account signs in with Google,
  // authMiddleware writes users/{googleUid} as a mirror of their profile
  // (marked aliasOf) because firestore.rules resolves a role from the caller's
  // own UID and cannot follow a pointer. Those mirrors carry a role of their
  // own, so leaving them behind here would mean the same person resolving to
  // the old role through one sign-in method and the new one through the other.
  const mirrors = await db.collection("users")
    .where("aliasOf", "==", staff.linkedUserId)
    .get();

  for (const m of mirrors.docs) {
    const mRole = m.data().role || "";
    if (BYPASS_ROLES.has(mRole)) continue;
    if (mRole === desired && (m.data().roleId || "") === want.roleId) continue;
    await m.ref.update({ role: desired, roleId: want.roleId, updatedAt: nowISO, updatedBy: actorUserId });
    console.log(`[staff] role sync — mirror ${m.id}: ${mRole || "(none)"} -> ${desired}`);
  }
}

async function update(req, res) {
  try {
    const existing = await staffSvc.getOne(req.params.staffId);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    const { actorUserId } = _ctx(req);
    const result = await staffSvc.update(req.params.staffId, req.body, { actorUserId });
    if (!result) return res.status(404).json({ success: false, error: "Staff member not found." });

    // staffSvc.update returns { success, message } rather than the record, so
    // re-read it. That also gets the role as actually stored — staffService
    // routes it through _resolveAssignableRole on write, so what was requested
    // and what was kept are not always the same thing.
    //
    // Awaited, not fire-and-forget: a role change that silently fails to reach
    // the login is the bug this closes, so a failure here must surface.
    const saved = await staffSvc.getOne(req.params.staffId);
    await _syncLoginRole(saved, actorUserId);

    res.json(result);
  } catch (err) {
    _err(res, "PUT /api/staff/:staffId", err);
  }
}

async function remove(req, res) {
  try {
    const existing = await staffSvc.getOne(req.params.staffId);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    const { actorUserId } = _ctx(req);
    const ok = await staffSvc.remove(req.params.staffId, { actorUserId });
    if (!ok) return res.status(404).json({ success: false, error: "Staff member not found." });
    res.json({ success: true, message: "Staff deleted successfully." });
  } catch (err) {
    _err(res, "DELETE /api/staff/:staffId", err);
  }
}

// ── Login account linkage ─────────────────────────────────────────
//
// Flow:
//   1. Invite     → creates Firebase Auth user (if absent), creates matching
//                   users/{uid} Firestore doc, generates a password-reset link
//                   the front-end emails out, sets loginStatus=invitation_sent.
//   2. Link       → attach an existing Firebase UID to this staff record
//                   (e.g. the user already signed in via Google).
//   3. Unlink     → detach the UID. Auth account is left untouched so the
//                   user can keep signing in elsewhere; only the staff record
//                   loses the link.
//   4. Disable    → flip Auth account's disabled flag → blocks sign-in.
//   5. Enable     → reverse of disable.

async function _ensureAuthUser({ email, displayName, schoolId, role, roleId = "", centerId, actorUserId }) {
  let userRecord = null;
  try {
    userRecord = await auth.getUserByEmail(email);
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      userRecord = await auth.createUser({
        email,
        displayName,
        emailVerified: false,
        disabled: false,
      });
    } else {
      throw e;
    }
  }

  // Ensure a matching users/{uid} Firestore doc exists so the
  // authMiddleware can resolve role + schoolId on first login.
  const userRef  = db.collection("users").doc(userRecord.uid);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    await assertEmailNotTaken(email, { excludeUserId: userRecord.uid });
    await userRef.set({
      userId:    userRecord.uid,
      name:      displayName,
      email:     email.toLowerCase(),
      role:      role || "teacher",
      roleId,
      schoolId,
      centerId:  centerId || "",
      center:    centerId || "",
      centers:   centerId ? [centerId] : [],
      status:    "active",
      photoUrl:  "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
  }

  return userRecord;
}

async function invite(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = _ctx(req);
    const staff = await staffSvc.getOne(req.params.staffId);
    if (!staff || !checkTenantAccess(req, staff).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    if (!staff.email) return res.status(400).json({ success: false, error: "Set the employee's email before sending an invite." });

    // An email that already has a login is linked to it, so it must pass the
    // same checks as Link user (same school, staff, not someone else's).
    try {
      const existingAuth = await auth.getUserByEmail(staff.email);
      if ((await db.collection("users").doc(existingAuth.uid).get()).exists) {
        const refusal = await _linkRefusal(staff, existingAuth.uid, req);
        if (refusal) return res.status(refusal.status).json({ success: false, error: refusal.error });
      }
    } catch (e) {
      if (e.code !== "auth/user-not-found") throw e;
    }

    const want = (await _loginRoleFor(staff)) || { role: "teacher", roleId: "" };
    const userRecord = await _ensureAuthUser({
      email:       staff.email,
      displayName: staff.displayName,
      schoolId,
      role:        want.role,
      roleId:      want.roleId,
      centerId:    staff.centerId || centerId,
      actorUserId,
    });

    // Best-effort password reset link — the front-end (or an email service)
    // delivers it. We never expose Firebase auth tokens to the client other
    // than via this link.
    let resetLink = "";
    try {
      resetLink = await auth.generatePasswordResetLink(staff.email);
    } catch (linkErr) {
      console.warn("[POST /api/staff/:id/invite] reset-link failed:", linkErr.message);
    }

    const updated = await staffSvc.setLoginLink(staff.staffId, {
      linkedUserId: userRecord.uid,
      loginStatus:  "invitation_sent",
      email:        staff.email,
      invitedAt:    new Date().toISOString(),
      actorUserId,
    });

    res.json({ success: true, staff: updated, resetLink, uid: userRecord.uid });
  } catch (err) {
    _err(res, "POST /api/staff/:id/invite", err);
  }
}

// ── Which logins an employee may be linked to ─────────────────────
//
// Link user used to accept any Firebase uid at all: a login from another
// school, a parent, a super_admin, a Google mirror, or one already linked to
// a different employee. Each of those hands the wrong person's self-service
// data (payslips, reviews, leave) to someone, or lets the Employees role
// sync rewrite the wrong login's role. These rules are the ones
// scripts/lib/staffLoginLinks.js applies in bulk.

async function _linkedStaffIds(uid) {
  const q = await db.collection("staff").where("linkedUserId", "==", uid).get();
  return q.docs.filter(d => !d.data().deletedAt).map(d => d.id);
}

/** null when uid may be linked to staff, else { status, error }. */
async function _linkRefusal(staff, uid, req) {
  const snap = await db.collection("users").doc(uid).get();
  const login = snap.exists ? snap.data() : null;
  // Another school's login is reported exactly like a missing one.
  if (!login || (login.schoolId || "") !== (staff.schoolId || "")) {
    return { status: 404, error: "No login with that id in this school." };
  }
  if (login.aliasOf) {
    return { status: 400, error: "That is a Google sign-in copy of another login. Link the original login instead." };
  }
  if (login.role === "parent") return { status: 400, error: "That login belongs to a parent." };
  if (BYPASS_ROLES.has(login.role)) {
    return { status: 400, error: "Platform logins (developer / super admin) cannot be linked from here." };
  }
  if (OWNER_TIER.has(login.role) && !_isOwnerTier(req)) return { status: 403, error: OWNER_ONLY };
  const others = (await _linkedStaffIds(uid)).filter(id => id !== staff.staffId);
  if (others.length) return { status: 409, error: "That login is already linked to another employee." };
  return null;
}

async function linkableLogins(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const [usersSnap, staffSnap] = await Promise.all([
      db.collection("users").where("schoolId", "==", schoolId).get(),
      db.collection("staff").where("schoolId", "==", schoolId).get(),
    ]);
    const taken = new Set(staffSnap.docs.filter(d => !d.data().deletedAt)
      .map(d => d.data().linkedUserId).filter(Boolean));
    const logins = usersSnap.docs
      .map(d => ({ uid: d.id, ...d.data() }))
      .filter(u => !u.aliasOf && u.role !== "parent" && !BYPASS_ROLES.has(u.role) && !taken.has(u.uid))
      .map(u => ({ uid: u.uid, name: u.name || "", email: u.email || "", role: u.role || "", status: u.status || "" }))
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
    res.json({ success: true, logins });
  } catch (err) {
    _err(res, "GET /api/staff/linkable-logins", err);
  }
}

// ── Roles an employee can be given ────────────────────────────────
//
// The Employee form's Role was a free-text box; anything that was not an
// exact role id was silently stored as "". This feeds a picker instead.
// GET /api/roles is admin-only, but anyone who manages employees needs the
// list, so it is served here under the same key as the rest of Employees.
// Names come from the school's role documents (so a renamed role reads as
// renamed); the set is what staffService will actually store. Custom roles
// are not assignable yet.
const ROLE_FALLBACK_NAMES = {
  admin: "Principal", center_owner: "Centre Owner", center_admin: "Centre Admin",
  teacher: "Teacher", accountant: "Accountant", reception: "Reception",
};
async function assignableRoles(req, res) {
  try {
    const { schoolId } = _ctx(req);
    const docs = await roleSvc.getAll(schoolId).catch(() => []);
    const byId = new Map(docs.map(d => [d.roleId, d]));
    const nameOf = id => byId.get(id)?.name || ROLE_FALLBACK_NAMES[id] || id;
    const builtIn = ASSIGNABLE_ROLES
      .filter(id => id !== "parent")
      .filter(id => byId.get(id)?.isActive !== false)
      .map(id => ({ id, name: nameOf(id), custom: false }));
    // Custom roles need a base role to be assignable (roleService.resolveAssignable).
    const custom = docs
      .filter(d => !d.isSystem && d.isActive !== false && roleSvc.BASE_ROLES.includes(d.baseRole))
      .map(d => ({ id: d.roleId, name: d.name || d.roleId, custom: true, baseRole: d.baseRole, baseName: nameOf(d.baseRole) }));
    // Same order as the Roles & Permissions list: built-in by name, then custom.
    const byName = (x, y) => x.name.localeCompare(y.name);
    const mayGive = r => _isOwnerTier(req) || !OWNER_TIER.has(r.baseRole || r.id);
    const roles = [...builtIn.sort(byName), ...custom.sort(byName)].filter(mayGive);
    res.json({ success: true, roles });
  } catch (err) {
    _err(res, "GET /api/staff/assignable-roles", err);
  }
}

async function linkUser(req, res) {
  try {
    const existing = await staffSvc.getOne(req.params.staffId);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    const { actorUserId } = _ctx(req);
    const { uid } = req.body || {};
    if (!uid) return res.status(400).json({ success: false, error: "uid is required." });

    const refusal = await _linkRefusal(existing, uid, req);
    if (refusal) return res.status(refusal.status).json({ success: false, error: refusal.error });

    let userRecord;
    try { userRecord = await auth.getUser(uid); }
    catch { return res.status(404).json({ success: false, error: "That login has no sign-in account." }); }

    let updated = await staffSvc.setLoginLink(req.params.staffId, {
      linkedUserId: uid,
      loginStatus:  userRecord.disabled ? "disabled" : "active",
      email:        userRecord.email || "",
      actorUserId,
    });
    if (!updated) return res.status(404).json({ success: false, error: "Staff member not found." });

    // An employee with no role takes the login's, so the Employees page shows
    // what the person can actually open. A role that is already set is left
    // alone: changing either side is a decision for whoever edits the employee.
    if (!existing.role) {
      const login = (await db.collection("users").doc(uid).get()).data() || {};
      const loginRole = login.roleId || login.role || "";
      if (loginRole) {
        await staffSvc.update(existing.staffId, { role: loginRole }, { actorUserId });
        updated = await staffSvc.getOne(existing.staffId);
      }
    }
    res.json({ success: true, staff: updated });
  } catch (err) {
    _err(res, "POST /api/staff/:id/link-user", err);
  }
}

async function unlinkUser(req, res) {
  try {
    const existing = await staffSvc.getOne(req.params.staffId);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    const { actorUserId } = _ctx(req);
    const updated = await staffSvc.setLoginLink(req.params.staffId, {
      linkedUserId: "",
      loginStatus:  "not_linked",
      actorUserId,
    });
    if (!updated) return res.status(404).json({ success: false, error: "Staff member not found." });
    res.json({ success: true, staff: updated });
  } catch (err) {
    _err(res, "POST /api/staff/:id/unlink-user", err);
  }
}

async function setUserDisabled(req, res) {
  try {
    const { actorUserId } = _ctx(req);
    const { disabled } = req.body || {};
    const staff = await staffSvc.getOne(req.params.staffId);
    if (!staff || !checkTenantAccess(req, staff).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    if (!staff.linkedUserId) return res.status(400).json({ success: false, error: "Employee has no linked login account." });

    await auth.updateUser(staff.linkedUserId, { disabled: Boolean(disabled) });

    const updated = await staffSvc.setLoginLink(staff.staffId, {
      loginStatus: disabled ? "disabled" : "active",
      actorUserId,
    });
    res.json({ success: true, staff: updated });
  } catch (err) {
    _err(res, "POST /api/staff/:id/disable-user", err);
  }
}

async function restoreStaff(req, res) {
  try {
    const existing = await staffSvc.getOne(req.params.staffId);
    if (!existing || !checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, error: "Staff member not found." });
    }
    const { actorUserId } = _ctx(req);
    const ok = await staffSvc.restore(req.params.staffId, { actorUserId });
    if (!ok) return res.status(404).json({ success: false, error: "Staff member not found." });
    res.json({ success: true, message: "Staff restored." });
  } catch (err) {
    _err(res, "POST /api/staff/:id/restore", err);
  }
}

module.exports = {
  list, count, dashboard, overview, development, recentActivity, birthdays,
  getSelf, getOne, getTimeline,
  create, update, remove,
  invite, linkUser, unlinkUser, setUserDisabled, linkableLogins, assignableRoles,
  restore: restoreStaff,
  _syncLoginRole, guardOwnerTier, guardOwnerLogin,
};
