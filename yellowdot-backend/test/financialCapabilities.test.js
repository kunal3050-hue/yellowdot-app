/**
 * The Advanced tab's financial section used to be four hardcoded checkboxes:
 * every role, including parent, rendered "Collect fee payments" ticked, and
 * nothing was stored or enforced. These tests pin the replacement — a reading
 * of the gates that actually guard money.
 *
 * Pure: no Firestore, no credentials.
 */
const test   = require("node:test");
const assert = require("node:assert");

const {
  financialCapabilitiesFor, COLLECT_ROLES, ADMIN_ROLES,
} = require("../services/financialCapabilities");

const byId = (caps, id) => caps.find(c => c.id === id);

test("an accountant may collect, but may not unwind", () => {
  const caps = financialCapabilitiesFor("accountant", ["billing", "families"]);

  assert.equal(byId(caps, "collect").granted, true);
  assert.equal(byId(caps, "invoice").granted, true);
  assert.equal(byId(caps, "reverse").granted, false, "reversal is admin-tier");
  assert.equal(byId(caps, "credit_note").granted, false);
});

test("reception may take money at the desk and nothing more", () => {
  const caps = financialCapabilitiesFor("reception", []);
  assert.equal(byId(caps, "collect").granted, true);
  assert.equal(byId(caps, "invoice").granted, false);
  assert.equal(byId(caps, "reverse").granted, false);
});

test("a parent holds no financial capability at all", () => {
  const caps = financialCapabilitiesFor("parent", ["dashboard", "parent_app"]);
  assert.deepEqual(caps.filter(c => c.granted).map(c => c.id), [],
    "the old UI showed this role collecting fee payments");
});

test("discounts follow the families module permission, not a role list", () => {
  const withFamilies    = byId(financialCapabilitiesFor("teacher", ["families"]), "discounts");
  const withoutFamilies = byId(financialCapabilitiesFor("teacher", ["dashboard"]), "discounts");

  assert.equal(withFamilies.granted, true);
  assert.equal(withoutFamilies.granted, false);
  assert.equal(withFamilies.via, "permission");
});

test("a bypass role holds everything, and says why", () => {
  const caps = financialCapabilitiesFor("super_admin", ["*"]);
  assert.ok(caps.every(c => c.granted));
  assert.match(byId(caps, "reverse").detail, /bypass/i);
});

test("every capability names the endpoint that enforces it", () => {
  for (const cap of financialCapabilitiesFor("admin", ["*"])) {
    assert.match(cap.route, /^(GET|POST|PUT|PATCH|DELETE) \/api\//, `${cap.id} names a real route`);
  }
});

test("the tiers the billing routes use are the ones reported here", () => {
  // billingRoutes imports these same constants; if someone edits a tier there
  // by reintroducing a local copy, this is what notices.
  assert.ok(COLLECT_ROLES.includes("reception"));
  assert.ok(!ADMIN_ROLES.includes("accountant"));
  assert.ok(!COLLECT_ROLES.includes("teacher"));
});
