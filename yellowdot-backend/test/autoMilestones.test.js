/**
 * autoMilestones.test.js — milestones nobody has to press a button for
 *
 * First Day / 30 Days / 100 Days fire from the register write that makes the
 * child's attended-day count exactly the threshold (Present or Late), once.
 * Children already past a threshold when this shipped get nothing for it
 * ("start fresh"). Birthdays come from a morning pass over every active
 * child, school day or not, once a year.
 */
const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection     = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch          = fake.batch;

// Capture parent alerts instead of sending them.
const notif = require("../services/notificationService");
const sent = [];
notif.notifyAsync    = (fn) => fn();
notif.fireForStudent = async (studentId, schoolId, payload) => { sent.push({ studentId, schoolId, ...payload }); };

const milestones = require("../services/milestoneService");
const scheduler  = require("../services/milestoneScheduler");
const controller = require("../controllers/attendanceController");

const S = "S1";
let day = 0;
/** Seed `n` attended register rows for a child, on distinct past dates. */
function seedAttended(studentId, n, status = "Present") {
  for (let i = 0; i < n; i++) {
    day += 1;
    const d = new Date(Date.UTC(2025, 0, 1) + day * 86400000).toISOString().slice(0, 10);
    fake.seed("attendance", `ATT-${d}-${studentId}`, { schoolId: S, studentId, date: d, status });
  }
}
const entriesFor = (studentId) =>
  fake.all("journeyEntries").filter(e => e.studentId === studentId && e.kind === "milestone");

function seedStudent(id, extra = {}) {
  fake.seed("students", id, { studentId: id, studentName: `Child ${id}`, schoolId: S, status: "Active", ...extra });
}

test("birthday dates are read as written: ISO, DD/MM/YYYY, and Feb 29 in other years", () => {
  assert.equal(milestones.isBirthdayOn("2022-03-05", "2026-03-05"), true);
  assert.equal(milestones.isBirthdayOn("05/03/2022", "2026-03-05"), true);   // 5 March, not May 3
  assert.equal(milestones.isBirthdayOn("05/03/2022", "2026-05-03"), false);
  assert.equal(milestones.isBirthdayOn("2020-02-29", "2026-02-28"), true);
  assert.equal(milestones.isBirthdayOn("2020-02-29", "2028-02-28"), false);  // leap year: the 29th
  assert.equal(milestones.isBirthdayOn("", "2026-03-05"), false);
  assert.equal(milestones.isBirthdayOn("garbage", "2026-03-05"), false);
});

test("the first attended day posts First Day once; re-marking the same day posts nothing", async () => {
  seedStudent("A1");
  seedAttended("A1", 1);
  const first = await milestones.onAttendanceMarked({ studentId: "A1", schoolId: S, status: "Present", date: "2026-06-01" });
  assert.equal(first.length, 1);
  assert.equal(first[0].milestoneId ?? entriesFor("A1")[0].milestoneId, "first_day");
  assert.equal(sent.filter(n => n.studentId === "A1").length, 1);

  const again = await milestones.onAttendanceMarked({ studentId: "A1", schoolId: S, status: "Present", date: "2026-06-01" });
  assert.equal(again.length, 0);
  assert.equal(entriesFor("A1").length, 1);
});

test("Late counts as attended: the 30th day, half of them late, posts 30 Days", async () => {
  seedStudent("A2");
  seedAttended("A2", 15, "Present");
  seedAttended("A2", 15, "Late");
  const out = await milestones.onAttendanceMarked({ studentId: "A2", schoolId: S, status: "Late", date: "2026-06-02" });
  assert.equal(out.length, 1);
  assert.equal(entriesFor("A2")[0].milestoneId, "day_30");
  assert.equal(entriesFor("A2")[0].autoDetected, true);
});

test("start fresh: a child already on day 46 gets nothing for days 1 or 30", async () => {
  seedStudent("A3");
  seedAttended("A3", 46);
  const out = await milestones.onAttendanceMarked({ studentId: "A3", schoolId: S, status: "Present", date: "2026-06-03" });
  assert.equal(out.length, 0);
  assert.equal(entriesFor("A3").length, 0);
});

