/**
 * teacherAllocation.test.js — Teacher Allocation · who teaches which class
 *
 * Allocations link a staff login to a class name students actually carry.
 * Only staff holding the "academics-teacher-allocation" page get in, only
 * this school's active staff can be allocated, a teacher appears once per
 * class, and a teacher's active hours may not overlap.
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
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Admin", permissions: ["academics-teacher-allocation"] },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Priya", permissions: ["students"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Other", permissions: ["academics-teacher-allocation"] },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera" },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

// Users: two teachers and a centre admin in S1, a mirror login, a parent, an inactive one, and S2 staff.
fake.seed("users", "t1", { schoolId: "S1", role: "teacher", name: "Priya", status: "active", centerId: "Seawoods" });
fake.seed("users", "t2", { schoolId: "S1", role: "teacher", name: "Asha", status: "active" });
fake.seed("users", "a1", { schoolId: "S1", role: "center_admin", name: "Admin", status: "active" });
fake.seed("users", "t1-google", { schoolId: "S1", role: "teacher", name: "Priya (Google)", aliasOf: "t1" });
fake.seed("users", "p1", { schoolId: "S1", role: "parent", name: "Meera" });
fake.seed("users", "gone", { schoolId: "S1", role: "teacher", name: "Left", status: "inactive" });
fake.seed("users", "x9", { schoolId: "S2", role: "teacher", name: "Elsewhere", status: "active" });
fake.seed("students", "s1", { schoolId: "S1", class: "Daycare", status: "active" });
fake.seed("students", "s2", { schoolId: "S1", class: "Daycare", status: "active" });
fake.seed("students", "s3", { schoolId: "S1", class: "LKG", status: "Active" });
fake.seed("students", "s4", { schoolId: "S1", class: "Nursery", status: "inactive" });
fake.seed("students", "s9", { schoolId: "S2", class: "Secret Class", status: "active" });
// Classes set up on Classes: allocations name one of these.
fake.seed("classes", "5", { schoolId: "S1", name: "Daycare", nameKey: "daycare", status: "Active" });
fake.seed("classes", "3", { schoolId: "S1", name: "LKG", nameKey: "lkg", status: "Active" });
fake.seed("classes", "1", { schoolId: "S1", name: "Playgroup", nameKey: "playgroup", status: "Active" });
fake.seed("classes", "9", { schoolId: "S1", name: "Abacus", nameKey: "abacus", status: "Inactive" });
fake.seed("classes", "s2c", { schoolId: "S2", name: "Secret Class", nameKey: "secret class", status: "Active" });
fake.seed("batches", "dc-am", { schoolId: "S1", name: "Morning", className: "Daycare", classKey: "daycare", startTime: "09:00", endTime: "13:00", capacity: 10, status: "Active" });
fake.seed("batches", "dc-pm", { schoolId: "S1", name: "Afternoon", className: "Daycare", classKey: "daycare", startTime: "14:00", endTime: "18:00", capacity: 10, status: "Active" });
fake.seed("batches", "pg-x", { schoolId: "S1", name: "Old", className: "Playgroup", classKey: "playgroup", startTime: "09:00", endTime: "10:00", capacity: 10, status: "Inactive" });

const svc = require("../services/teacherAllocationService");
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
const URL_ = "/api/academics/teacher-allocations";
let priyaDaycare;

test("only staff holding the page get in", async () => {
  assert.equal((await call("teacher", "GET", URL_)).status, 403);
  assert.equal((await call("parent", "GET", URL_)).status, 403);
  assert.equal((await call("admin", "GET", URL_)).status, 200);
});

test("the pickers list this school's active staff logins, its classes and their batches", async () => {
  const { body } = await call("admin", "GET", URL_);
  assert.deepEqual(body.teachers.map(t => t.userId), ["t2", "t1", "a1"], "teachers first, then by name; no mirror, parent, inactive or other school");
  assert.deepEqual(body.classes.map(c => [c.id, c.name, c.students, c.status]),
    [["9", "Abacus", 0, "Inactive"], ["5", "Daycare", 2, "Active"], ["3", "LKG", 1, "Active"], ["1", "Playgroup", 0, "Active"]]);
  assert.deepEqual(body.batches.filter(b => b.classId === "5").map(b => b.name), ["Morning", "Afternoon"]);
  assert.deepEqual(body.allocations, []);
});

test("allocate, then read it back", async () => {
  const r = await call("admin", "POST", URL_, { userId: "t1", className: " Daycare ", startTime: "09:00", endTime: "13:00" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  priyaDaycare = r.body.allocation.id;
  assert.equal(r.body.allocation.teacherName, "Priya");
  assert.equal(r.body.allocation.className, "Daycare");
  assert.equal(r.body.allocation.classId, "5", "a class name resolves to the class on Classes");
  assert.equal(r.body.allocation.classRole, "lead", "lead by default");
  assert.equal(r.body.allocation.status, "Active");
  const list = await call("admin", "GET", URL_);
  assert.equal(list.body.allocations.length, 1);
});

test("a teacher appears once per class, whatever the case", async () => {
  const r = await call("admin", "POST", URL_, { userId: "t1", className: "daycare" });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "DUPLICATE");
});

test("a teacher's active hours may not overlap; inactive ones do not count", async () => {
  const clash = await call("admin", "POST", URL_, { userId: "t1", className: "LKG", startTime: "12:00", endTime: "15:00" });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.code, "TIME_CLASH");
  const fine = await call("admin", "POST", URL_, { userId: "t1", className: "LKG", startTime: "13:00", endTime: "15:00" });
  assert.equal(fine.status, 201);
  const paused = await call("admin", "POST", URL_, { userId: "t1", className: "Playgroup", startTime: "10:00", endTime: "11:00", status: "Inactive" });
  assert.equal(paused.status, 201, "an inactive allocation may overlap");
});

test("a teacher may take a batch of a class too, as lead or assistant; hours default from the batch", async () => {
  const r = await call("admin", "POST", URL_, { userId: "t2", classId: "5", batchId: "dc-pm", classRole: "assistant" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.allocation.batchName, r.body.allocation.classRole, r.body.allocation.startTime, r.body.allocation.endTime],
    ["Afternoon", "assistant", "14:00", "18:00"]);
  const dup = await call("admin", "POST", URL_, { userId: "t2", classId: "5", batchId: "dc-pm" });
  assert.equal(dup.body.code, "DUPLICATE");
  assert.match(dup.body.error, /Daycare \(Afternoon\)/);

  fake.seed("batches", "dc-pm", { ...fake.peek("batches", "dc-pm"), name: "Late" });
  const listed = (await call("admin", "GET", URL_)).body.allocations.find(a => a.id === r.body.allocation.id);
  assert.equal(listed.batchName, "Late", "a batch rename shows at once");
  assert.equal((await call("admin", "DELETE", `${URL_}/${r.body.allocation.id}`)).status, 200);
});

test("the class must be set up and active; the batch must be an active batch of it", async () => {
  const bad = async body => (await call("admin", "POST", URL_, { userId: "t2", ...body })).body.code;
  assert.equal(await bad({ className: "Robotics" }), "BAD_CLASS");
  assert.equal(await bad({ classId: "s2c" }), "BAD_CLASS", "another school's class");
  assert.equal(await bad({ classId: "9" }), "CLASS_INACTIVE");
  assert.equal(await bad({ classId: "3", batchId: "dc-am" }), "BAD_BATCH");
  assert.equal(await bad({ classId: "1", batchId: "pg-x" }), "BATCH_INACTIVE");
});

test("a batch named by a teacher allocation cannot be deleted or moved to another class", async () => {
  const r = await call("admin", "POST", URL_, { userId: "t2", classId: "5", batchId: "dc-am", classRole: "assistant", startTime: "14:00", endTime: "15:00" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const batchSvc = require("../services/batchService");
  await assert.rejects(batchSvc.remove("dc-am", { schoolId: "S1" }), e => e.code === "HAS_TEACHERS");
  await assert.rejects(batchSvc.update("dc-am", { className: "LKG", code: "DC-AM" }, { schoolId: "S1", actorId: "a1" }), e => e.code === "HAS_TEACHERS");
  assert.equal((await call("admin", "DELETE", `${URL_}/${r.body.allocation.id}`)).status, 200);
});

test("only this school's active staff can be allocated", async () => {
  for (const userId of ["x9", "p1", "gone", "t1-google", "nobody", undefined]) {
    const r = await call("admin", "POST", URL_, { userId, className: "Daycare" });
    assert.equal(r.status, 400, `userId ${userId}`);
    assert.equal(r.body.code, "BAD_TEACHER");
  }
});

test("bad input is refused with a reason", async () => {
  const bad = async body => (await call("admin", "POST", URL_, { userId: "t2", ...body })).body.code;
  assert.equal(await bad({ className: "  " }), "NO_CLASS");
  assert.equal(await bad({}), "NO_CLASS");
  assert.equal(await bad({ className: "Daycare", startTime: "09:00" }), "BAD_TIME");
  assert.equal(await bad({ className: "Daycare", startTime: "11:00", endTime: "10:00" }), "BAD_TIME");
  assert.equal(await bad({ className: "Daycare", effectiveDate: "tomorrow" }), "BAD_DATE");
});

test("edit and remove, never across schools", async () => {
  const up = await call("admin", "PUT", `${URL_}/${priyaDaycare}`, { userId: "t1", className: "Daycare", startTime: "08:30", endTime: "12:30", notes: "Lead" });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.allocation.startTime, "08:30");
  assert.equal(up.body.allocation.notes, "Lead");

  assert.equal((await call("otherSchl", "PUT", `${URL_}/${priyaDaycare}`, { userId: "t1", className: "Daycare" })).status, 404);
  assert.equal((await call("otherSchl", "DELETE", `${URL_}/${priyaDaycare}`)).status, 404);
  assert.deepEqual((await call("otherSchl", "GET", URL_)).body.allocations, []);
});

test("teachersOfClass gives the active teachers of a student's class", async () => {
  await call("admin", "POST", URL_, { userId: "t2", className: "Daycare" });
  assert.deepEqual((await svc.teachersOfClass("S1", "daycare ")).sort(), ["t1", "t2"]);
  assert.deepEqual(await svc.teachersOfClass("S1", "Playgroup"), [], "inactive allocations do not count");
  assert.deepEqual(await svc.teachersOfClass("S2", "Daycare"), []);
  assert.deepEqual(await svc.teachersOfClass("S1", ""), []);

  assert.equal((await call("admin", "DELETE", `${URL_}/${priyaDaycare}`)).status, 200);
  assert.deepEqual(await svc.teachersOfClass("S1", "Daycare"), ["t2"]);
});
