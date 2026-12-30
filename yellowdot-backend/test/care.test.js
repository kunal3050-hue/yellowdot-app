/**
 * care.test.js — logging care for several children, undoing, correcting and
 * removing it, through the real routes in server.js. Only `authenticate` is
 * replaced; Firestore is the in-memory fake.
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

const roleMatrix = { care_hygiene: { view: true, mark: true, edit: true } };
const CALLERS = {
  teacherA: { userId: "t1", name: "Priya", role: "teacher", schoolId: "A", roleMatrix },
  otherA:   { userId: "t2", name: "Sunita", role: "teacher", schoolId: "A", roleMatrix: { care_hygiene: { view: true, mark: true } } },
  deskA:    { userId: "t4", role: "reception", schoolId: "A", roleMatrix: {} },
  viewB:    { userId: "t5", role: "teacher", schoolId: "B", roleMatrix: { care_hygiene: { view: true } } },
  adminA:   { userId: "a1", role: "admin", schoolId: "A", permissions: ["settings"], roleMatrix },
  teacherB: { userId: "t3", role: "teacher", schoolId: "B", roleMatrix },
};
const authMiddleware = require("../middleware/authMiddleware");
authMiddleware.authenticate = (req, res, next) => {
  req.user = CALLERS[req.headers["x-as"]];
  return req.user ? next() : res.status(401).json({ error: "Authentication required." });
};

const notif = require("../services/notificationService");
const sent = [];
notif.fireForStudent = async (studentId, schoolId, payload) => { sent.push(`${studentId}: ${payload.title}`); return []; };

const app = require("../server.js");
const svc = require("../services/careService");
const { schoolToday, schoolDaysAgo } = require("../utils/schoolDate");
const today = schoolToday();

let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [id, schoolId] of [["K1", "A"], ["K2", "A"], ["KB", "B"]]) {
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
const log    = (body, as = "teacherA") => call(as, "POST", "/api/care", body);
const undo   = (logIds, as = "teacherA") => call(as, "POST", "/api/care/undo", { logIds });
const settle = (ms = 150) => new Promise(r => setTimeout(r, ms));
const count  = () => fake.all("careLogs").length;

test("one tap logs several children, and each parent is told once", async () => {
  const { status, body } = await log({ studentIds: ["K1", "K2", "K1"], type: "Diaper Change", notes: " Rash cream " });
  assert.equal(status, 200);
  assert.deepEqual(body.entries.map(e => [e.studentId, e.studentName, e.class, e.notes, e.date, e.loggedByName]),
    [["K1", "Name K1", "Nursery", "Rash cream", today, "Priya"], ["K2", "Name K2", "Nursery", "Rash cream", today, "Priya"]]);
  assert.ok(body.entries[0].batchId && body.entries[0].batchId === body.entries[1].batchId);
  assert.deepEqual(sent, []);
  await settle();
  assert.deepEqual(sent.sort(), ["K1: Name K1 — Diaper Change", "K2: Name K2 — Diaper Change"]);
});

test("an app from before this release still works, and its Incident is saved as Accident", async () => {
  const { status, body } = await log({ studentId: "K1", studentName: "x", class: "y", type: "Incident", notes: "" });
  assert.deepEqual([status, body.entry.type, body.entry.studentName], [200, "Accident", "Name K1"]);
  await settle();
});

test("nothing is saved for a wrong type, another school's child or no child", async () => {
  const before = count();
  assert.equal((await log({ studentIds: ["K1"], type: "Bath" })).body.code, "BAD_TYPE");
  assert.equal((await log({ studentIds: ["K1", "KB"], type: "Urine" })).status, 404);
  assert.equal((await log({ studentIds: [], type: "Urine" })).status, 400);
  assert.equal(count(), before);
});

test("a time that is not today's, or has not come, is refused", async () => {
  const at = ms => new Date(Date.now() + ms).toISOString();
  assert.equal((await log({ studentIds: ["K1"], type: "Urine", loggedAt: at(3600_000) })).body.code, "FUTURE_TIME");
  assert.equal((await log({ studentIds: ["K1"], type: "Urine", loggedAt: at(-25 * 3600_000) })).body.code, "BAD_TIME");
});

test("undone entries leave no record and the parents hear nothing", async () => {
  svc.undoWindow.ms = 600;   // two requests have to fit in it on a busy machine
  const before = count();
  const ids = (await log({ studentIds: ["K1", "K2"], type: "Motion" })).body.entries.map(e => e.logId);
  assert.equal((await undo(ids, "otherA")).status, 409);
  assert.equal((await undo(ids)).status, 200);
  assert.equal(count(), before);
  await settle(750);
  assert.deepEqual(sent, []);
});

test("undo is refused once the parent has been told", async () => {
  const ids = (await log({ studentIds: ["K1"], type: "Motion" })).body.entries.map(e => e.logId);
  await settle();
  assert.equal((await undo(ids)).body.code, "TOO_LATE");
  assert.ok(fake.peek("careLogs", ids[0]));
});

test("a correction is saved without a second message, and only where allowed", async () => {
  const { logId, loggedAt } = (await log({ studentIds: ["K1"], type: "Urine", notes: "a" })).body.entry;
  await settle();
  sent.length = 0;
  const path = `/api/care/${logId}`;
  assert.equal((await call("otherA", "PATCH", path, { type: "Motion" })).status, 403);
  assert.equal((await call("teacherB", "PATCH", path, { type: "Motion" })).status, 404);
  assert.equal((await call("teacherA", "PATCH", path, { type: "Bath" })).status, 400);
  const { body } = await call("teacherA", "PATCH", path, { type: "Motion", notes: "" });
  assert.deepEqual([body.entry.type, body.entry.notes, body.entry.loggedAt], ["Motion", "", loggedAt]);
  await settle();
  assert.deepEqual(sent, []);
});

test("an entry can be removed, by its own school only", async () => {
  const { logId } = (await log({ studentIds: ["K1"], type: "Urine" })).body.entry;
  assert.equal((await call("otherA", "DELETE", `/api/care/${logId}`)).status, 403);
  assert.equal((await call("teacherB", "DELETE", `/api/care/${logId}`)).status, 404);
  assert.equal((await call("teacherA", "DELETE", `/api/care/${logId}`)).status, 200);
  assert.equal(fake.peek("careLogs", logId), null);
  await settle();
});

test("history and the summary hold one day of one school", async () => {
  fake.seed("careLogs", "OLD", { logId: "OLD", studentId: "K1", schoolId: "A", type: "Urine", date: schoolDaysAgo(1), loggedAt: "x" });
  fake.seed("careLogs", "B1", { logId: "B1", studentId: "KB", schoolId: "B", type: "Urine", date: today, loggedAt: "x" });
  const { records } = (await call("teacherB", "GET", `/api/care/history?date=${today}`)).body;
  assert.deepEqual(records.map(r => r.logId), ["B1"]);
  assert.equal((await call("teacherB", "GET", "/api/care/summary")).body.summary.total, 1);
  assert.deepEqual((await call("teacherA", "GET", `/api/care/history?date=${schoolDaysAgo(1)}`)).body.records.map(r => r.logId), ["OLD"]);
});

test("each school chooses whether everyone may correct entries, or only the roles with the edit tick", async () => {
  const mine   = (await log({ studentIds: ["K1"], type: "Urine" })).body.entry.logId;
  const theirs = (await log({ studentIds: ["KB"], type: "Urine" }, "teacherB")).body.entry.logId;
  const fix    = (as, id = mine) => call(as, "PATCH", `/api/care/${id}`, { type: "Motion" });
  const choose = (as, on) => call(as, "PUT", "/api/settings/care", { data: { everyoneCanCorrect: on } });
  const told   = async as => (await call(as, "GET", "/api/care/present")).body.everyoneCanCorrect;

  assert.equal((await fix("otherA")).status, 403);       // nothing chosen yet: the tick decides
  assert.equal(await told("otherA"), false);
  assert.equal((await choose("otherA", "true")).status, 403);

  assert.equal((await choose("adminA", "true")).status, 200);
  assert.equal((await fix("otherA")).body.entry.type, "Motion");
  assert.equal(await told("otherA"), true);
  assert.equal((await fix("deskA")).status, 403);        // cannot open the page at all
  assert.equal((await fix("viewB", theirs)).status, 403); // another school's choice
  assert.equal(await told("viewB"), false);

  await choose("adminA", "false");
  assert.equal((await call("otherA", "DELETE", `/api/care/${mine}`)).status, 403);
  assert.equal((await call("teacherA", "DELETE", `/api/care/${mine}`)).status, 200);
  await settle();
});
