/**
 * settingsService.js — Firestore-backed Settings & User management
 * ─────────────────────────────────────────────────────────────────
 * Settings:  one Firestore doc per school and section  →  settings/{section}_{schoolId}
 * Users:     users/{uid}  (Firebase Auth uid as doc ID)
 *
 * NOTE: Full user CRUD is handled by userService.js.
 *       This service provides the legacy Settings panel helpers only.
 */

const { db } = require("../firebaseAdmin");
const { assertEmailNotTaken, _resolveAssignableRole } = require("./userService");

/**
 * Reject a role this API is not allowed to grant.
 *
 * These two writers reach users/{uid} directly and used to pass `role` through
 * untouched — createUser as `data.role || "teacher"`, updateUser as a straight
 * assignment. Every other write path routes role through
 * _resolveAssignableRole, which refuses the platform bypass roles (developer,
 * super_admin) because they grant unscoped cross-tenant access and are meant to
 * be provisioned outside these APIs.
 *
 * Both routes authorize "admin", and PUT takes any userId — so an admin could
 * set their own role to super_admin and have authMiddleware resolve it on the
 * next request. That is a privilege-escalation path, not just an inconsistency.
 *
 * This throws rather than silently downgrading: an admin who asked for a role
 * should be told it was refused, not left believing it was granted.
 */
function _assertAssignableRole(role) {
  if (role === undefined) return undefined;
  const resolved = _resolveAssignableRole(role, null);
  if (resolved) return resolved;

  const err = new Error(
    `Role "${role}" cannot be assigned through this API. ` +
    "Platform roles are provisioned outside staff management.",
  );
  err.code  = "ROLE_NOT_ASSIGNABLE";
  err.field = "role";
  throw err;
}

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

function nowISO() { return new Date().toISOString(); }

// ── Settings ───────────────────────────────────────────────────────

/**
 * The sections /api/settings may read or write. The `settings` collection also
 * holds documents owned by other services (billing, billingAutoRun,
 * cctv_parent, feeRules_<schoolId>, tallyExport_<schoolId>); those have their
 * own guarded routes and must never be reachable from here.
 */
const SECTIONS = Object.freeze([
  "school", "academic", "attendance", "branding", "notifications", "parent",
]);

/** What every signed-in user's topbar needs, and nothing more. */
const IDENTITY_FIELDS = Object.freeze({
  school:   ["name", "logoUrl"],
  branding: ["reportHeader", "logoUrl"],
});

/**
 * Settings used to be one document per section with no school on it
 * (settings/school, settings/branding, ...). Those documents belong to the
 * school this deployment was set up for, so only that school still falls back
 * to them. Every other school starts empty rather than seeing its details.
 */
const LEGACY_SETTINGS_SCHOOL_ID = process.env.SCHOOL_ID || "ydseawoods";

const isSection = section => SECTIONS.includes(section);

const sectionRef = (schoolId, section) =>
  db.collection("settings").doc(`${section}_${schoolId}`);

function _requireSchool(schoolId) {
  if (!schoolId) throw new Error("schoolId is required to read or save settings.");
}

/**
 * Load one school's settings.
 *
 * The legacy document is merged field by field under the school's own one: a
 * save writes only the fields it was given, so the rest must keep coming
 * through until they are saved too.
 *
 * @param {string} schoolId
 * @returns {{ [section: string]: { [key: string]: string } }}
 */
async function getAllSettings(schoolId) {
  _requireSchool(schoolId);
  const read = async ref => {
    const snap = await ref.get();
    return snap.exists ? (snap.data() || {}) : null;
  };

  const out = {};
  await Promise.all(SECTIONS.map(async section => {
    const [own, legacy] = await Promise.all([
      read(sectionRef(schoolId, section)),
      schoolId === LEGACY_SETTINGS_SCHOOL_ID
        ? read(db.collection("settings").doc(section))
        : null,
    ]);
    if (own || legacy) out[section] = { ...legacy, ...own };
  }));
  return out;
}

/** The school's name and logo, for users who cannot open the Settings page. */
async function getIdentitySettings(schoolId) {
  const all = await getAllSettings(schoolId);
  const out = {};
  for (const [section, fields] of Object.entries(IDENTITY_FIELDS)) {
    out[section] = {};
    for (const field of fields) {
      if (all[section]?.[field] !== undefined) out[section][field] = all[section][field];
    }
  }
  return out;
}

