/**
 * Privacy Policy / Terms acceptance.
 *
 * Pins the rules that decide who is sent to /accept-terms, and the refusals
 * in POST /api/auth/accept-policies that happen before any Firestore write —
 * so this runs with no emulator.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { acceptanceStatus, validateAcceptance } = require("../services/policyAcceptanceService");
const { LEGAL_VERSIONS } = require("../config/legalPolicies");
const authRoutes = require("../routes/authRoutes");

const CURRENT = { privacy: "2026-12-21", terms: "2026-12-21" };
const okRecord = { privacyVersion: "2026-12-21", termsVersion: "2026-12-21", acceptedAt: "2026-12-21T10:00:00.000Z" };

test("someone who never agreed is asked", () => {
  assert.equal(acceptanceStatus(null, "parent", CURRENT).required, true);
  assert.equal(acceptanceStatus(null, "teacher", CURRENT).required, true);
});

test("someone who agreed to the current versions is not asked again", () => {
  const s = acceptanceStatus(okRecord, "parent", CURRENT);
  assert.equal(s.required, false);
  assert.equal(s.acceptedAt, okRecord.acceptedAt);
});

test("a change to either document asks again", () => {
  assert.equal(acceptanceStatus(okRecord, "parent", { ...CURRENT, privacy: "2027-03-01" }).required, true);
  assert.equal(acceptanceStatus(okRecord, "parent", { ...CURRENT, terms: "2027-03-01" }).required, true);
});

test("platform operators are never gated", () => {
  assert.equal(acceptanceStatus(null, "developer", CURRENT).required, false);
  assert.equal(acceptanceStatus(null, "super_admin", CURRENT).required, false);
});

test("the status reports the versions the client must send back", () => {
  const s = acceptanceStatus(null, "parent", CURRENT);
  assert.equal(s.privacyVersion, CURRENT.privacy);
  assert.equal(s.termsVersion, CURRENT.terms);
  assert.equal(s.acceptedAt, null);
});

test("an unticked box is refused", () => {
  assert.ok(validateAcceptance({ privacyVersion: CURRENT.privacy, termsVersion: CURRENT.terms }, CURRENT));
  assert.ok(validateAcceptance({ agreed: "yes", privacyVersion: CURRENT.privacy, termsVersion: CURRENT.terms }, CURRENT));
  assert.ok(validateAcceptance(undefined, CURRENT));
});

test("agreeing to an older version is refused", () => {
  assert.ok(validateAcceptance({ agreed: true, privacyVersion: "2026-01-01", termsVersion: CURRENT.terms }, CURRENT));
});

test("the current versions with the box ticked are accepted", () => {
  assert.equal(validateAcceptance({ agreed: true, privacyVersion: CURRENT.privacy, termsVersion: CURRENT.terms }, CURRENT), null);
});

test("the configured versions are dated strings", () => {
  assert.match(LEGAL_VERSIONS.privacy, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(LEGAL_VERSIONS.terms, /^\d{4}-\d{2}-\d{2}$/);
});

// ── The route's refusals ──────────────────────────────────────────────────────
function findRouteHandler(router, path, method) {
  const layer = router.stack.find(l => l.route && l.route.path === path && l.route.methods[method]);
  return layer ? layer.route.stack[layer.route.stack.length - 1].handle : null;
}
function res() {
  const r = { statusCode: 200, body: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json   = (b) => { r.body = b; return r; };
  return r;
}
const handler = findRouteHandler(authRoutes, "/api/auth/accept-policies", "post");
const user = { userId: "uid-1", email: "p@example.test", role: "parent", schoolId: "school-1" };

test("POST /api/auth/accept-policies is registered", () => {
  assert.ok(handler);
});

test("the route refuses a stale version with 409 and writes nothing", async () => {
  const r = res();
  await handler({ user, body: { agreed: true, privacyVersion: "2000-01-01", termsVersion: "2000-01-01" }, get: () => "" }, r);
  assert.equal(r.statusCode, 409);
});

test("the route refuses someone with no profile", async () => {
  const r = res();
  await handler({ user: { ...user, role: "unknown", profileMissing: true }, body: { agreed: true }, get: () => "" }, r);
  assert.equal(r.statusCode, 403);
});
