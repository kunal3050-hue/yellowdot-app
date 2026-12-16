/**
 * undoCheckIn.test.js — taking back a check-in tapped on the wrong child.
 *
 * It must leave no trace on the register or in the arrivals list, must not
 * disturb anything recorded before or since, and must keep the event itself.
 */

const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const gate       = require("../services/parentAttendanceService");
const attendance = require("../services/attendanceService");
const { schoolToday } = require("../utils/schoolDate");

const CTX = { schoolId: "school-a", centerId: "centre-1", actorUserId: "user-gate" };
const CHILD = { studentId: "YD001", studentName: "Aditi Rao" };

function withFakeDb(fn) {
  const saved = { collection: db.collection, runTransaction: db.runTransaction, batch: db.batch };
  const fake = createFakeFirestore();
  Object.assign(db, { collection: fake.collection, runTransaction: fake.runTransaction, batch: fake.batch });
  return (async () => {
    try { return await fn(fake); } finally { Object.assign(db, saved); }
  })();
}

const checkIn  = (over = {}) => gate.record({ ...CHILD, parentName: "Staff", action: "Check_In", ...over }, CTX);
const gateLog  = () => gate.getAll({ date: schoolToday(), schoolId: CTX.schoolId });
const register = async () => (await attendance.getAttendance({ date: schoolToday(), schoolId: CTX.schoolId })).entries;
const refused  = (status) => (e) => e instanceof gate.UndoRefused && e.status === status;

test("undo clears the arrival everywhere, and keeps the event marked", () => withFakeDb(async (fake) => {
  const event = await checkIn();
  await gate.undoCheckIn(event.entryId, CTX);

  assert.equal((await gateLog()).length, 0);
  assert.equal((await register()).length, 0);
  const [kept] = fake.all("parentAttendance");
  assert.ok(kept.undoneAt);
  assert.equal(kept.undoneBy, "user-gate");
}));

test("undo puts back an absence marked before the mistake", () => withFakeDb(async () => {
  await attendance.markAttendance({ ...CHILD, status: "Absent", date: schoolToday(), schoolId: CTX.schoolId });
  const event = await checkIn();
  await gate.undoCheckIn(event.entryId, CTX);

  const [row] = await register();
  assert.equal(row.status, "Absent");
  assert.equal(row.checkIn, "");
}));

test("undo leaves the register alone if someone has marked it since", () => withFakeDb(async () => {
  const event = await checkIn();
  await new Promise(r => setTimeout(r, 5));
  await attendance.markAttendance({ ...CHILD, status: "Late", date: schoolToday(), schoolId: CTX.schoolId });
  await gate.undoCheckIn(event.entryId, CTX);
  assert.equal((await register())[0].status, "Late");
}));

test("undo is refused to another person, another school, and twice", () => withFakeDb(async () => {
  const event = await checkIn();
  await assert.rejects(gate.undoCheckIn(event.entryId, { ...CTX, actorUserId: "someone-else" }), refused(403));
  await assert.rejects(gate.undoCheckIn(event.entryId, { ...CTX, schoolId: "school-b" }), refused(404));
  await gate.undoCheckIn(event.entryId, CTX);
  await assert.rejects(gate.undoCheckIn(event.entryId, CTX), refused(409));
}));

test("undo is refused once the child has been collected", () => withFakeDb(async () => {
  const event = await checkIn();
  await new Promise(r => setTimeout(r, 5));
  const out = await checkIn({ action: "Check_Out" });
  await assert.rejects(gate.undoCheckIn(event.entryId, CTX), refused(409));
  await assert.rejects(gate.undoCheckIn(out.entryId, CTX), refused(409));
}));

test("undo is refused after two minutes", () => withFakeDb(async () => {
  const event = await checkIn();
  await db.collection("parentAttendance").doc(event.entryId)
    .update({ createdAt: new Date(Date.now() - 3 * 60 * 1000).toISOString() });
  await assert.rejects(gate.undoCheckIn(event.entryId, CTX), refused(409));
  assert.equal((await register())[0].status, "Present");
}));