test("an Absent mark never runs the check", async () => {
  seedStudent("A4");
  seedAttended("A4", 1);
  const out = await milestones.onAttendanceMarked({ studentId: "A4", schoolId: S, status: "Absent", date: "2026-06-04" });
  assert.equal(out.length, 0);
  assert.equal(entriesFor("A4").length, 0);
});

test("teacher mark and gate check-in landing together post the milestone once", async () => {
  seedStudent("A5");
  seedAttended("A5", 100);
  const [a, b] = await Promise.all([
    milestones.onAttendanceMarked({ studentId: "A5", schoolId: S, status: "Present", date: "2026-06-05" }),
    milestones.onAttendanceMarked({ studentId: "A5", schoolId: S, status: "Present", date: "2026-06-05" }),
  ]);
  assert.equal(a.length + b.length, 1);
  assert.equal(entriesFor("A5").length, 1);
  assert.equal(entriesFor("A5")[0].milestoneId, "day_100");
});

test("a failure inside the check is logged, never thrown at the attendance caller", async () => {
  const realGet = db.collection;
  db.collection = (name) => { if (name === "students") throw new Error("boom"); return realGet(name); };
  try {
    const out = await milestones.onAttendanceMarked({ studentId: "A6", schoolId: S, status: "Present", date: "2026-06-06" });
    assert.deepEqual(out, []);
  } finally { db.collection = realGet; }
});

test("POST /api/attendance/mark posts First Day for a child's first register entry", async () => {
  seedStudent("A7");
  const req = {
    user: { role: "teacher", schoolId: S, userId: "t1", centerId: "" },
    body: { studentId: "A7", studentName: "Child A7", status: "Present", date: "2026-06-07" },
    query: {}, params: {},
  };
  let body;
  const res = { status() { return this; }, json(b) { body = b; return this; } };
  await controller.markAttendance(req, res);
  assert.equal(body.success, true);
  for (let i = 0; i < 50 && entriesFor("A7").length === 0; i++) await new Promise(r => setImmediate(r));
  assert.equal(entriesFor("A7").length, 1);
  assert.equal(entriesFor("A7")[0].milestoneId, "first_day");
});

// 09:00 IST on 10 March 2026 = 03:30 UTC.
const MORNING = new Date("2026-03-10T03:30:00Z");
const DAWN    = new Date("2026-03-10T01:00:00Z");   // 06:30 IST, before the pass

test("birthdays: nothing before the morning window", async () => {
  seedStudent("B1", { dob: "2022-03-10" });
  scheduler._reset();
  assert.deepEqual(await scheduler.runOnce({ now: DAWN }), []);
  assert.equal(entriesFor("B1").length, 0);
});

test("birthdays: the morning pass posts for active children born today, and only them", async () => {
  seedStudent("B2", { dob: "10/03/2021" });                       // DD/MM/YYYY
  seedStudent("B3", { dob: "2022-03-10", status: "Withdrawn" });  // left the school
  seedStudent("B4", { dob: "2022-03-11" });                       // tomorrow
  scheduler._reset();
  const out = await scheduler.runOnce({ now: MORNING });
  const ids = out.map(e => e.studentId).sort();
  assert.deepEqual(ids, ["B1", "B2"]);
  assert.equal(entriesFor("B1")[0].milestoneId, "birthday_2026");
  assert.equal(entriesFor("B3").length, 0);
  assert.equal(entriesFor("B4").length, 0);
  assert.ok(sent.some(n => n.studentId === "B2" && n.milestoneFlag));
});

test("birthdays: a restart and a second pass the same day post nothing twice", async () => {
  assert.deepEqual(await scheduler.runOnce({ now: MORNING }), []);   // same process: already done
  scheduler._reset();                                                // a restart forgets that
  assert.deepEqual(await scheduler.runOnce({ now: MORNING }), []);   // the claims still hold
  assert.equal(entriesFor("B1").length, 1);
  assert.equal(entriesFor("B2").length, 1);
});