/**
 * Save one section of one school's settings (merge/upsert).
 * @param {string} schoolId
 * @param {string} section  one of SECTIONS
 * @param {{ [key: string]: string }} data
 */
async function saveSection(schoolId, section, data) {
  _requireSchool(schoolId);
  if (!isSection(section)) {
    const err = new Error(`Unknown settings section "${section}".`);
    err.code = "UNKNOWN_SECTION";
    throw err;
  }
  await sectionRef(schoolId, section).set(
    { ...data, schoolId, updatedAt: nowISO() },
    { merge: true }
  );
  console.log(`[settings-svc] Saved section '${section}' for ${schoolId}.`);
}

// ── Users ──────────────────────────────────────────────────────────

/** Return all staff users for a given school (no password fields). */
async function getUsers({ schoolId = SCHOOL_ID } = {}) {
  const snap = await db.collection("users").where("schoolId", "==", schoolId).get();
  const users = snap.docs.map(doc => {
    const d = doc.data();
    return {
      userId:    doc.id,
      name:      d.name      || "",
      email:     d.email     || "",
      mobile:    d.mobile    || "",
      role:      d.role      || "teacher",
      centerId:  d.centerId  || d.center || "",
      center:    d.centerId  || d.center || "",
      status:    d.status    || "active",
      photoUrl:  d.photoUrl  || "",
      schoolId:  d.schoolId  || schoolId,
    };
  });
  // Sort by name in JS (avoids composite index)
  users.sort((a, b) => a.name.localeCompare(b.name));
  return users;
}

/**
 * Update role and/or status for a user.
 * @param {string} userId  — Firebase Auth uid (Firestore doc ID)
 * @param {{ role?: string, status?: string }} updates
 * @param {{ updatedBy?: string }} opts
 */
async function updateUser(userId, updates, { updatedBy = "system" } = {}) {
  const ref  = db.collection("users").doc(userId);
  const snap = await ref.get();
  if (!snap.exists) return null;

  const allowed = { updatedAt: nowISO(), updatedBy };
  if (updates.role   !== undefined) allowed.role   = _assertAssignableRole(updates.role);
  if (updates.status !== undefined) allowed.status = updates.status;

  await ref.update(allowed);
  const updated = await ref.get();
  const d = updated.data();
  return {
    userId:   updated.id,
    name:     d.name     || "",
    email:    d.email    || "",
    role:     d.role     || "teacher",
    centerId: d.centerId || d.center || "",
    center:   d.centerId || d.center || "",
    status:   d.status   || "active",
    photoUrl: d.photoUrl || "",
    schoolId: d.schoolId || SCHOOL_ID,
  };
}

/**
 * Create a new staff user document (invite).
 * The Firebase Auth account must be created separately.
 * @param {{ name, email, role, center, centerId, mobile, schoolId }} data
 * @param {{ actorUserId?: string }} opts
 */
async function createUser(data, { actorUserId = "system" } = {}) {
  const resolvedSchool  = data.schoolId || SCHOOL_ID;
  const resolvedCenter  = data.centerId || data.center || "";

  // Email is normalised here rather than stored as typed. Every other writer
  // of `users` lowercases (userService.create, staffController's invite), and
  // a raw-cased value would both miss the duplicate check below and fail to
  // match authMiddleware's email fallback, which compares against the
  // lowercase address in the token.
  const email = String(data.email || "").toLowerCase().trim();
  await assertEmailNotTaken(email);

  const ref = db.collection("users").doc();
  const doc = {
    userId:    ref.id,
    name:      data.name   || "",
    email,
    mobile:    data.mobile || "",
    role:      _assertAssignableRole(data.role) || "teacher",
    centerId:  resolvedCenter,
    center:    resolvedCenter,
    centers:   resolvedCenter ? [resolvedCenter] : [],
    status:    "active",
    photoUrl:  "",
    schoolId:  resolvedSchool,
    createdAt: nowISO(),
    updatedAt: nowISO(),
    createdBy: actorUserId,
    updatedBy: actorUserId,
  };
  await ref.set(doc);
  return doc;
}

module.exports = {
  SECTIONS, isSection, getAllSettings, getIdentitySettings, saveSection,
  getUsers, updateUser, createUser,
};
