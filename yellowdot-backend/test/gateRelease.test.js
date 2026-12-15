/**
 * gateRelease.test.js — who may take a child out of school.
 *
 * Runs the real controllers and services against the in-memory Firestore, so
 * what is tested is the rule the server enforces and not what a screen offers.
 */
const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const gateCtrl = require("../controllers/parentAttendanceController");
const secCtrl  = require("../controllers/securityController");
const attCtrl  = require("../controllers/attendanceController");
const gateSvc  = require("../services/parentAttendanceService");
const notif    = require("../services/notificationService");
const { MAX_PHOTO_CHARS } = require("../utils/photo");
const { schoolToday } = require("../utils/schoolDate");

notif.notifyAsync = () => {};

const STAFF  = { role: "teacher", userId: "u-t", name: "Meera", schoolId: "school-A", centerId: "c1" };
const PARENT = { role: "parent", userId: "u-p", schoolId: "school-A", student: { studentId: "YD1" } };
const PHOTO  = "data:image/jpeg;base64,AAAA";

function run(fn) {
  return async () => {
    const saved = { collection: db.collection, runTransaction: db.runTransaction, batch: db.batch };
    const fake = createFakeFirestore();
    Object.assign(db, { collection: fake.collection, runTransaction: fake.runTransaction, batch: fake.batch });
    fake.seed("students", "YD1", { studentId: "YD1", studentName: "Aarav", class: "Nursery", schoolId: "school-A", centerId: "c1" });
    fake.seed("students", "YD2", { studentId: "YD2", studentName: "Other", class: "Nursery", schoolId: "school-B", centerId: "c9" });
    const person = (id, over) => fake.seed("pickupLogs", id, {
      entryId: id, type: "authorization", studentId: "YD1", pickupName: "Priya", relation: "Mother",
      photoUrl: "priya.jpg", status: "Active", schoolId: "school-A", ...over,
    });
    person("AUTH-1", {});
    person("AUTH-2", { pickupName: "Old Driver", status: "Inactive" });
    person("AUTH-3", { pickupName: "Stranger", studentId: "YD9" });
    try { await fn(fake); } finally { Object.assign(db, saved); }
  };
}

async function call(handler, user, { body = {}, params = {}, query = {} } = {}) {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ user, body, params, query }, res);
  return res;
}
const gate = (body, user = STAFF) => call(gateCtrl.createParentAttendance, user, { body: {
  studentId: "YD1", studentName: "Aarav", selfieImage: "staff-checkout", faceDetected: "true", ...body } });
const checkOut = (body) => gate({ action: "Check_Out", ...body });
const request = (fake, id, over = {}) => fake.seed("pickupRequests", id, {
  requestId: id, studentId: "YD1", studentName: "Aarav", personName: "Neighbour", relation: "Neighbour",
  personPhoto: PHOTO, status: "approved", schoolId: "school-A", centerId: "c1",
  createdAt: new Date().toISOString(), ...over });

test("an active pickup person can collect, and the log uses the stored record", run(async (fake) => {
  const res = await checkOut({ pickupPersonId: "AUTH-1", parentName: "Someone Else" });
  assert.equal(res.code, 200);
  const [event] = fake.all("parentAttendance");
  assert.equal(event.parentName, "Priya");
  assert.equal(event.selfieImage, "priya.jpg");
  const [history] = fake.all("pickupHistory").concat(fake.all("pickupLogs").filter(d => d.type !== "authorization"));
  assert.ok(history, "the handover must be in Pickup History");
}));

for (const [what, body] of [
  ["nobody named",                     {}],
  ["a made-up name",                   { parentName: "Mr X" }],
  ["an inactive person",               { pickupPersonId: "AUTH-2" }],
  ["another child's pickup person",    { pickupPersonId: "AUTH-3" }],
  ["an inactive person by name",       { parentName: "Old Driver" }],
]) {
  test(`check-out is refused for ${what}`, run(async (fake) => {
    const res = await checkOut(body);
    assert.equal(res.code, 403);
    assert.equal(fake.all("parentAttendance").length, 0, "nothing may be recorded");
  }));
}

test("an older app build that sends only the name still works", run(async () => {
  assert.equal((await checkOut({ parentName: "Priya" })).code, 200);
}));

test("a parent approval releases the child once, and only once", run(async (fake) => {
  request(fake, "PKR-1");
  assert.equal((await checkOut({ pickupRequestId: "PKR-1" })).code, 200);
  assert.equal(fake.peek("pickupRequests", "PKR-1").status, "completed");
  const again = await checkOut({ pickupRequestId: "PKR-1" });
  assert.equal(again.code, 409);
  assert.match(again.body.error, /already been used/);
  assert.equal(fake.all("parentAttendance").length, 1);
}));

