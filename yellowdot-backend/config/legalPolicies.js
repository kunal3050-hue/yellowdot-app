/**
 * legalPolicies.js — the current versions of the Privacy Policy and Terms of Use.
 *
 * Bump a version whenever that document's text changes in a way users should
 * see. Everyone whose recorded acceptance is older is asked to agree again at
 * their next sign-in (see policyAcceptanceService).
 *
 * KEEP IN STEP WITH the frontend copy:
 *   yellowdot-frontend/src/pages/legal/legalContent.js → LEGAL_VERSIONS
 * The frontend shows those dates on the pages; this file is what decides
 * whether a user is asked. If they differ, people agree to a version string
 * that does not match the text they read.
 */
const LEGAL_VERSIONS = Object.freeze({
  privacy: "2026-12-21",
  terms:   "2026-12-21",
});

module.exports = { LEGAL_VERSIONS };
