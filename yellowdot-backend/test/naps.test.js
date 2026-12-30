/**
 * naps.test.js — starting, undoing and ending naps, through the real routes in
 * server.js. Only `authenticate` is replaced; Firestore is the in-memory fake.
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

const CALLERS = {
  teacherA: { userId: "t1", role: "teacher", schoolId: "A", permissions: ["nap-tracker"] },
  otherA:   { userId: "t2", role: "teacher", schoolId: "A", permissions: ["nap-tracker"] },
  teacherB: { userId: "t3", role: "teacher", schoolId: "B", permissions: ["nap-tracker"] },
};
const authMiddleware = require("../middleware/authMiddleware");
authMiddleware.authenticate = (req, res, next) => {
  req.user = CALLERS[req.headers["x-as"]];
  return req.user ? next() : res.status(401).json({ error: "Authentication required." });
};

const notif = require("../services/notificationService");
const sent = [];
notif.fireForStudent = async (studentId, schoolId, payload) => { sent.push(`${studentId} ${payload.type}`); return []; };

const app = require("../server.js");
const svc = require("../services/napService");
const { schoolToday, schoolDaysAgo } = require("../utils/schoolDate");
const today = schoolToday(), yesterday = schoolDaysAgo(1);
const { NAP_STARTED, NAP_ENDED } = notif.TYPES;

let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [id, schoolId] of [["K1", "A"], ["K2", "A"], ["K3", "A"], ["K4", "A"], ["K5", "A"], ["KB", "B"]]) {
    fake.seed("students", id, { studentId: id, studentName: `Name ${id}`, class: "Nursery", schoolId, status: "Active" });
  }
});
test.after(() => { server.closeAllConnections?.(); server.close(); });
test.beforeEach(() => { sent.length = 0; svc.undoWindow.ms = 60; });

async function call(as, method, path, body) {
  const res = await fetch(base + path, {
    method, headers: { "x-as": as, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const start  = (body, as = "teacherA") => call(as, "POST", "/naps/start", body);
const wake   = (body, as = "teacherA") => call(as, "POST", "/naps/wakeup", body);
const undo   = (napIds, as = "teacherA") => call(as, "POST", "/naps/undo", { napIds });
const settle = (ms = 150) => new Promise(r => setTimeout(r, ms));
const open   = (id, over) => fake.seed("napLogs", id, { napId: id, studentId: "K5", studentName: "Name K5", schoolId: "A", date: today, startTime: new Date().toISOString(), status: "sleeping", createdAt: new Date().toISOString(), ...over });

test("several children start together, and a child already asleep is not started twice", async () => {
  const first = await start({ studentIds: ["K1", "K2"] });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.naps.map(n => [n.studentId, n.studentName, n.class, n.date]), [["K1", "Name K1", "Nursery", today], ["K2", "Name K2", "Nursery", today]]);
  const again = await start({ studentIds: ["K2", "K3"] });
  assert.deepEqual([again.body.naps.map(n => n.studentId), again.body.alreadyAsleep], [["K3"], 1]);
  assert.equal((await start({ student_id: "K1", student_name: "x", class: "y" })).status, 409);
  assert.equal(fake.all("napLogs").length, 3);
  await settle();
  assert.deepEqual(sent.sort(), ["K1", "K2", "K3"].map(k => `${k} ${NAP_STARTED}`));
});

test("an undone nap leaves no record and the parent hears nothing", async () => {
  const { naps } = (await start({ studentIds: ["K4"] })).body;
  assert.equal((await undo([naps[0].napId], "otherA")).status, 409);
  assert.equal((await undo([naps[0].napId])).status, 200);
  assert.equal(fake.peek("napLogs", naps[0].napId), null);
  await settle();
  assert.deepEqual(sent, []);
});

test("undo is refused once the parent has been told", async () => {
  const { naps } = (await start({ studentIds: ["K4"] })).body;
  await settle();
  assert.equal((await undo([naps[0].napId])).body.code, "TOO_LATE");
  assert.ok(fake.peek("napLogs", naps[0].napId));
});

test("waking twice keeps the first time and tells the parent once", async () => {
  open("W1");
  assert.equal((await wake({ napId: "W1", mood: "Calm" })).status, 200);
  const saved = fake.peek("napLogs", "W1");
  assert.equal((await wake({ napId: "W1", mood: "Cranky" })).body.code, "ALREADY_AWAKE");
  assert.deepEqual(fake.peek("napLogs", "W1"), saved);
  await settle(30);
  assert.deepEqual(sent, [`K5 ${NAP_ENDED}`]);
});

test("another school can neither end, undo nor start this school's naps", async () => {
  open("W2");
  assert.equal((await wake({ napId: "W2" }, "teacherB")).status, 404);
  assert.equal((await undo(["W2"], "teacherB")).status, 409);
  assert.equal(fake.peek("napLogs", "W2").status, "sleeping");
  assert.equal((await start({ studentIds: ["KB"] })).status, 404);
  assert.equal((await start({ studentIds: ["K1"] }, "teacherB")).status, 404);
  fake.collection("napLogs").doc("W2").delete();
});

test("a nap nobody ended yesterday is listed, needs its time, and is not news", async () => {
  open("Y1", { date: yesterday, startTime: `${yesterday}T13:00:00+05:30` });
  open("OLD", { date: schoolDaysAgo(8) });
  const ids = (await call("teacherA", "GET", "/naps/active")).body.map(n => n.napId);
  assert.ok(ids.includes("Y1") && !ids.includes("OLD"));

  assert.equal((await start({ studentIds: ["K5"] })).body.naps.length, 1, "it does not stop today's nap");
  await settle(); sent.length = 0;

  assert.equal((await wake({ napId: "Y1" })).body.code, "TIME_NEEDED");
  assert.equal((await wake({ napId: "Y1", endTime: `${today}T00:10:00+05:30` })).status, 400);
  assert.equal((await wake({ napId: "Y1", endTime: `${yesterday}T12:00:00+05:30` })).body.code, "BAD_ORDER");
  const ok = await wake({ napId: "Y1", startTime: `${yesterday}T12:30:00+05:30`, endTime: `${yesterday}T14:00:00+05:30` });
  assert.equal(ok.body.duration_minutes, 90);
  await settle(30);
  assert.deepEqual(sent, []);
});

test("a time that has not come, or is not a time, is refused", async () => {
  open("T1");
  assert.equal((await wake({ napId: "T1", endTime: new Date(Date.now() + 36e5).toISOString() })).body.code, "FUTURE_TIME");
  assert.equal((await wake({ napId: "T1", endTime: "soon" })).body.code, "BAD_TIME");
  assert.equal((await wake({ napId: 5 })).status, 400);
  assert.equal((await start({ studentIds: [] })).status, 400);
});

test("only children in school now are present", async () => {
  const row = (id, over) => fake.seed("attendance", id, { studentId: id, studentName: id, schoolId: "A", date: today, status: "Present", checkOut: "", ...over });
  row("K1"); row("K2", { status: "Late" }); row("K3", { status: "Absent" }); row("K4", { checkOut: "10:00:00" }); row("KB", { schoolId: "B" });
  assert.deepEqual((await call("teacherA", "GET", "/naps/present")).body.studentIds.sort(), ["K1", "K2"]);
});
