/**
 * pickupDefaultParents.test.js — a child's mother and father are on the pickup
 * list by default, and the school's own decisions about them are kept.
 */
const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const ctrl = require("../controllers/pickupAuthorizationController");
const svc  = require("../services/pickupAuthorizationService");
const { authoriseRelease } = require("../services/pickupReleaseService");

const ADMIN = { role: "admin", userId: "u-a", schoolId: "school-A", centerId: "" };

function run(fn, student = {}) {
  return async () => {
    const saved = { collection: db.collection };
    const fake = createFakeFirestore();
    db.collection = fake.collection;
    fake.seed("students", "YD1", {
      studentId: "YD1", studentName: "Aarav", schoolId: "school-A", centerId: "c1",
      fatherName: "Raj", fatherWhatsApp: "+91 98765 43210", motherName: "Lata", motherWhatsApp: "", ...student,
    });
    try { await fn(fake); } finally { Object.assign(db, saved); }
  };
}

async function call(handler, { user = ADMIN, query = {}, params = {}, body = {} } = {}) {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ user, query, params, body }, res);
  return res;
}
const list = async (user) => (await call(ctrl.getPickupPersons, { user, query: { studentId: "YD1" } })).body.entries;
const seedPerson = (fake, over) => fake.seed("pickupLogs", "P1", {
  entryId: "P1", type: "authorization", studentId: "YD1", pickupName: "Lata", relation: "Mother",
  status: "Active", schoolId: "school-A", centerId: "c1", ...over });

test("an existing child's list shows father and mother", run(async () => {
  const [father, mother] = await list();
  assert.deepEqual([father.pickupName, father.relation, father.mobile, father.status], ["Raj", "Father", "9876543210", "Active"]);
  assert.deepEqual([mother.pickupName, mother.relation], ["Lata", "Mother"]);
  assert.ok(father.isParent && father.isProtected && mother.isParent && mother.isProtected);
  assert.equal(father.centerId, "c1", "a teacher of the child's centre must see them too");
}));

test("screens loading together add each parent once", run(async (fake) => {
  const lists = await Promise.all([list(), list(), list()]);
  await list();
  assert.equal(fake.all("pickupLogs").length, 2);
  assert.ok(lists.every(l => l.length === 2));
}));

test("only a parent who is named is added", run(async () => {
  assert.deepEqual((await list()).map(p => p.relation), ["Mother"]);
}, { fatherName: " " }));

test("a parent already on the list is not added again", run(async (fake) => {
  seedPerson(fake, { pickupName: "Lata Sharma" });
  assert.deepEqual((await list()).map(p => p.pickupName).sort(), ["Lata Sharma", "Raj"]);
}));

test("a parent set to Inactive stays inactive and cannot collect", run(async () => {
  const father = (await list())[0];
  await call(ctrl.updatePickupPerson, { params: { id: father.entryId }, body: { status: "Inactive" } });
  assert.equal((await list())[0].status, "Inactive");
  await assert.rejects(authoriseRelease({ studentId: "YD1", pickupPersonId: father.entryId, schoolId: "school-A" }));
}));

test("a parent the school removed does not come back", run(async (fake) => {
  seedPerson(fake);
  const res = await call(ctrl.deletePickupPerson, { params: { id: "P1" } });
  assert.equal(res.code, 200);
  assert.deepEqual((await list()).map(p => p.relation), ["Father"]);
}));

test("another school cannot read or create a child's parents", run(async (fake) => {
  assert.deepEqual(await list({ ...ADMIN, schoolId: "school-B" }), []);
  assert.equal(fake.all("pickupLogs").length, 0);
}));

test("a parent can collect before anyone has opened the list", run(async () => {
  const ok = await authoriseRelease({ studentId: "YD1", claimedName: "Lata", schoolId: "school-A" });
  assert.equal(ok.relation, "Mother");
}));

test("people added in the same millisecond are all kept", run(async (fake) => {
  const add = (pickupName) => svc.create({ studentId: "YD1", pickupName, relation: "Uncle" }, { schoolId: "school-A" });
  await Promise.all(["A", "B", "C"].map(add));
  assert.equal(fake.all("pickupLogs").length, 3);
}));

test("admission photos are kept", run(async () => {
  await svc.ensureParents("YD1", { schoolId: "school-A", extras: { Mother: { photoUrl: "data:x", mobile: "9000000001" } } });
  const mother = (await list())[1];
  assert.deepEqual([mother.photoUrl, mother.mobile], ["data:x", "9000000001"]);
}));