test("yesterday's approval is refused and is not listed as approved", run(async (fake) => {
  request(fake, "PKR-1", { createdAt: new Date(Date.now() - 86400000).toISOString() });
  const res = await checkOut({ pickupRequestId: "PKR-1" });
  assert.equal(res.code, 409);
  assert.match(res.body.error, /earlier day/);
  const list = await call(secCtrl.getPickupRequests, STAFF, { query: { status: "approved" } });
  assert.equal(list.body.requests.length, 0);
}));

for (const status of ["pending", "rejected"]) {
  test(`a ${status} request does not release the child`, run(async (fake) => {
    request(fake, "PKR-1", { status });
    assert.equal((await checkOut({ pickupRequestId: "PKR-1" })).code, 409);
  }));
}

test("an approval for one child cannot release another", run(async (fake) => {
  request(fake, "PKR-1", { studentId: "YD9" });
  assert.equal((await checkOut({ pickupRequestId: "PKR-1" })).code, 404);
  assert.equal(fake.peek("pickupRequests", "PKR-1").status, "approved");
}));

test("the approval survives if the check-out fails to save", run(async (fake) => {
  request(fake, "PKR-1");
  const real = gateSvc.record;
  gateSvc.record = async () => { throw new Error("firestore unavailable"); };
  try { assert.equal((await checkOut({ pickupRequestId: "PKR-1" })).code, 500); }
  finally { gateSvc.record = real; }
  assert.equal(fake.peek("pickupRequests", "PKR-1").status, "approved");
}));

test("staff can ask, but only the child's parent can answer", run(async (fake) => {
  for (const role of ["teacher", "admin", "developer"]) {
    request(fake, "PKR-1", { status: "pending" });
    for (const h of [secCtrl.approvePickupRequest, secCtrl.rejectPickupRequest]) {
      assert.equal((await call(h, { ...STAFF, role }, { params: { id: "PKR-1" } })).code, 403);
    }
  }
  const other = { ...PARENT, student: { studentId: "YD9" } };
  assert.equal((await call(secCtrl.approvePickupRequest, other, { params: { id: "PKR-1" } })).code, 403);
  assert.equal((await call(secCtrl.approvePickupRequest, PARENT, { params: { id: "PKR-1" } })).code, 200);
  assert.equal(fake.peek("pickupRequests", "PKR-1").status, "approved");
}));

test("another school's child cannot be touched at this gate", run(async () => {
  assert.equal((await gate({ studentId: "YD2", action: "Check_In", parentName: "X" })).code, 404);
  const ask = await call(secCtrl.createPickupRequest, STAFF, { body: { studentId: "YD2", studentName: "Other", personPhoto: PHOTO } });
  assert.equal(ask.code, 404);
  assert.equal((await call(attCtrl.processQRScan, STAFF, { body: { qrData: "YD-YD2" } })).code, 404);
}));

test("a big photo is kept whole or refused, never cut short", run(async (fake) => {
  const ask = (personPhoto) => call(secCtrl.createPickupRequest, STAFF, { body: { studentId: "YD1", studentName: "Aarav", personPhoto } });
  const big = "x".repeat(120_000);
  assert.equal((await ask(big)).code, 200);
  assert.equal(fake.all("pickupRequests")[0].personPhoto.length, big.length);
  assert.equal((await ask("x".repeat(MAX_PHOTO_CHARS + 1))).code, 413);
}));

test("a QR scan checks in, then asks who is collecting, and never checks out", run(async (fake) => {
  const scan = () => call(attCtrl.processQRScan, STAFF, { body: { qrData: "YD-YD1" } });
  assert.equal((await scan()).body.action, "checkin");
  assert.equal(fake.all("parentAttendance").length, 1, "the gate log must have the arrival too");
  const second = await scan();
  assert.equal(second.body.action, "choose_collector");
  assert.equal(second.body.student.studentId, "YD1");
  const row = fake.peek("attendance", `ATT-${schoolToday()}-YD1`);
  assert.equal(row.checkOut, "");
  assert.equal(row.class, "Nursery");
  await checkOut({ pickupPersonId: "AUTH-1" });
  assert.equal((await scan()).body.action, "already_out");
}));

test("one child's attendance is that child's, across days", run(async (fake) => {
  const row = (id, studentId, date) => fake.seed("attendance", id, { entryId: id, studentId, studentName: studentId, date, status: "Present", schoolId: "school-A", centerId: "c1" });
  row("a", "YD1", "2026-01-05"); row("b", "YD1", "2026-01-06"); row("c", "YD3", schoolToday());
  const mine = await call(attCtrl.getAttendance, STAFF, { query: { studentId: "YD1", date: "" } });
  assert.deepEqual(mine.body.entries.map(e => e.date), ["2026-01-06", "2026-01-05"]);
  const today = await call(attCtrl.getAttendance, STAFF);
  assert.deepEqual(today.body.entries.map(e => e.studentId), ["YD3"]);
}));
