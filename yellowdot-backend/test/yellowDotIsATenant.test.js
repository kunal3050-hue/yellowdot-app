/**
 * Yellow Dot is a school on KUE BOXS like any other. The code used to treat
 * the school this server was set up for (SCHOOL_ID) as the default: accounts
 * naming no school joined it, and some jobs ran for it alone.
 */
process.env.SCHOOL_ID = "home-school";

const test   = require("node:test");
const assert = require("node:assert");
const fs     = require("node:fs");
const path   = require("node:path");
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fb        = require("../firebaseAdmin");
const { db }    = fb;
const scheduler = require("../services/billingScheduler");
const billing   = require("../services/billingService");
const userSvc   = require("../services/userService");
const { schoolNameOf }   = require("../services/schoolName");
const { evaluateTenant, attachTenantStatus, invalidateTenantCache } = require("../middleware/tenantMiddleware");
const { withoutSchool, fillSchool } = require("../scripts/lib/missingSchool");

function withFakeDb(fn) {
  const saved = { collection: db.collection, runTransaction: db.runTransaction, batch: db.batch };
  const fake = createFakeFirestore();
  Object.assign(db, { collection: fake.collection, runTransaction: fake.runTransaction, batch: fake.batch });
  ["home-school", "other-school"].forEach(invalidateTenantCache);
  return (async () => {
    try { return await fn(fake); } finally { Object.assign(db, saved); }
  })();
}

test("a registered account with no school is refused, not given the home school", async () => {
  const { block } = await evaluateTenant({ role: "teacher", schoolId: "" });
  assert.equal(block.code, "NO_TENANT_CONTEXT");
});

test("an unregistered account is refused, but still reaches its own page", async () => {
  const user = { role: "unknown", schoolId: "" };
  assert.equal((await evaluateTenant(user)).block.code, "ACCOUNT_NOT_REGISTERED");
  const req = { user };
  await attachTenantStatus(req, { setHeader() {} }, () => {});
  assert.equal(req.tenantBlock, null);
});

test("an account cannot be created without a school", async () => {
  await assert.rejects(() => userSvc.create({ uid: "u1", role: "teacher" }), /schoolId is required/);
});

async function lateFeeRun(fake, tenants) {
  for (const [id, status] of Object.entries(tenants)) {
    fake.seed("tenants", id, { tenantId: id, schoolName: id, status });
    fake.seed("settings", `feeRules_${id}`, { schoolId: id, lateFee: { enabled: true, amount: 100 } });
  }
  fake.seed("settings", "feeRules_off-school", { schoolId: "off-school", lateFee: { enabled: false } });
  const real = billing.applyLateFees, seen = [];
  billing.applyLateFees = async ({ schoolId }) => {
    seen.push(schoolId);
    if (schoolId === "a-broken") throw new Error("boom");
    return { enabled: true, charged: [] };
  };
  try { await scheduler.tick({ asOf: "2026-06-05" }); } finally { billing.applyLateFees = real; }
  return seen.sort();
}

test("late fees run for every school that switched them on", () => withFakeDb(async fake => {
  assert.deepEqual(await lateFeeRun(fake, { "a-broken": "active", "home-school": "active", "other-school": "active" }),
    ["a-broken", "home-school", "other-school"]);
}));

test("a suspended school is skipped, the home school included", () => withFakeDb(async fake => {
  assert.deepEqual(await lateFeeRun(fake, { "home-school": "suspended", "other-school": "active" }), ["other-school"]);
}));

test("each school is called by its own name, and by none when it has none", () => withFakeDb(async fake => {
  fake.seed("tenants", "other-school", { tenantId: "other-school", schoolName: "Little Stars" });
  assert.equal(await schoolNameOf("other-school"), "Little Stars");
  assert.equal(await schoolNameOf("nameless"), "");
}));

test("filling in a missing school never moves anyone", () => withFakeDb(async fake => {
  fake.seed("users", "u1", { role: "teacher" });
  fake.seed("users", "u2", { role: "teacher", schoolId: "other-school" });
  const rows = await withoutSchool(db, "users");
  assert.deepEqual(rows.map(r => r.id), ["u1"]);
  await fillSchool(db, "users", rows, "home-school");
  assert.equal((await db.collection("users").doc("u1").get()).data().schoolId, "home-school");
  assert.equal((await db.collection("users").doc("u2").get()).data().schoolId, "other-school");
}));

test("nothing the server says names Yellow Dot", () => {
  const root = path.join(__dirname, "..");
  const files = ["server.js", ...["controllers", "routes", "services", "middleware", "utils"]
    .flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => f.endsWith(".js")).map(f => `${d}/${f}`))];
  const hits = files.flatMap(f => fs.readFileSync(path.join(root, f), "utf8").split("\n")
    .map(l => l.trim()).filter(l => !/^(\*|\/\/|\/\*)/.test(l) && /yellow dot/i.test(l)).map(l => `${f}: ${l}`));
  assert.deepEqual(hits, []);
});
