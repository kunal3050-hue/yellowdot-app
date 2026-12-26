/**
 * classroomAllocation.test.js — Classroom Allocation · rooms and their classes
 *
 * Rooms are managed on the page; each allocation books an active room of
 * this school for a class. Only staff holding the
 * "academics-classroom-allocation" page get in, room names are unique, a
 * room is never double-booked, and no allocation is left pointing at a
 * retired or deleted room.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller. The real service runs against the in-memory fake.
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

const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Admin", permissions: ["academics-classroom-allocation"] },
  teacherPg: { userId: "t1", role: "center_admin", schoolId: "S1", name: "Priya", permissions: ["academics-teacher-allocation"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Other", permissions: ["academics-classroom-allocation"] },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera" },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

fake.seed("students", "s1", { schoolId: "S1", class: "Daycare", status: "active" });
fake.seed("students", "s2", { schoolId: "S1", class: "Daycare", status: "active" });
fake.seed("students", "s3", { schoolId: "S1", class: "LKG", status: "active" });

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
const ROOMS = "/api/academics/classrooms";
const ALLOC = "/api/academics/classroom-allocations";
let room1, hall, morning;

test("only staff holding the page get in, to rooms and allocations alike", async () => {
  for (const who of ["teacherPg", "parent"]) {
    assert.equal((await call(who, "GET", ALLOC)).status, 403, who);
    assert.equal((await call(who, "POST", ROOMS, { name: "Room 9", capacity: 10 })).status, 403, who);
  }
  const ok = await call("admin", "GET", ALLOC);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.rooms, []);
  assert.deepEqual(ok.body.classes, [{ name: "Daycare", students: 2 }, { name: "LKG", students: 1 }]);
});

test("rooms: add, unique names whatever the case, valid capacity", async () => {
  const r = await call("admin", "POST", ROOMS, { name: "  Room   1 ", capacity: 15 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.room.name, "Room 1");
  room1 = r.body.room.id;
  hall = (await call("admin", "POST", ROOMS, { name: "Daycare Hall", capacity: 30 })).body.room.id;

  const dup = await call("admin", "POST", ROOMS, { name: "room 1", capacity: 5 });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, "DUPLICATE_ROOM");
  for (const capacity of [0, -3, 2.5, "ten", 501, undefined]) {
    assert.equal((await call("admin", "POST", ROOMS, { name: "Room X", capacity })).body.code, "BAD_CAPACITY", String(capacity));
  }
  assert.equal((await call("admin", "POST", ROOMS, { name: " ", capacity: 5 })).body.code, "NO_NAME");
});

test("allocate a room to a class, then read it back", async () => {
  const r = await call("admin", "POST", ALLOC, { classroomId: room1, className: "Daycare", startTime: "09:00", endTime: "12:00" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  morning = r.body.allocation.id;
  assert.equal(r.body.allocation.roomName, "Room 1");
  const list = (await call("admin", "GET", ALLOC)).body;
  assert.equal(list.allocations.length, 1);
  assert.equal(list.rooms.length, 2);
});

test("a room is never double-booked, nor allocated twice to one class", async () => {
  const clash = await call("admin", "POST", ALLOC, { classroomId: room1, className: "LKG", startTime: "11:00", endTime: "13:00" });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.code, "TIME_CLASH");
  assert.match(clash.body.error, /Room 1 is booked for Daycare/);
  assert.equal((await call("admin", "POST", ALLOC, { classroomId: room1, className: "LKG", startTime: "12:00", endTime: "15:00" })).status, 201);
  assert.equal((await call("admin", "POST", ALLOC, { classroomId: room1, className: "daycare " })).body.code, "DUPLICATE");
  // Another room at the same time is fine.
  assert.equal((await call("admin", "POST", ALLOC, { classroomId: hall, className: "LKG", startTime: "09:00", endTime: "12:00" })).status, 201);
});

test("only this school's active rooms can be allocated", async () => {
  const theirs = (await call("otherSchl", "POST", ROOMS, { name: "Their Room", capacity: 10 })).body.room.id;
  for (const classroomId of [theirs, "nope", undefined]) {
    assert.equal((await call("admin", "POST", ALLOC, { classroomId, className: "Daycare" })).body.code, "BAD_ROOM", String(classroomId));
  }
  const spare = (await call("admin", "POST", ROOMS, { name: "Spare", capacity: 8, status: "Retired" })).body.room.id;
  assert.equal((await call("admin", "POST", ALLOC, { classroomId: spare, className: "Daycare" })).body.code, "ROOM_RETIRED");
});

test("renaming a room renames it on its allocations", async () => {
  const r = await call("admin", "PUT", `${ROOMS}/${room1}`, { name: "Sunflower Room" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.room.capacity, 15, "unchanged fields are kept");
  const names = (await call("admin", "GET", ALLOC)).body.allocations.filter(a => a.classroomId === room1).map(a => a.roomName);
  assert.deepEqual([...new Set(names)], ["Sunflower Room"]);
});

test("a room in use can be neither retired nor deleted", async () => {
  const retire = await call("admin", "PUT", `${ROOMS}/${room1}`, { status: "Retired" });
  assert.equal(retire.status, 409);
  assert.equal(retire.body.code, "ROOM_IN_USE");
  assert.equal((await call("admin", "DELETE", `${ROOMS}/${room1}`)).body.code, "ROOM_IN_USE");

  // With its allocations inactive it may retire, but still not be deleted.
  for (const a of (await call("admin", "GET", ALLOC)).body.allocations.filter(x => x.classroomId === room1)) {
    assert.equal((await call("admin", "PUT", `${ALLOC}/${a.id}`, { status: "Inactive" })).status, 200);
  }
  assert.equal((await call("admin", "PUT", `${ROOMS}/${room1}`, { status: "Retired" })).status, 200);
  assert.equal((await call("admin", "DELETE", `${ROOMS}/${room1}`)).body.code, "ROOM_IN_USE");
});

test("an unallocated room can be deleted", async () => {
  const id = (await call("admin", "POST", ROOMS, { name: "Temp", capacity: 4 })).body.room.id;
  assert.equal((await call("admin", "DELETE", `${ROOMS}/${id}`)).status, 200);
  assert.equal((await call("admin", "GET", ALLOC)).body.rooms.some(r => r.id === id), false);
});

test("never across schools", async () => {
  assert.equal((await call("otherSchl", "PUT", `${ALLOC}/${morning}`, { status: "Inactive" })).status, 404);
  assert.equal((await call("otherSchl", "DELETE", `${ALLOC}/${morning}`)).status, 404);
  assert.equal((await call("otherSchl", "PUT", `${ROOMS}/${hall}`, { name: "Mine" })).status, 404);
  assert.equal((await call("otherSchl", "DELETE", `${ROOMS}/${hall}`)).status, 404);
  const theirs = (await call("otherSchl", "GET", ALLOC)).body;
  assert.deepEqual(theirs.allocations, []);
  assert.deepEqual(theirs.rooms.map(r => r.name), ["Their Room"]);
});

test("remove an allocation", async () => {
  assert.equal((await call("admin", "DELETE", `${ALLOC}/${morning}`)).status, 200);
  assert.equal((await call("admin", "GET", ALLOC)).body.allocations.some(a => a.id === morning), false);
});
