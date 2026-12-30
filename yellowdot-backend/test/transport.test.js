/**
 * transport.test.js — Transport tracking
 *
 * Admins set up routes (stops, riders); attendants run trips from the phone:
 * the phone's position, each child boarded or dropped, the trip ended. Parents
 * get a push for each step and one when the van nears their stop, and see only
 * their own child's van. Every lookup is school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header picks
 * the caller. Parent pushes are captured instead of sent.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch = fake.batch;

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const FULL = { transport: { view: true, create: true, edit: true, delete: true, mark: true } };
const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha", permissions: ["transport"], roleMatrix: FULL },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara", permissions: ["transport"], roleMatrix: { transport: { view: true, mark: true } } },
  viewer:    { userId: "v1", role: "teacher",      schoolId: "S1", name: "Vik",  permissions: ["transport"], roleMatrix: { transport: { view: true } } },
  noModule:  { userId: "t2", role: "teacher",      schoolId: "S1", name: "Ravi", permissions: ["attendance"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi", permissions: ["transport"], roleMatrix: FULL },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera" },
  parent2:   { userId: "p2", role: "parent",       schoolId: "S1", name: "Neha" },
};
const PARENTS = {
  p1: { uid: "p1", name: "Meera Parent", schoolId: "S1", studentIds: ["YD001"] },
  p2: { uid: "p2", name: "Neha Parent",  schoolId: "S1", studentIds: ["YD009"] },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});
stub("services/parentProfileService.js", { getOrCreateParent: async user => PARENTS[user.userId] || null });

const pushes = [];
const realNotif = require("../services/notificationService");
stub("services/notificationService.js", {
  ...realNotif,
  notifyAsync: fn => { Promise.resolve().then(fn).catch(() => {}); },
  fireForStudent: async (studentId, schoolId, payload) => { pushes.push({ studentId, schoolId, ...payload }); return []; },
});
const settle = () => new Promise(r => setTimeout(r, 20));

fake.seed("students", "YD001", { studentId: "YD001", studentName: "Aarav Sharma", schoolId: "S1", class: "Butterfly", status: "Active" });
fake.seed("students", "YD002", { studentId: "YD002", studentName: "Diya Rao",     schoolId: "S1", class: "Butterfly", status: "Active" });
fake.seed("students", "YD003", { studentId: "YD003", studentName: "Kabir Iyer",   schoolId: "S1", class: "Sunflower", status: "Active" });
fake.seed("students", "YD009", { studentId: "YD009", studentName: "Zoya Khan",    schoolId: "S1", class: "Sunflower", status: "Active" });
fake.seed("students", "YD100", { studentId: "YD100", studentName: "Left Already", schoolId: "S1", status: "Inactive" });
fake.seed("students", "X001",  { studentId: "X001",  studentName: "Elsewhere",    schoolId: "S2", status: "Active" });

const app = express();
app.use(express.json());
app.use(require("../routes/transportRoutes"));
app.use(require("../routes/parentRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method, headers: { "content-type": "application/json", "x-test-user": who },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const svc = require("../services/transportService");

// Seawoods / Nerul. The two stops are ~1.9 km apart.
const STOP_A = { id: "a", name: "Nerul Sector 6",     lat: 19.0365, lng: 73.0145, pickupTime: "07:40", dropTime: "12:50" };
const STOP_B = { id: "b", name: "Seawoods Sector 44", lat: 19.0200, lng: 73.0200, pickupTime: "08:00", dropTime: "12:30" };
const ROUTE = {
  name: "Nerul – Seawoods", vehicleNumber: "mh43 ab 1024", driverName: "Suresh", driverPhone: "+91 98200 11111",
  stops: [STOP_A, STOP_B],
  riders: [{ studentId: "YD001", stopId: "a" }, { studentId: "YD002", stopId: "b" }],
};
let routeId;

test("distance is right to within a few metres", () => {
  const d = svc.distanceMeters(STOP_A, STOP_B);
  assert.ok(d > 1800 && d < 1950, `got ${d}`);
  assert.equal(Math.round(svc.distanceMeters(STOP_A, STOP_A)), 0);
});

test("only holders of the page reach it; parents never do", async () => {
  assert.equal((await call("noModule", "GET", "/api/transport/meta")).status, 403);
  assert.equal((await call("parent", "GET", "/api/transport/meta")).status, 403);
  const t = await call("teacher", "GET", "/api/transport/meta");
  assert.equal(t.status, 200);
  assert.deepEqual(t.body.can, { edit: false, delete: false, run: true });
  assert.deepEqual(t.body.children, [], "only those who assign children get the list");
  const a = await call("admin", "GET", "/api/transport/meta");
  assert.deepEqual(a.body.can, { edit: true, delete: true, run: true });
  assert.deepEqual(a.body.children.map(c => c.studentId), ["YD001", "YD002", "YD003", "YD009"], "active children of this school, by name");
});

test("route rules: name, stops, map positions, times, riders", async () => {
  const bad = async (body, re) => {
    const r = await call("admin", "POST", "/api/transport/routes", { ...ROUTE, ...body });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error, re);
  };
  await bad({ name: " " }, /name/);
  await bad({ stops: [{ ...STOP_A, name: "" }] }, /needs a name/);
  await bad({ stops: [{ ...STOP_A, lat: 120 }] }, /not a valid map position/);
  await bad({ stops: [{ ...STOP_A, lng: "" }] }, /both latitude and longitude/);
  await bad({ stops: [{ ...STOP_A, pickupTime: "7:40" }] }, /look like 07:45/);
  await bad({ riders: [{ studentId: "X001", stopId: "a" }] }, /not an active child/);
  await bad({ riders: [{ studentId: "YD100", stopId: "a" }] }, /not an active child/);
  await bad({ riders: [{ studentId: "YD001", stopId: "zz" }] }, /Pick a stop/);
  await bad({ riders: [{ studentId: "YD001", stopId: "a" }, { studentId: "YD001", stopId: "b" }] }, /twice/);
});

test("admins set up routes; teachers cannot", async () => {
  assert.equal((await call("teacher", "POST", "/api/transport/routes", ROUTE)).status, 403);
  const r = await call("admin", "POST", "/api/transport/routes", ROUTE);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  routeId = r.body.id;
  assert.equal(r.body.vehicleNumber, "MH43 AB 1024");
  assert.equal(r.body.updatedByName, "Asha");
  const list = await call("teacher", "GET", "/api/transport/routes");
  assert.equal(list.body.routes.length, 1);
  assert.deepEqual(list.body.routes[0].riders.map(x => x.name), ["Aarav Sharma", "Diya Rao"]);
});

test("a child rides one route", async () => {
  const r = await call("admin", "POST", "/api/transport/routes", { name: "Second", stops: [STOP_A], riders: [{ studentId: "YD001", stopId: "a" }] });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "ALREADY_ON_ROUTE");
  assert.match(r.body.error, /Aarav Sharma already rides Nerul – Seawoods/);
  // Saving the same route again with the same child is fine.
  const same = await call("admin", "PUT", `/api/transport/routes/${routeId}`, ROUTE);
  assert.equal(same.status, 200, JSON.stringify(same.body));
});

test("another school's route is a 404", async () => {
  assert.equal((await call("otherSchl", "PUT", `/api/transport/routes/${routeId}`, ROUTE)).status, 404);
  assert.equal((await call("otherSchl", "POST", "/api/transport/trips", { routeId, direction: "to_school" })).status, 404);
});

let tripId;
test("a to-school trip: start, one at a time, location, near-stop push once", async () => {
  assert.equal((await call("viewer", "POST", "/api/transport/trips", { routeId, direction: "to_school" })).status, 403, "view alone cannot run");
  assert.equal((await call("teacher", "POST", "/api/transport/trips", { routeId, direction: "sideways" })).status, 400);
  const t = await call("teacher", "POST", "/api/transport/trips", { routeId, direction: "to_school" });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  tripId = t.body.id;
  assert.equal(t.body.status, "running");
  assert.equal(t.body.startedByName, "Tara");
  assert.deepEqual(t.body.riders.map(r => r.status), ["waiting", "waiting"]);
  assert.equal(t.body.stops[0].time, "07:40", "to school uses pickup times");
  const twice = await call("admin", "POST", "/api/transport/trips", { routeId, direction: "to_home" });
  assert.equal(twice.status, 409);
  assert.equal(twice.body.code, "TRIP_RUNNING");
  assert.equal((await call("admin", "PUT", `/api/transport/routes/${routeId}`, ROUTE)).body.code, "TRIP_RUNNING", "no route changes mid-trip");

  pushes.length = 0;
  // Far from both stops.
  let r = await call("teacher", "POST", `/api/transport/trips/${tripId}/location`, { lat: 19.07, lng: 73.0, accuracy: 10 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.nearStops, []);
  // An inaccurate fix next to stop A never alerts.
  r = await call("teacher", "POST", `/api/transport/trips/${tripId}/location`, { lat: 19.0366, lng: 73.0146, accuracy: 900 });
  assert.deepEqual(r.body.nearStops, []);
  // ~1 km from A, ~2.9 km from B.
  r = await call("teacher", "POST", `/api/transport/trips/${tripId}/location`, { lat: 19.0455, lng: 73.0145, accuracy: 15 });
  assert.deepEqual(r.body.nearStops, ["a"]);
  r = await call("teacher", "POST", `/api/transport/trips/${tripId}/location`, { lat: 19.0450, lng: 73.0145, accuracy: 15 });
  assert.deepEqual(r.body.nearStops, [], "told once per stop");
  await settle();
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].studentId, "YD001");
  assert.equal(pushes[0].type, "transport_near_stop");
  assert.match(pushes[0].title, /nearly at Nerul Sector 6/);
  assert.equal((await call("teacher", "POST", `/api/transport/trips/${tripId}/location`, { lat: "x", lng: 1 })).status, 400);

  const full = await call("admin", "GET", `/api/transport/trips/${tripId}`);
  assert.equal(full.body.trail.length, 4);
  assert.equal(full.body.lastLocation.lat, 19.045);
});

test("boarded and reached-school pushes; corrections are silent", async () => {
  pushes.length = 0;
  let r = await call("teacher", "PUT", `/api/transport/trips/${tripId}/riders/YD001`, { status: "boarded" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.riders[0].status, "boarded");
  r = await call("teacher", "PUT", `/api/transport/trips/${tripId}/riders/YD002`, { status: "boarded" });
  r = await call("teacher", "PUT", `/api/transport/trips/${tripId}/riders/YD002`, { status: "waiting" });
  assert.equal(r.body.riders[1].at, null);
  r = await call("teacher", "PUT", `/api/transport/trips/${tripId}/riders/YD002`, { status: "absent" });
  assert.equal((await call("teacher", "PUT", `/api/transport/trips/${tripId}/riders/YD003`, { status: "boarded" })).status, 404, "not on this trip");
  assert.equal((await call("teacher", "PUT", `/api/transport/trips/${tripId}/riders/YD001`, { status: "flying" })).status, 400);
  await settle();
  assert.deepEqual(pushes.map(p => [p.studentId, p.type]), [["YD001", "transport_boarded"], ["YD002", "transport_boarded"]]);
  assert.match(pushes[0].message, /Aarav got on the van at Nerul Sector 6/);

  pushes.length = 0;
  const end = await call("teacher", "POST", `/api/transport/trips/${tripId}/end`, {});
  assert.equal(end.status, 200);
  assert.equal(end.body.status, "completed");
  assert.deepEqual(end.body.riders.map(x => x.status), ["dropped", "absent"], "arriving drops those on board at school");
  await settle();
  assert.deepEqual(pushes.map(p => [p.studentId, p.type]), [["YD001", "transport_dropped"]]);
  assert.match(pushes[0].title, /Aarav reached school/);
  assert.equal((await call("teacher", "POST", `/api/transport/trips/${tripId}/location`, { lat: 19, lng: 73 })).body.code, "TRIP_ENDED");
});

test("a to-home trip will not end with a child still on board", async () => {
  const t = await call("teacher", "POST", "/api/transport/trips", { routeId, direction: "to_home" });
  const id = t.body.id;
  assert.equal(t.body.stops[1].time, "12:30", "to home uses drop times");
  pushes.length = 0;
  await call("teacher", "PUT", `/api/transport/trips/${id}/riders/YD002`, { status: "boarded" });
  const blocked = await call("teacher", "POST", `/api/transport/trips/${id}/end`, {});
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, "CHILDREN_ON_BOARD");
  assert.match(blocked.body.error, /Diya Rao is still marked on the van/);
  // Near-stop on the way home is for children on board.
  const r = await call("teacher", "POST", `/api/transport/trips/${id}/location`, { lat: 19.0210, lng: 73.0200, accuracy: 20 });
  assert.deepEqual(r.body.nearStops, ["b"]);
  await call("teacher", "PUT", `/api/transport/trips/${id}/riders/YD002`, { status: "dropped" });
  await settle();
  assert.deepEqual(pushes.map(p => p.type), ["transport_boarded", "transport_near_stop", "transport_dropped"]);
  assert.match(pushes[0].title, /on the way home/);
  assert.match(pushes[2].message, /Diya was dropped at Seawoods Sector 44/);
  const ok = await call("teacher", "POST", `/api/transport/trips/${id}/end`, {});
  assert.equal(ok.status, 200);
  const day = await call("viewer", "GET", "/api/transport/trips");
  assert.equal(day.body.trips.length, 2);
});

test("parents see their own child's van only, its position only while running", async () => {
  const p = await call("parent", "GET", "/api/parent/transport?studentId=YD001");
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(p.body.route.name, "Nerul – Seawoods");
  assert.equal(p.body.route.stop.name, "Nerul Sector 6");
  assert.equal(p.body.route.driverPhone, "+91 98200 11111");
  assert.equal(JSON.stringify(p.body).includes("Diya"), false, "no other child's name");
  assert.equal(p.body.route.riders, undefined);
  // Aarav rode only the morning trip; the afternoon one had him as waiting.
  assert.ok(p.body.trip);
  assert.equal(p.body.trip.lastLocation, null, "no position once ended");

  const t = await call("teacher", "POST", "/api/transport/trips", { routeId, direction: "to_school" });
  await call("teacher", "POST", `/api/transport/trips/${t.body.id}/location`, { lat: 19.06, lng: 73.01, accuracy: 10 });
  const live = await call("parent", "GET", "/api/parent/transport");
  assert.equal(live.body.trip.status, "running");
  assert.equal(live.body.trip.childStatus, "waiting");
  assert.equal(live.body.trip.lastLocation.lat, 19.06);
  assert.equal(live.body.trip.stale, false);

  assert.equal((await call("parent", "GET", "/api/parent/transport?studentId=YD002")).status, 404, "not their child");
  const none = await call("parent2", "GET", "/api/parent/transport");
  assert.equal(none.status, 200);
  assert.equal(none.body.route, null, "a child on no route");
  await call("admin", "POST", `/api/transport/trips/${t.body.id}/end`, {});
});

test("routes are removed only with delete and not mid-trip", async () => {
  assert.equal((await call("teacher", "DELETE", `/api/transport/routes/${routeId}`)).status, 403);
  const t = await call("teacher", "POST", "/api/transport/trips", { routeId, direction: "to_school" });
  assert.equal((await call("admin", "DELETE", `/api/transport/routes/${routeId}`)).body.code, "TRIP_RUNNING");
  await call("teacher", "POST", `/api/transport/trips/${t.body.id}/end`, {});
  assert.equal((await call("admin", "DELETE", `/api/transport/routes/${routeId}`)).status, 200);
  assert.equal((await call("admin", "GET", "/api/transport/routes")).body.routes.length, 0);
});

test("trail points are objects, never arrays inside arrays (Firestore refuses those)", async () => {
  const { db: realDb } = require("../firebaseAdmin");
  const snap = await realDb.collection("transportTrips").get();
  for (const d of snap.docs) {
    for (const p of d.data().trail || []) assert.ok(!Array.isArray(p) && Number.isFinite(p.lat) && Number.isFinite(p.t), JSON.stringify(p));
  }
  assert.ok(snap.docs.some(d => (d.data().trail || []).length), "some trip has a trail to check");
});

test("the school's location: set by admins, cleared when empty, shown to parents, school-scoped", async () => {
  let r = await call("teacher", "PUT", "/api/transport/school", { lat: 19.01, lng: 73.02 });
  assert.strictEqual(r.status, 403);
  r = await call("admin", "PUT", "/api/transport/school", { lat: 95, lng: 73.02 });
  assert.strictEqual(r.status, 400);
  r = await call("admin", "PUT", "/api/transport/school", { lat: 19.0125, lng: 73.017 });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.school, { lat: 19.0125, lng: 73.017 });

  r = await call("teacher", "GET", "/api/transport/meta");
  assert.deepStrictEqual(r.body.school, { lat: 19.0125, lng: 73.017 });
  r = await call("otherSchl", "GET", "/api/transport/meta");
  assert.strictEqual(r.body.school, null);

  const made = await call("admin", "POST", "/api/transport/routes", { name: "Zoya's van", stops: [STOP_A], riders: [{ studentId: "YD009", stopId: "a" }] });
  assert.strictEqual(made.status, 200, JSON.stringify(made.body));
  r = await call("parent2", "GET", "/api/parent/transport?studentId=YD009");
  assert.deepStrictEqual(r.body.school, { lat: 19.0125, lng: 73.017 });
  await call("admin", "DELETE", `/api/transport/routes/${made.body.id}`);

  r = await call("admin", "PUT", "/api/transport/school", { lat: "", lng: "" });
  assert.strictEqual(r.body.school, null);
  assert.strictEqual((await call("admin", "GET", "/api/transport/meta")).body.school, null);
});
