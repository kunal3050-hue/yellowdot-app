/**
 * foodMenu.test.js — planning, copying and reading the food menu, through the
 * real routes in server.js. Only `authenticate` is replaced; Firestore is the
 * in-memory fake.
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

const as = (role, food_menu, schoolId = "A") => ({ userId: role, role, schoolId, roleMatrix: { food_menu } });
const CALLERS = {
  owner:   as("owner",   { view: true, create: true, edit: true, delete: true }),
  adder:   as("adder",   { view: true, create: true }),
  editor:  as("editor",  { view: true, edit: "all", create: "none" }),
  teacher: { ...as("teacher", { view: true, mark: true }), centerId: "c1" },
  ownerB:  as("owner",   { view: true, create: true, edit: true, delete: true }, "B"),
};
const authMiddleware = require("../middleware/authMiddleware");
authMiddleware.authenticate = (req, res, next) => {
  req.user = CALLERS[req.headers["x-as"]];
  return req.user ? next() : res.status(401).json({ error: "Authentication required." });
};

const app = require("../server.js");
const { getFoodMenuView } = require("../services/parentFoodMenuService");
const { schoolToday, schoolDaysAgo } = require("../utils/schoolDate");

let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.closeAllConnections?.(); server.close(); });

async function call(who, method, path, body) {
  const res = await fetch(`${base}/api/food-menu${path}`, {
    method, headers: { "x-as": who, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const meal = (who, date, mealType, itemName, unitType = "bowl") => call(who, "PUT", `/${date}/meal`, { mealType, itemName, unitType });
const seed = (id, date, mealType, itemName, schoolId = "A") => fake.seed("foodMenus", id, { id, date, mealType, itemName, unitType: "bowl", schoolId });
const day  = (date, schoolId = "A") => fake.all("foodMenus").filter(m => m.date === date && m.schoolId === schoolId)
  .map(m => `${m.mealType}: ${m.itemName}`).sort();

test("one meal is added, changed and removed without touching the others", async () => {
  const d = "2026-03-02";
  assert.equal((await meal("owner", d, "Breakfast", " Poha ")).body.menu.itemName, "Poha");
  await meal("owner", d, "Milk", "Warm milk", "cup");
  await meal("owner", d, "Breakfast", "Upma");
  assert.deepEqual(day(d), ["Breakfast: Upma", "Milk: Warm milk"]);
  assert.equal((await meal("owner", d, "Breakfast", "")).body.menu, null);
  assert.deepEqual(day(d), ["Milk: Warm milk"]);
});

test("a meal left with several rows becomes one when it is saved", async () => {
  const d = "2026-03-03";
  seed("x1", d, "Snacks", "Banana"); seed("x2", d, "Snacks", "Poha"); seed("x3", d, "Milk", "Milk");
  await meal("owner", d, "Snacks", "Banana, Poha");
  assert.deepEqual(day(d), ["Milk: Milk", "Snacks: Banana, Poha"]);
});

test("changing the menu follows the role; every staff member can read all of it", async () => {
  const d = "2026-03-04";
  assert.equal((await meal("teacher", d, "Milk", "Milk")).status, 403);
  assert.equal((await meal("editor", d, "Milk", "Milk")).status, 403);
  assert.equal((await meal("adder", d, "Milk", "Milk")).status, 200);
  assert.equal((await meal("adder", d, "Milk", "Badam milk")).status, 403);
  assert.equal((await meal("editor", d, "Milk", "Badam milk")).status, 200);
  const meals = [{ mealType: "Milk", itemName: "x", unitType: "cup" }];
  assert.equal((await call("teacher", "POST", "", { date: d, meals })).status, 403);
  assert.equal((await call("teacher", "PUT", `/${d}`, { meals })).status, 403);
  assert.equal((await call("teacher", "POST", "/copy", { days: [{ from: d, to: "2026-03-05" }] })).status, 403);
  assert.equal((await call("editor", "DELETE", `/${d}`)).status, 403);
  assert.deepEqual((await call("teacher", "GET", `?date=${d}`)).body.map(m => m.itemName), ["Badam milk"]);
  assert.equal((await call("owner", "DELETE", `/${d}`)).status, 200);
  assert.deepEqual(day(d), []);
});

test("copying fills only empty meals and stays inside the school", async () => {
  seed("c1", "2026-03-09", "Breakfast", "Poha"); seed("c2", "2026-03-09", "Milk", "Milk");
  seed("c3", "2026-03-16", "Milk", "Badam milk"); seed("c4", "2026-03-09", "Snacks", "Other school", "B");
  const res = await call("owner", "POST", "/copy", { days: [{ from: "2026-03-09", to: "2026-03-16" }, { from: "2026-03-10", to: "2026-03-17" }] });
  assert.deepEqual(res.body.menus.map(m => [m.date, m.itemName]), [["2026-03-16", "Poha"]]);
  assert.deepEqual(day("2026-03-16"), ["Breakfast: Poha", "Milk: Badam milk"]);
  assert.equal((await call("ownerB", "PUT", "/2026-03-16/meal", { mealType: "Milk", itemName: "B milk", unitType: "cup" })).status, 200);
  assert.deepEqual(day("2026-03-16"), ["Breakfast: Poha", "Milk: Badam milk"]);
});

test("bad dates, meals, units and copies are refused", async () => {
  assert.equal((await meal("owner", "2026-02-30", "Milk", "Milk")).status, 400);
  assert.equal((await meal("owner", "2026-03-01", "Supper", "Milk")).status, 400);
  assert.equal((await meal("owner", "2026-03-01", "Milk", "Milk", "bucket")).status, 400);
  assert.equal((await meal("owner", "2026-03-01", "Milk", "x".repeat(121))).status, 400);
  for (const days of [undefined, [], [{ from: "2026-03-01", to: "2026-03-01" }], [{ from: "x", to: "2026-03-01" }]]) {
    assert.equal((await call("owner", "POST", "/copy", { days })).status, 400);
  }
});

test("replacing a whole day still works", async () => {
  const d = "2026-03-20";
  seed("r1", d, "Milk", "Milk");
  assert.equal((await call("owner", "PUT", `/${d}`, { meals: [{ mealType: "Snacks", itemName: "Idli", unitType: "pcs" }] })).status, 200);
  assert.deepEqual(day(d), ["Snacks: Idli"]);
});

test("parents open on today, or the last day before it, never a day planned ahead", async () => {
  const today = schoolToday(), yesterday = schoolDaysAgo(1), tomorrow = schoolDaysAgo(-1);
  const view = () => getFoodMenuView({ schoolId: "P" });
  assert.equal((await view()).date, today);
  seed("p1", tomorrow, "Milk", "Milk", "P");
  assert.equal((await view()).date, tomorrow);
  seed("p2", yesterday, "Milk", "Milk", "P");
  assert.equal((await view()).date, yesterday);
  seed("p3", today, "Milk", "Milk", "P");
  assert.deepEqual([(await view()).date, (await view()).availableDates], [today, [tomorrow, today, yesterday]]);
});
