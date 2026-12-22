/**
 * Subscription plans: what each one opens, what it refuses, what it costs.
 *
 * The first block matters most. Plans launched onto schools that were already
 * using everything, so a school without a planVersion must never lose a thing.
 */
const test   = require("node:test");
const assert = require("node:assert");
const fs     = require("node:fs");
const path   = require("node:path");

const { PLAN_ORDER, PLAN_CATALOG, quote, cameraAllowance } = require("../platform/features/plans");
const { resolveAll } = require("../platform/features/resolveFeatures");
const { ACCESS, featureForPath, planBlockFor, planLocks, withoutLocked } = require("../platform/features/planAccess");
const { FEATURES } = require("../platform/features/catalog");
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const { db }     = require("../firebaseAdmin");
const tenantSvc  = require("../services/tenantService");
const tenantMw   = require("../middleware/tenantMiddleware");
const limits     = require("../services/planLimits");

const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const on   = (subscriptionPlan, extra = {}) => ({ tenantId: "s1", subscriptionPlan, planVersion: 1, status: "active", ...extra });
const locked = t => planLocks(t).map(l => l.feature).sort();

// ── Existing schools ────────────────────────────────────────────────────────

test("a school that predates plans keeps everything, whatever its plan label says", () => {
  for (const plan of [...PLAN_ORDER, undefined, "nonsense"]) {
    const school = { subscriptionPlan: plan, status: "active" };
    assert.deepEqual(planLocks(school), [], `${plan} lost a module`);
    assert.deepEqual(resolveAll(school, "production"), resolveAll(null, "production"));
    assert.equal(quote(school, { students: 900 }), null);
  }
  assert.deepEqual(planLocks(null), [], "a school with no tenant doc is not limited either");
});

// ── What each plan includes ─────────────────────────────────────────────────

const PRO = ["ADMISSIONS", "ASSESSMENTS", "BILLING", "CERTIFICATES", "CHILD_JOURNEY", "CONSENT_FORMS", "EVENTS", "LESSON_PLANS", "PTM", "STAFF_TIME"];

test("each plan locks exactly what it does not include", () => {
  assert.deepEqual(locked(on("starter")), [...PRO, "CCTV", "PAYROLL", "PERFORMANCE"].sort());
  assert.deepEqual(locked(on("professional")), ["CCTV", "PAYROLL", "PERFORMANCE"]);
  assert.deepEqual(locked(on("enterprise")), ["CCTV"]);
  assert.deepEqual(locked(on("camera")), []);
});

test("a trial is served as Pro", () => {
  assert.deepEqual(locked(on("trial")), locked(on("professional")));
});

test("safety and daily care are in every plan", () => {
  for (const p of ["/api/attendance", "/api/pickup-requests", "/api/pickup-authorization", "/api/incidents",
                   "/api/parent/incidents", "/students", "/naps/start", "/api/care", "/api/food-menu",
                   "/api/notices", "/api/holidays", "/api/parent/feed", "/api/staff"]) {
    assert.equal(planBlockFor(on("starter"), p), null, `${p} must work on Starter`);
  }
});

test("an operator can still give one school one extra module", () => {
  assert.ok(!locked(on("starter", { features: { BILLING: true } })).includes("BILLING"));
});

test("a plan never switches on something that is off everywhere", () => {
  assert.equal(resolveAll(on("camera"), "production").PAYROLL, false);
});

// ── The server refuses, not just the menu ───────────────────────────────────

async function gate(tenant, reqPath, role = "admin") {
  const original = tenantSvc.getById;
  tenantSvc.getById = async () => tenant;
  let passed = false, status = null, body = null;
  const res = { setHeader() {}, status(c) { status = c; return this; }, json(b) { body = b; return this; } };
  try {
    await tenantMw.enforceTenant({ user: { role, schoolId: "s1" }, path: reqPath }, res, () => { passed = true; });
  } finally {
    tenantSvc.getById = original;
    tenantMw.invalidateTenantCache("s1");
  }
  return { passed, status, body };
}

test("a locked endpoint answers 403 PLAN_LOCKED and names the plan needed", async () => {
  const r = await gate(on("starter"), "/api/billing/invoices");
  assert.equal(r.passed, false);
  assert.equal(r.status, 403);
  assert.equal(r.body.code, "PLAN_LOCKED");
  assert.equal(r.body.requiredPlan, "Pro");
});

