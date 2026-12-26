/**
 * Packages an operator can edit: what is saved is what schools get, bad input
 * is refused, and a stored document can never take safety modules away.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { createFakeFirestore } = require("./helpers/fakeFirestore");
const { db }    = require("../firebaseAdmin");
const packages  = require("../services/packageService");
const tenantSvc = require("../services/tenantService");
const { moduleOpen } = require("../services/planGate");
const { planLocks, planBlockFor } = require("../platform/features/planAccess");
const { applyPackages, cameraAllowance, planById, quote } = require("../platform/features/plans");

const on = (subscriptionPlan, extra = {}) => ({ tenantId: "s1", subscriptionPlan, planVersion: 1, status: "active", ...extra });
const isLocked = (t, key) => planLocks(t).some(l => l.feature === key);

async function withDb(fn) {
  const original = db.collection;
  db.collection = createFakeFirestore().collection;
  packages._reset();
  try { return await fn(); } finally { db.collection = original; packages._reset(); }
}

/** The packages in force, in the shape the console sends back. */
async function current() {
  const c = await packages.describe();
  return {
    plans:   Object.fromEntries(c.plans.filter(p => p.id !== "trial").map(p => [p.id, { ...p }])),
    modules: Object.fromEntries(c.modules.map(m => [m.key, m.minPlan])),
  };
}

test("saved names, prices and modules are what schools get, also after a restart", () => withDb(async () => {
  const p = await current();
  p.plans.professional.label = "Blossom";
  p.plans.professional.monthly = 2499;
  p.modules.TRANSPORT = "professional";
  p.modules.BILLING = "starter";
  p.modules.EVENTS = "enterprise";
  await packages.save(p, { actorUserId: "op" });

  for (const restart of [false, true]) {
    if (restart) { packages._reset(); await packages.refresh(); }
    assert.equal(isLocked(on("professional"), "TRANSPORT"), false);
    assert.equal(planBlockFor(on("starter"), "/api/billing/invoices"), null);
    assert.equal(isLocked(on("professional"), "EVENTS"), true);
    assert.equal(planBlockFor(on("starter"), "/api/transport/routes").requiredPlan, "Blossom");
    assert.equal(quote(on("professional")).monthly, 2499);
  }

  const logs = (await db.collection("tenantAuditLogs").get()).docs.map(d => d.data());
  const log = logs.find(l => l.action === "platform.packages_changed");
  assert.ok(log.meta.changes.includes("Transport: Thrive → Blossom"), JSON.stringify(log.meta));
}));

test("a school that is not on a package is untouched by any edit", () => withDb(async () => {
  const p = await current();
  for (const k of Object.keys(p.modules)) if (k !== "CCTV") p.modules[k] = "camera";
  await packages.save(p);
  assert.deepEqual(planLocks({ subscriptionPlan: "starter", status: "active" }), []);
}));

test("bad packages are refused and nothing changes", () => withDb(async () => {
  const refuse = async (change, message) => {
    const p = await current();
    change(p);
    await assert.rejects(packages.save(p), message);
  };
  await refuse(p => { p.plans.starter.label = " "; }, /needs a name/);
  await refuse(p => { p.plans.starter.label = "grow"; }, /already in use/);
  await refuse(p => { p.plans.starter.label = "Full Access"; }, /already in use/);
  await refuse(p => { p.plans.starter.monthly = -1; }, /price must be/);
  await refuse(p => { p.plans.starter.monthly = null; }, /price must be/);
  await refuse(p => { p.plans.starter.students = 1.5; }, /number of students/);
  await refuse(p => { delete p.modules.BILLING; }, /Choose a package for Fees/);
  await refuse(p => { p.modules.BILLING = "trial"; }, /Choose a package for Fees/);
  await refuse(p => { p.modules.PICKUP_REQUEST = "camera"; }, /every package/);
  await refuse(p => { p.modules.CCTV = "enterprise"; }, /how many cameras/);
  await refuse(p => { p.plans.starter.cameras = 2; }, /cameras must be 0/);
  assert.equal(planById("starter").label, "Essential");
}));

test("a hand-edited document cannot take a safety module out of a package", () => {
  applyPackages({ modules: { PICKUP_REQUEST: "camera", ATTENDANCE: "camera" } });
  try { assert.equal(planBlockFor(on("starter"), "/api/pickup-requests"), null); assert.equal(isLocked(on("starter"), "PICKUP_REQUEST"), false); }
  finally { packages._reset(); }
});

test("if the packages cannot be read, the ones in force stay", async () => {
  const original = db.collection;
  applyPackages({ modules: { TRANSPORT: "starter" } });
  packages._reset();
  applyPackages({ modules: { TRANSPORT: "starter" } });
  db.collection = () => { throw new Error("down"); };
  try {
    await packages.refresh();
    assert.equal(isLocked(on("starter"), "TRANSPORT"), false);
  } finally { db.collection = original; packages._reset(); }
});

test("one school can be given an extra module, and it is on the record", () => withDb(async () => {
  await tenantSvc.create({ schoolName: "Sun", subscriptionPlan: "professional" });
  assert.equal(await moduleOpen("sun", "TRANSPORT"), false);
  await tenantSvc.update("sun", { features: { TRANSPORT: true } });
  assert.equal(await moduleOpen("sun", "TRANSPORT"), true);
  assert.equal(await moduleOpen("sun", "INVENTORY"), false);
  const logs = (await db.collection("tenantAuditLogs").get()).docs.map(d => d.data());
  assert.deepEqual(logs.find(l => l.action === "tenant.extras_changed").meta, { from: [], to: ["Transport"] });

  await assert.rejects(tenantSvc.update("sun", { features: { NOPE: true } }), /Unknown module/);
  await assert.rejects(tenantSvc.update("sun", { features: { TRANSPORT: "yes" } }), /on or off/);
}));

test("CCTV as an extra allows, and charges for, only the cameras sold", () => {
  const t = on("professional", { features: { CCTV: true }, cameraAllowance: 2 });
  assert.equal(cameraAllowance(t), 2);
  assert.equal(quote(t).monthly, 1999 + 2 * 299);
  assert.equal(cameraAllowance({ ...t, features: {} }), 0);
});

test("background jobs carry on for a school with no tenant record", () => withDb(async () => {
  assert.equal(await moduleOpen("legacy", "VACCINATION"), true);
}));
