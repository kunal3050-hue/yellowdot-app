/**
 * policyAcceptanceService.js — who agreed to which Privacy Policy / Terms version.
 *
 * Stored in `policyAcceptances/{uid}`, keyed by Firebase uid rather than on
 * users/{uid}, because parents are resolved from the students collection and
 * often have no users doc at all. One record per person holds the latest
 * acceptance; every acceptance is also appended to `auditLogs` so earlier
 * versions stay provable after a re-acceptance overwrites the record.
 *
 * Consent is asked once per version, not at every sign-in. Bypass roles
 * (developer / super_admin) are platform operators, not users of a school, and
 * are never asked — they must not be locked out of the console by this gate.
 */
const { db } = require("../firebaseAdmin");
const { LEGAL_VERSIONS } = require("../config/legalPolicies");
const { isBypassRole } = require("../config/permissionsBackend");

const COLLECTION = "policyAcceptances";

/**
 * Pure: does this person still need to agree?
 * @param {object|null} record  the stored acceptance, or null
 * @param {string}      role
 * @param {object}      current versions, defaults to LEGAL_VERSIONS
 */
function acceptanceStatus(record, role, current = LEGAL_VERSIONS) {
  const required = !isBypassRole(role) && !(
    record &&
    record.privacyVersion === current.privacy &&
    record.termsVersion   === current.terms
  );
  return {
    required,
    privacyVersion: current.privacy,
    termsVersion:   current.terms,
    acceptedAt:     record?.acceptedAt || null,
  };
}

async function getRecord(uid) {
  const snap = await db.collection(COLLECTION).doc(uid).get();
  return snap.exists ? snap.data() : null;
}

/**
 * Status for /api/auth/me. Never allowed to break sign-in: if the record
 * cannot be read, the user is asked again, which is the safe direction.
 */
async function statusForUser(user) {
  if (isBypassRole(user?.role)) return acceptanceStatus(null, user.role);
  try {
    return acceptanceStatus(await getRecord(user.userId), user.role);
  } catch (err) {
    console.warn(`[policyAcceptance] read failed for ${user?.userId}: ${err.message}`);
    return acceptanceStatus(null, user?.role);
  }
}

/**
 * Validates what the client says it agreed to. Returns an error string, or
 * null when the request names exactly the current versions.
 */
function validateAcceptance(body, current = LEGAL_VERSIONS) {
  if (!body || body.agreed !== true) return "You need to tick the box to agree.";
  if (body.privacyVersion !== current.privacy || body.termsVersion !== current.terms) {
    return "These policies have been updated. Please reload and read the latest version.";
  }
  return null;
}

async function recordAcceptance(user, { ip = "", userAgent = "" } = {}) {
  const now = new Date().toISOString();
  const record = {
    userId:         user.userId,
    email:          user.email || "",
    role:           user.role || "",
    schoolId:       user.schoolId || "",
    privacyVersion: LEGAL_VERSIONS.privacy,
    termsVersion:   LEGAL_VERSIONS.terms,
    // A parent agrees for their child as well as for themselves (DPDP Act s.9).
    onBehalfOfChild: user.role === "parent",
    acceptedAt:     now,
    ip,
    userAgent:      String(userAgent).slice(0, 300),
  };
  await db.collection(COLLECTION).doc(user.userId).set(record);
  try {
    await db.collection("auditLogs").add({
      userId:    user.userId,
      action:    "POLICY_ACCEPTED",
      email:     record.email,
      schoolId:  record.schoolId,
      details:   { privacyVersion: record.privacyVersion, termsVersion: record.termsVersion, onBehalfOfChild: record.onBehalfOfChild },
      ip,
      timestamp: now,
    });
  } catch { /* the acceptance itself is stored; the audit copy is best-effort */ }
  return acceptanceStatus(record, user.role);
}

module.exports = { COLLECTION, acceptanceStatus, statusForUser, validateAcceptance, recordAcceptance };
