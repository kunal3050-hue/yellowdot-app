/**
 * clearConsumption.test.js — removing a meal logged for the wrong child.
 *
 * It must take away that one entry, so parents no longer see it, and touch no
 * other child, meal, day, centre or school.
 */

const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const svc        = require("../services/foodConsumptionService");
const parentView = require("../services/parentConsumptionService");
const { clearConsumption } = require("../controllers/foodConsumptionController");

const CTX   = { schoolId: "school-a", centerId: "centre-1", actorUserId: "user-1" };
const ENTRY = { date: "2026-12-15", studentId: "YD001", mealType: "Breakfast" };
const log   = (over = {}, ctx = {}) => svc.upsertConsumption(
  { ...ENTRY, foodItem: "Upma", quantity: "1", unit: "bowl", status: "Ate", ...over }, { ...CTX, ...ctx });

function withFakeDb(fn) {
  const saved = db.collection;
  const fake = createFakeFirestore();
  db.collection = fake.collection;
  return (async () => {
    try { return await fn(fake); } finally { db.collection = saved; }
  })();
}

async function call(user, query) {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await clearConsumption({ user, query }, res);
  return res;
}
const TEACHER = { userId: "user-1", role: "teacher", schoolId: "school-a", centerId: "centre-1" };

test("clearing removes only that child's meal, for parents too", () => withFakeDb(async (fake) => {
  await log();
  await log({ mealType: "Milk" });
  await log({ studentId: "YD002" });
  await log({ date: "2026-12-14" });

  const res = await call(TEACHER, ENTRY);
  assert.equal(res.body.cleared, 1);
  assert.equal(fake.all("foodConsumption").length, 3);
  const seen = await parentView.getConsumptionView({ schoolId: "school-a", studentId: "YD001", date: ENTRY.date });
  assert.deepEqual(seen.entries.map(e => e.mealType), ["Milk"]);
}));

test("another school or centre cannot clear it", () => withFakeDb(async (fake) => {
  await log();
  assert.equal((await call({ ...TEACHER, schoolId: "school-b" }, ENTRY)).body.cleared, 0);
  assert.equal((await call({ ...TEACHER, centerId: "centre-2" }, ENTRY)).body.cleared, 0);
  assert.equal(fake.all("foodConsumption").length, 1);
}));

test("clearing nothing is fine, and a missing field is refused", () => withFakeDb(async () => {
  assert.equal((await call(TEACHER, ENTRY)).body.cleared, 0);
  assert.equal((await call(TEACHER, { ...ENTRY, mealType: "" })).statusCode, 400);
}));
