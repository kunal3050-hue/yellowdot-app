/**
 * myClasses.test.js — My Classes · a teacher's own classes and batches
 *
 * GET /api/academics/my-classes returns the caller's active teacher
 * allocations, each with hours, room and the children in it: the batch's
 * children when the allocation names a batch, else the whole class's.
 * Older allocations that carry only a class name still find their class.
 * Holders of the "academics-classes" page only; another teacher's or another
 * school's allocations never show.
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
db.batch = fake.batch;

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const CALLERS = {
  tara:      { userId: "t1", role: "teacher",   schoolId: "S1", permissions: ["academics-classes"] },
  alias:     { userId: "mirror-of-t1", accountId: "t1", role: "teacher", schoolId: "S1", permissions: ["academics-classes"] },
  newbie:    { userId: "t3", role: "teacher",   schoolId: "S1", permissions: ["academics-classes"] },
  reception: { userId: "r1", role: "reception", schoolId: "S1", permissions: ["students"] },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

fake.seed("classes", "5", { schoolId: "S1", name: "Daycare", nameKey: "daycare", status: "Active" });
fake.seed("classes", "1", { schoolId: "S1", name: "Playgroup", nameKey: "playgroup", status: "Active" });
fake.seed("classrooms", "room-a", { schoolId: "S1", name: "Sun Room", status: "Active" });
fake.seed("classrooms", "room-b", { schoolId: "S1", name: "Moon Room", status: "Active" });
fake.seed("classroomAllocations", "ca1", { schoolId: "S1", classroomId: "room-b", roomName: "Moon Room", className: "Playgroup", classKey: "playgroup", status: "Active" });
fake.seed("batches", "dc-am", { schoolId: "S1", name: "Morning", className: "Daycare", classKey: "daycare", startTime: "09:00", endTime: "13:00", capacity: 10, classroomId: "room-a", status: "Active" });
fake.seed("batches", "dc-pm", { schoolId: "S1", name: "Afternoon", className: "Daycare", classKey: "daycare", startTime: "13:00", endTime: "17:00", capacity: 10, status: "Active" });
fake.seed("students", "k1", { schoolId: "S1", studentName: "Aarav", class: "Daycare", classId: "5", batchId: "dc-am", status: "Active" });
fake.seed("students", "k2", { schoolId: "S1", studentName: "Diya",  class: "Daycare", classId: "5", batchId: "dc-pm", status: "Active" });
fake.seed("students", "k3", { schoolId: "S1", studentName: "Kabir", class: "Playgroup", status: "Active" });
fake.seed("students", "k4", { schoolId: "S1", studentName: "Myra",  class: "Daycare", classId: "5", batchId: "dc-am", status: "Inactive" });
fake.seed("students", "k9", { schoolId: "S2", studentName: "Other", class: "Playgroup", status: "Active" });
// Tara: assistant on Daycare's morning batch (hours from the batch), and lead of Playgroup by name only (older row).
fake.seed("teacherAllocations", "a1", { schoolId: "S1", userId: "t1", className: "Daycare", classKey: "daycare", classId: "5", batchId: "dc-am", classRole: "assistant", status: "Active" });
fake.seed("teacherAllocations", "a2", { schoolId: "S1", userId: "t1", className: "Playgroup", classKey: "playgroup", startTime: "08:30", endTime: "12:00", status: "Active" });
fake.seed("teacherAllocations", "a3", { schoolId: "S1", userId: "t1", className: "Daycare", classKey: "daycare", classId: "5", status: "Inactive" });
fake.seed("teacherAllocations", "a4", { schoolId: "S1", userId: "t2", className: "Daycare", classKey: "daycare", classId: "5", status: "Active" });
fake.seed("teacherAllocations", "a9", { schoolId: "S2", userId: "t1", className: "Playgroup", classKey: "playgroup", status: "Active" });

const app = express();
app.use(express.json());
app.use(require("../routes/academicsRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

const get = async who => {
  const res = await fetch(`${base}/api/academics/my-classes`, { headers: { "x-test-user": who } });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test("a teacher sees only their own active allocations, with hours, room and children", async () => {
  const r = await get("tara");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.classes.map(c => [c.id, c.className, c.batchName, c.classRole, c.startTime, c.endTime, c.roomName]), [
    ["a2", "Playgroup", "", "lead", "08:30", "12:00", "Moon Room"],
    ["a1", "Daycare", "Morning", "assistant", "09:00", "13:00", "Sun Room"],
  ], "sorted by start time; batch hours and room fill in; inactive, other teachers' and other schools' rows left out");
  assert.deepEqual(r.body.classes[1].children.map(k => k.name), ["Aarav"], "a batch shows only its own active children");
  assert.deepEqual(r.body.classes[0].children.map(k => k.name), ["Kabir"], "an older name-only allocation finds its class's children");
});

test("a whole-class allocation lists every active child in the class, with their batch", async () => {
  CALLERS.other = { userId: "t2", role: "teacher", schoolId: "S1", permissions: ["academics-classes"] };
  const r = await get("other");
  assert.deepEqual(r.body.classes.map(c => c.className), ["Daycare"]);
  assert.deepEqual(r.body.classes[0].children.map(k => [k.name, k.batchName]), [["Aarav", "Morning"], ["Diya", "Afternoon"]]);
});

test("a Google sign-in mirror finds the allocations of the login it belongs to", async () => {
  assert.equal((await get("alias")).body.classes.length, 2);
});

test("no allocations gives an empty list; the page is needed to ask", async () => {
  assert.deepEqual((await get("newbie")).body, { classes: [] });
  assert.equal((await get("reception")).status, 403);
});