test("the same endpoint opens on the plan that includes it, and for existing schools", async () => {
  assert.equal((await gate(on("professional"), "/api/billing/invoices")).passed, true);
  assert.equal((await gate({ subscriptionPlan: "starter", status: "active" }, "/api/billing/invoices")).passed, true);
});

test("parents cannot reach a live camera token below the Camera plan", async () => {
  assert.equal((await gate(on("enterprise"), "/api/cctv/parent/live-token", "parent")).passed, false);
  assert.equal((await gate(on("camera"), "/api/cctv/parent/live-token", "parent")).passed, true);
});

test("changing the case of the URL does not get around the lock", () => {
  assert.equal(featureForPath("/API/Billing/invoices"), "BILLING");
});

test("a prefix only matches whole path segments", () => {
  assert.equal(featureForPath("/api/eventsomething"), null);
});

test("the operator is never limited by a school's plan", async () => {
  assert.equal((await gate(on("starter"), "/api/cctv/cameras", "super_admin")).passed, true);
});

// ── The map stays honest ────────────────────────────────────────────────────

const ROUTE_PATHS = fs.readdirSync(path.join(__dirname, "../routes")).map(f => read(`routes/${f}`)).concat(read("server.js"))
  .flatMap(src => [...src.matchAll(/(?:router|app)\s*\.(?:get|post|put|patch|delete)\s*\(\s*["'](\/[^"']+)/g)].map(m => m[1]));

test("every path prefix in the map matches a real route", () => {
  for (const { paths } of Object.values(ACCESS)) {
    for (const p of paths) {
      assert.ok(ROUTE_PATHS.some(r => r === p || r.startsWith(`${p}/`)), `${p} matches no route`);
    }
  }
});

test("every route in a paid module's route file is covered by the map", () => {
  const files = {
    BILLING: "billingRoutes", CHILD_JOURNEY: "journeyRoutes", CERTIFICATES: "certificateRoutes",
    PTM: "ptmRoutes", PAYROLL: "payrollRoutes", PERFORMANCE: "performanceRoutes",
    CONSENT_FORMS: "consentFormRoutes",
    LESSON_PLANS: "lessonPlanRoutes",
    ADMISSIONS: "enquiryRoutes",
    ASSESSMENTS: "assessmentRoutes",
  };
  for (const [key, file] of Object.entries(files)) {
    const found = [...read(`routes/${file}.js`).matchAll(/router\s*\.(?:get|post|put|patch|delete)\s*\(\s*["'](\/[^"']+)/g)].map(m => m[1]);
    assert.ok(found.length, `${file} has no routes — did it move?`);
    for (const p of found) assert.equal(featureForPath(p), key, `${p} in ${file} is not locked with ${key}`);
  }
});

test("every plan-limited feature is in the map, and the map has no others", () => {
  assert.deepEqual(Object.keys(ACCESS).sort(), FEATURES.filter(f => f.minPlan).map(f => f.key).sort());
});

test("every routeKey and permission module in the map exists", () => {
  const roles = read("services/roleService.js");
  for (const { routeKeys, modules } of Object.values(ACCESS)) {
    for (const k of routeKeys) assert.ok(roles.includes(`"${k}"`), `unknown routeKey ${k}`);
    for (const m of modules)   assert.match(roles, new RegExp(`\\n\\s+${m}:`), `unknown module ${m}`);
  }
});

test("locked modules leave a user's permissions; the rest stay", () => {
  const out = withoutLocked({
    permissions: ["students", "billing", "cctv"],
    roleMatrix:  { students: { view: true }, billing: { view: true } },
  }, planLocks(on("starter")));
  assert.deepEqual(out.permissions, ["students"]);
  assert.deepEqual(Object.keys(out.roleMatrix), ["students"]);
});

// ── Prices ──────────────────────────────────────────────────────────────────

const monthly = (tenant, students = 0) => quote(tenant, { students }).monthly;

test("the agreed monthly prices", () => {
  assert.deepEqual(Object.fromEntries(PLAN_CATALOG.map(p => [p.label, p.monthly])),
    { Trial: 0, Starter: 999, Pro: 1999, Advanced: 2999, Camera: 3999 });
  assert.equal(quote(on("starter"), {}).yearly, 9990);
});

test("extra students are charged only past the included number", () => {
  assert.equal(monthly(on("starter"), 50), 999);
  assert.equal(monthly(on("starter"), 60), 999 + 10 * 20);
  assert.equal(monthly(on("enterprise"), 260), 2999 + 10 * 15);
});

test("a camera needing conversion adds 250, up to 4,999 for the included four", () => {
  assert.equal(monthly(on("camera")), 3999);
  assert.equal(monthly(on("camera", { camerasNeedingConversion: 4 })), 4999);
});

test("extra cameras are 299, or 549 when they need conversion", () => {
  assert.equal(monthly(on("camera", { cameraAllowance: 5 })), 3999 + 299);
  assert.equal(monthly(on("camera", { cameraAllowance: 5, camerasNeedingConversion: 1 })), 3999 + 549);
});

test("price and allowances are per centre", () => {
  const two = on("camera", { branches: [{}, {}] });
  assert.equal(monthly(two, 500), 7998);
  assert.equal(cameraAllowance(two), 8);
  assert.equal(cameraAllowance(on("starter", { cameraAllowance: 6 })), 0, "cameras sold earlier do not carry to a plan without them");
});

// ── Saving a plan, and the limits, against a fake database ──────────────────

async function withDb(fn) {
  const fake = createFakeFirestore();
  const original = db.collection;
  db.collection = fake.collection;
  try { return await fn(fake); } finally { db.collection = original; }
}

test("a new school is put on its plan; an existing one is not until asked", () => withDb(async () => {
  assert.equal((await tenantSvc.create({ schoolName: "New School", subscriptionPlan: "starter" })).planVersion, 1);

  await db.collection("tenants").doc("old").set({ tenantId: "old", subscriptionPlan: "professional", status: "active" });
  await tenantSvc.update("old", { city: "Pune", subscriptionPlan: "professional" });
  assert.deepEqual(planLocks(await tenantSvc.getById("old")), []);

  await tenantSvc.update("old", { subscriptionPlan: "starter", planVersion: 1 });
  assert.ok(planLocks(await tenantSvc.getById("old")).length > 0);
}));

test("buying a plan ends the trial, so the school is not locked out later", () => withDb(async () => {
  await tenantSvc.create({ schoolName: "Try", subscriptionPlan: "trial" });
  await tenantSvc.update("try", { subscriptionPlan: "professional" });
  const t = await tenantSvc.getById("try");
  assert.equal(t.status, "active");
  assert.equal(t.trialEndsAt, null);
}));

test("invalid plan details are refused", () => withDb(async () => {
  await assert.rejects(tenantSvc.create({ schoolName: "A", subscriptionPlan: "gold" }), /Unknown subscription plan/);
  await tenantSvc.create({ schoolName: "B", subscriptionPlan: "starter" });
  await assert.rejects(tenantSvc.update("b", { subscriptionPlan: "trial" }), /trial can only/);
  await assert.rejects(tenantSvc.update("b", { cameraAllowance: -1 }), /whole number/);
}));

test("cameras stop at the number sold; students stop only at an explicit maximum", () => withDb(async () => {
  for (let i = 0; i < 4; i++) await db.collection("cameras").doc(`c${i}`).set({ schoolId: "s1", cameraName: `C${i}` });
  for (let i = 0; i < 60; i++) await db.collection("students").doc(`k${i}`).set({ schoolId: "s1", studentName: `K${i}`, status: "Active" });

  const usage = await limits.planUsage(on("camera"));
  assert.equal(usage.cameras.used, 4, "the camera collection name in this test must be the real one");

  assert.equal((await limits.cameraLimitFor(on("camera"))).code, "CAMERA_LIMIT_REACHED");
  assert.equal(await limits.cameraLimitFor(on("camera", { cameraAllowance: 5 })), null);
  assert.equal(await limits.cameraLimitFor({ tenantId: "s1", subscriptionPlan: "starter" }), null);

  assert.equal(await limits.studentLimitFor(on("starter")), null, "60 students on Starter is charged, not refused");
  assert.equal((await limits.studentLimitFor(on("starter", { maxStudents: 60 }))).code, "STUDENT_LIMIT_REACHED");
  assert.equal(await limits.studentLimitFor({ tenantId: "s1", maxStudents: 10 }), null);
}));
