/**
 * gateMarksRegister.test.js — one answer to "was this child here today"
 *
 * The Gate Register and the Attendance page each recorded a child's presence,
 * in different collections, and neither read the other:
 *
 *   attendance/{ATT-date-studentId}   the register
 *   parentAttendance/{PATT-...}       the gate log
 *
 * That was not merely two screens. parentAttendanceViewService — the parent
 * app's attendance view — says in its own header that it "does NOT create a
 * parallel attendance system" and reads the register only. So a child checked
 * in at the gate appeared to their family as NotMarked, with 0% for the month.
 *
 * The gate log keeps its own job: who brought the child, through which gate,
 * with the selfie and the GPS. None of that belongs on a register row. What it
 * no longer does is hold a second, private opinion about attendance.
 *
 * What is asserted:
 *   1. A gate check-in marks the child Present on the register.
 *   2. A gate check-out stamps checkOut on that same register row.
 *   3. The gate event keeps its own fields, and records whether it synced.
 *   4. A register failure does NOT lose the gate event — that is the
 *      safeguarding record — but it is flagged rather than swallowed.
 *   5. Both write the school's day, so they cannot land on different dates.
 */

const test   = require("node:test");
const assert = require("node:assert");

const db                 = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const gate               = require("../services/parentAttendanceService");
const attendance         = require("../services/attendanceService");
const { schoolToday }    = require("../utils/schoolDate");

const CTX = { schoolId: "school-a", centerId: "centre-1", actorUserId: "user-gate" };

function withFakeDb(fn) {
  const saved = { collection: db.collection, runTransaction: db.runTransaction, batch: db.batch };
  const fake = createFakeFirestore();
  db.collection = fake.collection;
  db.runTransaction = fake.runTransaction;
  db.batch = fake.batch;
  return (async () => {
    try { return await fn(fake); } finally { Object.assign(db, saved); }
  })();
}

const checkIn = (over = {}) => gate.record({
  studentId: "YD001", studentName: "Aarav Amit Raja",
  parentName: "Amit Raja", relation: "Father",
  action: "Check_In", gate: "Main", attendanceMethod: "Parent_QR",
  selfieImage: "selfie.jpg", gps: "19.0,72.8", ...over,
}, CTX);

test("a gate check-in marks the child Present on the register", () => withFakeDb(async () => {
  await checkIn();

  const rows = await attendance.getAttendance({ date: schoolToday(), schoolId: CTX.schoolId });
  const entry = (rows.entries || rows || []).find(e => e.studentId === "YD001");

  assert.ok(entry, "the gate check-in never reached the register — this is the bug");
  assert.strictEqual(entry.status, "Present");
  assert.ok(entry.checkIn, "the register row has no check-in time");
}));

test("a gate check-out stamps the same register row, not a new one", () => withFakeDb(async () => {
  await checkIn();
  await checkIn({ action: "Check_Out", parentName: "Priya Raja", relation: "Mother" });

  const rows = await attendance.getAttendance({ date: schoolToday(), schoolId: CTX.schoolId });
  const mine = (rows.entries || rows || []).filter(e => e.studentId === "YD001");

  assert.strictEqual(mine.length, 1, "check-out created a second register row");
  assert.ok(mine[0].checkOut, "the check-out never reached the register");
}));

test("the gate keeps its own record, and says whether it synced", () => withFakeDb(async () => {
  const event = await checkIn();

  // The fields that justify this collection existing at all.
  assert.strictEqual(event.parentName, "Amit Raja");
  assert.strictEqual(event.relation, "Father");
  assert.strictEqual(event.gate, "Main");
  assert.strictEqual(event.selfieImage, "selfie.jpg");

  const stored = await gate.getAll({ date: schoolToday(), schoolId: CTX.schoolId });
  assert.strictEqual(stored.length, 1, "the gate log lost its event");
  assert.strictEqual(stored[0].registerSynced, true);
}));

test("a register failure flags the event instead of losing it", () => withFakeDb(async () => {
  const real = attendance.markAttendance;
  attendance.markAttendance = async () => { throw new Error("firestore unavailable"); };
  try {
    const event = await checkIn();

    // The safeguarding record survives: who took the child is never dropped
    // because the register was briefly unreachable.
    const stored = await gate.getAll({ date: schoolToday(), schoolId: CTX.schoolId });
    assert.strictEqual(stored.length, 1, "the gate event was lost with the register write");
    assert.strictEqual(event.registerSynced, false);
    assert.match(stored[0].registerSyncError || "", /unavailable/);
  } finally {
    attendance.markAttendance = real;
  }
}));

test("both sides date the event with the school's day", () => withFakeDb(async () => {
  const event = await checkIn();
  assert.strictEqual(event.date, schoolToday(),
    "the gate dated the event in UTC, so before 05:30 IST it would miss the register row entirely");
}));
