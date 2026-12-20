/**
 * medicationReminders.test.js — staff are reminded when a dose falls due
 *
 * Due from 5 minutes before, overdue from 30 minutes after if still not
 * recorded, never for a recorded or stopped dose, never twice, and doses at
 * the same time in the same centre arrive as one alert.
 */
const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const rem = require("../services/medicationReminders");

const DAY = "2026-12-21";
const at  = hhmm => new Date(`${DAY}T${hhmm}:00+05:30`);   // school time

function withFakeDb(fn) {
  const saved = { collection: db.collection, runTransaction: db.runTransaction };
  const fake = createFakeFirestore();
  db.collection = fake.collection;
  db.runTransaction = fake.runTransaction;
  return (async () => { try { return await fn(fake); } finally { Object.assign(db, saved); } })();
}

const REQ = {
  schoolId: "school-a", centerId: "A", studentName: "Aarav", medicineName: "Calpol", dosage: "5 ml",
  times: ["14:00"], startDate: DAY, endDate: DAY, status: "active",
};
const run = async (hhmm) => {
  const sent = [];
  await rem.runOnce({ now: at(hhmm), notify: async g => { sent.push(g); } });
  return sent;
};

test("the stage follows the clock", () => {
  assert.equal(rem.stageFor("14:00", "13:54"), null);
  assert.equal(rem.stageFor("14:00", "13:55"), "due");
  assert.equal(rem.stageFor("14:00", "14:29"), "due");
  assert.equal(rem.stageFor("14:00", "14:30"), "overdue");
  assert.equal(rem.stageFor("14:00", "16:59"), "overdue");
  assert.equal(rem.stageFor("14:00", "17:00"), null);
  assert.equal(rem.schoolHHMM(at("09:05")), "09:05");
});

test("a dose is reminded once when due and once when overdue, never more", () => withFakeDb(async (fake) => {
  fake.seed("medicationRequests", "r1", REQ);
  assert.deepEqual(await run("13:50"), []);
  const due = await run("13:56");
  assert.equal(due.length, 1);
  assert.equal(due[0].stage, "due");
  assert.equal(due[0].time, "14:00");
  assert.equal(due[0].doses[0].studentName, "Aarav");
  assert.deepEqual(await run("14:05"), []);                 // already reminded
  const late = await run("14:31");
  assert.equal(late[0].stage, "overdue");
  assert.deepEqual(await run("14:40"), []);
  assert.equal(fake.all("medicationReminders").length, 2);
}));

test("a recorded dose, a stopped request and another day are never reminded", () => withFakeDb(async (fake) => {
  fake.seed("medicationRequests", "r1", REQ);
  fake.seed("medicationDoses", `r1__${DAY}__1400`, { status: "given" });
  fake.seed("medicationRequests", "r2", { ...REQ, status: "cancelled" });
  fake.seed("medicationRequests", "r3", { ...REQ, startDate: "2026-12-22", endDate: "2026-12-22" });
  assert.deepEqual(await run("14:00"), []);
  assert.deepEqual(await run("14:35"), []);
}));

test("a dose first seen when already overdue gets only the overdue reminder; stale ones none", () => withFakeDb(async (fake) => {
  fake.seed("medicationRequests", "r1", REQ);
  fake.seed("medicationRequests", "r2", { ...REQ, times: ["09:00"] });
  const sent = await run("14:45");
  assert.deepEqual(sent.map(g => [g.time, g.stage]), [["14:00", "overdue"]]);
}));

test("doses at the same time and centre are one alert; other centres and schools apart", () => withFakeDb(async (fake) => {
  fake.seed("medicationRequests", "r1", REQ);
  fake.seed("medicationRequests", "r2", { ...REQ, studentName: "Mira", medicineName: "Cough syrup" });
  fake.seed("medicationRequests", "r3", { ...REQ, centerId: "B", studentName: "Kabir" });
  fake.seed("medicationRequests", "r4", { ...REQ, schoolId: "school-b", studentName: "Zoya" });
  const sent = await run("14:00");
  const shape = sent.map(g => [g.schoolId, g.centerId, g.doses.map(d => d.studentName).sort().join("+")]).sort();
  assert.deepEqual(shape, [["school-a", "A", "Aarav+Mira"], ["school-a", "B", "Kabir"], ["school-b", "A", "Zoya"]]);
}));

test("a pass that fails is logged; tick never throws and the timer lives on", () => withFakeDb(async (fake) => {
  fake.seed("medicationRequests", "r1", REQ);
  const saved = db.collection;
  db.collection = () => { throw new Error("boom"); };
  try { assert.deepEqual(await rem.tick(), []); } finally { db.collection = saved; }
}));
