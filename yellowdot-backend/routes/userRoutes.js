/**
 * userRoutes.js — Staff user management REST API
 * ─────────────────────────────────────────────────
 * All routes require a valid Firebase ID token.
 * Mutations (POST/PUT/DELETE) require admin or higher.
 *
 * GET    /api/users                        List users (schoolId-scoped)
 * GET    /api/users/:userId                Get single user
 * POST   /api/users                        Create user (creates Firebase Auth + Firestore doc)
 * PUT    /api/users/:userId                Update user fields
 * DELETE /api/users/:userId                Soft-deactivate (status → "inactive")
 * POST   /api/users/:userId/reactivate     Re-activate a deactivated user
 * POST   /api/users/:userId/reset-password Send password-reset email
 */

const express  = require("express");
const crypto   = require("crypto");
const router   = express.Router();
const svc      = require("../services/userService");
const { isDemoSchool, DEMO_REASON } = require("../services/demoSchool");
const { auth } = require("../firebaseAdmin");
const { authenticate, authorize, staffOnly } = require("../middleware/authMiddleware");
const { guardOwnerLogin } = require("../controllers/staffController");
const { checkTenantAccess } = require("../middleware/tenantRecordAccess");
const accountMail = require("../services/accountMailService");

/**
 * Generate a random temporary password that satisfies Firebase's
 * minimum-6-character requirement and is memorable enough to share.
 * Format: Adjective + Noun + 4-digit number  (e.g. "Blue-Falcon-4821")
 */
function generateTempPassword() {
  const adj  = ["Blue","Red","Gold","Star","Bright","Bold","Cool","Swift","Sharp","Clear"];
  const noun = ["Falcon","Tiger","Eagle","River","Stone","Cloud","Arrow","Storm","Flash","Light"];
  const num  = String(crypto.randomInt(1000, 9999));
  const a = adj[crypto.randomInt(0, adj.length)];
  const n = noun[crypto.randomInt(0, noun.length)];
  return `${a}-${n}-${num}`;
}

// ── All user routes require a registered staff account ─────────────
// Path-scoped so this guard only runs for /api/users/* — a path-less
// router.use() would 403 EVERY request (incl. parent routes) because the
// router is mounted at the app root via app.use().
router.use("/api/users", authenticate, staffOnly);

// center_owner has the same privilege level as center_admin
const ADMIN_ROLES  = ["admin", "center_admin", "center_owner", "super_admin", "developer"];
const MANAGE_ROLES = ["admin", "center_admin", "center_owner", "super_admin", "developer"];

// ── Friendly Firebase Auth error messages ──────────────────────────
const AUTH_ERR = {
  "auth/invalid-email":          "Invalid email address format.",
  "auth/email-already-exists":   "A user with this email already exists.",
  "auth/invalid-password":       "Password must be at least 6 characters.",
  "auth/operation-not-allowed":  "Email/password sign-in is not enabled in this project.",
  "auth/uid-already-exists":     "A user with this ID already exists.",
  "auth/phone-number-already-exists": "A user with this phone number already exists.",
};

function friendlyAuthError(err) {
  return AUTH_ERR[err.code] || err.message || "Authentication service error.";
}

// ── GET /api/users ─────────────────────────────────────────────────

router.get("/api/users", authorize(...ADMIN_ROLES), async (req, res) => {
  try {
    const { centerId, role, status } = req.query;
    const users = await svc.getAll({
      schoolId: req.user.schoolId,
      centerId,
      role,
      status,
    });
    res.json({ success: true, users });
  } catch (err) {
    console.error("[GET /api/users]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch users." });
  }
});

// ── GET /api/users/:userId ─────────────────────────────────────────

router.get("/api/users/:userId", authorize(...ADMIN_ROLES), async (req, res) => {
  try {
    const user = await svc.getOne(req.params.userId);
    if (!user || !checkTenantAccess(req, user).allowed) return res.status(404).json({ success: false, error: "User not found." });
    res.json({ success: true, user });
  } catch (err) {
    console.error("[GET /api/users/:userId]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch user." });
  }
});

// ── POST /api/users ────────────────────────────────────────────────
//
// Flow:
//   1. Validate required fields (name, email)
//   2. Create Firebase Auth user  → get UID
//      If email already registered in Auth, load their existing UID instead
//   3. Write/upsert Firestore user document with that UID
//   4. Generate password-setup link (non-blocking; logged for now)
//   5. Return the created user record

