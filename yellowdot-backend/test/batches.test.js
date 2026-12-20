/**
 * batches.test.js — Batches · named sessions of a class
 *
 * Everyone holding the "academics-batches" page sees them; only the centre's
 * leaders change them. Codes are unique per school, a room is one of this
 * school's (active when newly chosen), and a room named by a batch cannot be
 * deleted from Classroom Allocation.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller. The real services run against the in-memory fake.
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

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const PAGES = ["academics-batches", "academics-classroom-allocation"];
const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", permissions: PAGES },
  dev:       { userId: "d1", role: "developer",    schoolId: "S1", permissions: [] },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", permissions: ["academics-batches"] },
  reception: { userId: "r1", role: "reception",    schoolId: "S1", permissions: ["students"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", permissions: PAGES },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

fake.seed("students", "s1", { schoolId: "S1", class: "Playgroup", status: "active" });
fake.seed("students", "s2", { schoolId: "S1", class: "Playgroup", status: "active" });
fake.seed("classrooms", "room-a", { schoolId: "S1", name: "Room A", nameKey: "room a", capacity: 12, status: "Active" });
fake.seed("classrooms", "room-old", { schoolId: "S1", name: "Old Room", nameKey: "old room", capacity: 8, status: "Retired" });
fake.seed("classrooms", "room-s2", { schoolId: "S2", name: "Their Room", nameKey: "their room", capacity: 8, status: "Active" });

const app = express();
app.use(express.json());
app.use(require("../routes/academicsRoutes"));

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
const URL_ = "/api/academics/batches";
const morning = { code: "pg am", name: "Morning Batch", className: "Playgroup", startTime: "09:00", endTime: "12:00", capacity: 12, classroomId: "room-a" };
let morningId;

test("page holders see batches; only leaders may change them, and the page is told which", async () => {
  assert.equal((await call("reception", "GET", URL_)).status, 403);
  const t = await call("teacher", "GET", URL_);
  assert.equal(t.status, 200);
  assert.equal(t.body.canEdit, false);
  assert.equal((await call("teacher", "POST", URL_, morning)).status, 403);

  const a = await call("admin", "GET", URL_);
  assert.equal(a.body.canEdit, true);
  assert.deepEqual(a.body.classes, [{ name: "Playgroup", students: 2 }]);
  assert.deepEqual(a.body.rooms.map(r => r.name), ["Old Room", "Room A"], "this school's rooms only");
  assert.equal((await call("dev", "GET", URL_)).body.canEdit, true, "bypass roles may edit");
});

test("add a batch; the code is normalised and unique per school", async () => {
  const r = await call("admin", "POST", URL_, morning);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  morningId = r.body.batch.id;
  assert.equal(r.body.batch.code, "PG-AM");
  assert.equal(r.body.batch.classroomId, "room-a");

  const dup = await call("admin", "POST", URL_, { ...morning, code: "pg-am" });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, "DUPLICATE_CODE");
  assert.equal((await call("otherSchl", "POST", URL_, { ...morning, classroomId: "" })).status, 201, "another school may reuse the code");
});

test("bad input is refused with a reason", async () => {
  const bad = async over => (await call("admin", "POST", URL_, { ...morning, code: "X1", ...over })).body.code;
  assert.equal(await bad({ code: "no/slash" }), "BAD_CODE");
  assert.equal(await bad({ code: "" }), "BAD_CODE");
  assert.equal(await bad({ name: " " }), "NO_NAME");
  assert.equal(await bad({ className: "" }), "NO_CLASS");
  assert.equal(await bad({ startTime: "" }), "BAD_TIME");
  assert.equal(await bad({ endTime: "08:00" }), "BAD_TIME");
  assert.equal(await bad({ capacity: 0 }), "BAD_CAPACITY");
  assert.equal(await bad({ capacity: 501 }), "BAD_CAPACITY");
});

test("a room must be this school's, and active when newly chosen", async () => {
  const bad = async classroomId => (await call("admin", "POST", URL_, { ...morning, code: "R1", classroomId })).body.code;
  assert.equal(await bad("room-s2"), "BAD_ROOM");
  assert.equal(await bad("nope"), "BAD_ROOM");
  assert.equal(await bad("room-old"), "ROOM_RETIRED");
  const none = await call("admin", "POST", URL_, { ...morning, code: "PG-PM", startTime: "13:00", endTime: "16:00", classroomId: "" });
  assert.equal(none.status, 201, "a room is optional");
});

test("a batch keeps a room that has since retired, and edits keep untouched fields", async () => {
  fake.seed("classrooms", "room-a", { schoolId: "S1", name: "Room A", nameKey: "room a", capacity: 12, status: "Retired" });
  const r = await call("admin", "PUT", `${URL_}/${morningId}`, { capacity: 10 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.batch.capacity, 10);
  assert.equal(r.body.batch.classroomId, "room-a");
  assert.equal(r.body.batch.code, "PG-AM");
  fake.seed("classrooms", "room-a", { schoolId: "S1", name: "Room A", nameKey: "room a", capacity: 12, status: "Active" });
});

test("a room named by a batch cannot be deleted from Classroom Allocation", async () => {
  const r = await call("admin", "DELETE", "/api/academics/classrooms/room-a");
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "ROOM_IN_USE");
  assert.match(r.body.error, /1 batch names this room/);
});

test("never across schools; delete", async () => {
  assert.equal((await call("otherSchl", "PUT", `${URL_}/${morningId}`, { capacity: 3 })).status, 404);
  assert.equal((await call("otherSchl", "DELETE", `${URL_}/${morningId}`)).status, 404);
  assert.equal((await call("otherSchl", "GET", URL_)).body.batches.length, 1);
  assert.equal((await call("teacher", "DELETE", `${URL_}/${morningId}`)).status, 403);

  assert.equal((await call("admin", "DELETE", `${URL_}/${morningId}`)).status, 200);
  assert.equal((await call("admin", "GET", URL_)).body.batches.some(b => b.id === morningId), false);
  assert.equal((await call("admin", "DELETE", "/api/academics/classrooms/room-a")).status, 200, "free once no batch names it");
});
