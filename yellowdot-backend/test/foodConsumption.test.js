/**
 * foodConsumption.test.js — when the parent hears about a meal, and who counts
 * as in school that day, through the real routes in server.js. Only
 * `authenticate` is replaced; Firestore is the in-memory fake.
 */
process.env.SCHOOL_ID = "legacy-school";

const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection     = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch          = fake.batch;

const authMiddleware = require("../middleware/authMiddleware");
authMiddleware.authenticate = (req, res, next) => {
  req.user = { userId: "t1", role: "teacher", schoolId: "A", permissions: ["food-consumption"] };
  next();
};

const notif = require("../services/notificationService");
const sent = [];
notif.fireForStudent = async (studentId, schoolId, payload) => { sent.push([studentId, schoolId, payload.message]); return []; };

const app = require("../server.js");
const svc = require("../services/foodConsumptionService");

let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.closeAllConnections?.(); server.close(); });
test.beforeEach(() => { sent.length = 0; svc.tellAfter.ms = 1000; });   // wide enough for a busy machine

const DATE = "2026-12-30";
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const save   = (studentId, quantity) => call("POST", "/api/food-consumption", { date: DATE, studentId, studentName: `Name ${studentId}`, class: "Nursery", mealType: "Breakfast", foodItem: "Upma", quantity: String(quantity), unit: "bowl" });
const clear  = studentId => call("DELETE", `/api/food-consumption?date=${DATE}&studentId=${studentId}&mealType=Breakfast`);
const settle = (ms = 1800) => new Promise(r => setTimeout(r, ms));

test("the parent hears after the undo time, not at once", async () => {
  assert.equal((await save("K1", 1)).status, 200);
  assert.equal(sent.length, 0);
  await settle();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].slice(0, 2), ["K1", "A"]);
  assert.match(sent[0][2], /1 bowl/);
});

test("an entry undone in time is never sent", async () => {
  await save("K2", 2);
  await clear("K2");
  await settle();
  assert.equal(sent.length, 0);
});

test("a quick correction sends only the final amount", async () => {
  await save("K3", 1);
  await settle(10);
  await save("K3", 2);
  await settle();
  assert.equal(sent.length, 1);
  assert.match(sent[0][2], /2 bowl/);
});

test("a change that is undone does not repeat what the parent already knows", async () => {
  await save("K4", 1);
  await settle();
  await save("K4", 3);
  await settle(10);
  await save("K4", 1);
  await settle();
  assert.equal(sent.length, 1);
  await save("K4", 0);
  await settle();
  assert.equal(sent.length, 2);
});

test("a child who came counts as in school after going home; absent children and other schools do not", async () => {
  const mark = (id, over) => fake.seed("attendance", `${id}-${over.schoolId || "A"}`, { studentId: id, studentName: id, schoolId: "A", date: DATE, status: "Present", ...over });
  mark("K1", {}); mark("K2", { status: "Late", checkOut: "13:00" }); mark("K3", { status: "Absent" });
  mark("K4", { date: "2026-12-29" }); mark("KB", { schoolId: "B" });
  const res = await call("GET", `/api/food-consumption/present?date=${DATE}`);
  assert.deepEqual(res.body.studentIds.sort(), ["K1", "K2"]);
});