router.post("/api/users", authorize(...MANAGE_ROLES), guardOwnerLogin, async (req, res) => {
  try {
    const body = req.body || {};
    const {
      name, email, role,
      centers, phone, mobile,
      centerId, center,
    } = body;

    // ── 1. Input validation ──────────────────────────────────────
    const errs = [];
    if (!email || !email.trim())   errs.push("Email address is required.");
    if (!name  || !name.trim())    errs.push("Full name is required.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.push("Email address format is invalid.");
    }
    if (errs.length) {
      return res.status(400).json({ success: false, error: errs.join(" ") });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName  = name.trim();

    // ── 2. Create / locate Firebase Auth user ───────────────────
    let authUser;
    let isNewAuthUser = false;
    const tempPassword = generateTempPassword();

    try {
      authUser = await auth.createUser({
        email:         cleanEmail,
        displayName:   cleanName,
        password:      tempPassword,   // set a temp password so the account is usable immediately
        emailVerified: false,
      });
      isNewAuthUser = true;
      console.log(`[POST /api/users] Firebase Auth user created: ${cleanEmail} (uid=${authUser.uid})`);
    } catch (authErr) {
      if (authErr.code === "auth/email-already-exists") {
        // Auth account exists — reuse its UID to link/update the Firestore record
        authUser = await auth.getUserByEmail(cleanEmail);
        console.log(`[POST /api/users] Auth user already exists, reusing uid=${authUser.uid} for ${cleanEmail}`);
      } else {
        console.error("[POST /api/users] Firebase Auth error:", authErr.code, authErr.message);
        return res.status(400).json({ success: false, error: friendlyAuthError(authErr) });
      }
    }

    const uid = authUser.uid;

    // ── 3. Resolve center fields ─────────────────────────────────
    const centersArr = Array.isArray(centers) ? centers.filter(Boolean)
                     : typeof centers === "string" && centers.trim()
                       ? centers.split(",").map(s => s.trim()).filter(Boolean)
                       : [];

    const resolvedCenterId = centerId || center || centersArr[0] || "";

    // ── 4. Write Firestore user document ─────────────────────────
    const user = await svc.create(
      {
        uid,
        name:     cleanName,
        email:    cleanEmail,
        role:     role || "teacher",
        centers:  centersArr,
        centerId: resolvedCenterId,
        center:   resolvedCenterId,
        phone:    phone || mobile || "",
        status:   "active",
        schoolId: req.user.schoolId,
      },
      req.user.userId
    );

    // ── 5. No password-reset link is generated here ──────────────────────
    //
    // This endpoint used to generate one, write it to the log in full, and
    // then use it for nothing but a `passwordResetSent` boolean that no caller
    // ever read. The URL carries a single-use oobCode: whoever reads it can
    // set this account's password and sign in as its owner. The backend runs
    // as a container, so "the log" is `docker logs` on the VPS — retained,
    // greppable, and readable by anyone with shell there.
    //
    // Nothing needed the link. Onboarding here is the temporary password
    // returned below, which the admin shares with the person deliberately.
    // The account can also be given a setup link afterwards, by mail, via
    // POST /api/users/:userId/reset-password.

    res.status(201).json({
      success: true,
      user,
      // Return setup info only for newly created auth accounts
      ...(isNewAuthUser && {
        tempPassword,
        note: `Temporary password set. Share it with ${cleanName} and ask them to reset it on first login.`,
      }),
    });

  } catch (err) {
    console.error("[POST /api/users]", err.message);
    const msg = AUTH_ERR[err.code] || err.message || "Failed to create user.";
    const status = err.code === "DUPLICATE" ? 409 : err.code?.startsWith("auth/") ? 400 : 500;
    res.status(status).json({ success: false, error: msg });
  }
});

// ── PUT /api/users/:userId ─────────────────────────────────────────

router.put("/api/users/:userId", authorize(...ADMIN_ROLES), guardOwnerLogin, async (req, res) => {
  try {
    const existing = await svc.getOne(req.params.userId);
    if (!existing || !checkTenantAccess(req, existing).allowed) return res.status(404).json({ success: false, error: "User not found." });
    const body    = req.body || {};
    // Normalise mobile → phone before passing to service
    if (body.mobile !== undefined && body.phone === undefined) {
      body.phone = body.mobile;
    }
    const user = await svc.update(req.params.userId, body, req.user.userId);
    if (!user) return res.status(404).json({ success: false, error: "User not found." });
    res.json({ success: true, user });
  } catch (err) {
    console.error("[PUT /api/users/:userId]", err.message);
    res.status(500).json({ success: false, error: err.message || "Failed to update user." });
  }
});

// ── DELETE /api/users/:userId  (soft delete) ──────────────────────

router.delete("/api/users/:userId", authorize(...MANAGE_ROLES), guardOwnerLogin, async (req, res) => {
  try {
    if (req.params.userId === req.user.userId) {
      return res.status(400).json({ success: false, error: "You cannot deactivate your own account." });
    }
    const existing = await svc.getOne(req.params.userId);
    if (!existing || !checkTenantAccess(req, existing).allowed) return res.status(404).json({ success: false, error: "User not found." });
    const user = await svc.deactivate(req.params.userId, req.user.userId);
    if (!user) return res.status(404).json({ success: false, error: "User not found." });
    res.json({ success: true, message: "User deactivated.", user });
  } catch (err) {
    console.error("[DELETE /api/users/:userId]", err.message);
    res.status(500).json({ success: false, error: "Failed to deactivate user." });
  }
});

// ── POST /api/users/:userId/reactivate ────────────────────────────

router.post("/api/users/:userId/reactivate", authorize(...MANAGE_ROLES), guardOwnerLogin, async (req, res) => {
  try {
    const existing = await svc.getOne(req.params.userId);
    if (!existing || !checkTenantAccess(req, existing).allowed) return res.status(404).json({ success: false, error: "User not found." });
    const user = await svc.update(req.params.userId, { status: "active" }, req.user.userId);
    if (!user) return res.status(404).json({ success: false, error: "User not found." });
    res.json({ success: true, message: "User reactivated.", user });
  } catch (err) {
    console.error("[POST /api/users/:userId/reactivate]", err.message);
    res.status(500).json({ success: false, error: "Failed to reactivate user." });
  }
});

// ── POST /api/users/:userId/reset-password ────────────────────────
//
// Mails the user a link that lets them set their own password.
//
// This used to generate the link, write it to the log in full, and tell the
// caller "Link logged server-side" — so the only way to use this endpoint was
// to read `docker logs` on the VPS, and the oobCode inside the URL sat there
// afterwards for anyone else who could. The link is a credential: holding it
// is enough to set the account's password and sign in as its owner.
//
// It now goes to the account's own address over SMTP, which is what the old
// `// TODO: send via email service` meant. accountMailService explains why the
// link is not logged, redirected or echoed back in the response.
//
// The three outcomes are reported apart, because an admin needs to know which
// one happened: mailed (200 sent:true), mail is off in this environment
// (200 sent:false with the reason — the request did nothing, which is not an
// error), or the send failed (502). A single "success: true" for all three is
// how an admin ends up waiting for mail that was never going to arrive.

router.post("/api/users/:userId/reset-password", authorize(...ADMIN_ROLES), guardOwnerLogin, async (req, res) => {
  try {
    const user = await svc.getOne(req.params.userId);
    if (!user || !checkTenantAccess(req, user).allowed) return res.status(404).json({ success: false, error: "User not found." });

    if (await isDemoSchool(user.schoolId)) return res.json({ success: true, sent: false, email: user.email, reason: DEMO_REASON, message: DEMO_REASON });

    const email = user.email;
    if (!email) return res.status(400).json({ success: false, error: "User has no email address on record." });

    const resetLink = await auth.generatePasswordResetLink(email);
    const result = await accountMail.sendPasswordSetupLink({
      to:   email,
      name: user.name || "",
      link: resetLink,
    });

    // Never log `resetLink`, and never put it in the response. Both are how it
    // leaked before, and an admin resetting someone else's password has no
    // need to hold that person's credential.
    if (result.sent) {
      console.log(`[POST /api/users/:userId/reset-password] setup link mailed to ${email}`);
      return res.json({ success: true, sent: true, email, message: `Password setup link sent to ${email}.` });
    }

    if (result.skipped) {
      console.warn(`[POST /api/users/:userId/reset-password] not mailed to ${email} — ${result.reason}`);
      return res.json({
        success: true,
        sent:    false,
        email,
        reason:  result.reason,
        message: `No mail was sent: ${result.reason}`,
      });
    }

    console.error(`[POST /api/users/:userId/reset-password] send failed for ${email}: ${result.error}`);
    return res.status(502).json({
      success: false,
      sent:    false,
      email,
      error:   "Could not send the password setup email.",
    });
  } catch (err) {
    console.error("[POST /api/users/:userId/reset-password]", err.message);
    res.status(500).json({ success: false, error: err.message || "Failed to generate password reset link." });
  }
});

module.exports = router;
