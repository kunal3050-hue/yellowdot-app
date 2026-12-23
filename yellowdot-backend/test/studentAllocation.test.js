/**
 * studentAllocation.test.js — Student Enrollment · which class and batch each child is in
 *
 * Holders of the "academics-student-allocation" page see the school's
 * active children with class and batch; only the centre's leaders move
 * them. A batch must belong to the chosen class and never overfills; every
 * move is recorded. Batches with children cannot be deleted, re-classed or
 * shrunk below them.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller. The real services run against the in-memory fake.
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

const PAGES = ["academics-student-allocation", "academics-batches"];
const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha Admin", permissions: PAGES },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", permissions: PAGES },
  reception: { userId: "r1", role: "reception",    schoolId: "S1", permissions: ["students"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", permissions: PAGES },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

fake.seed("classes", "5", { schoolId: "S1", name: "Daycare", nameKey: "daycare", status: "Active" });
fake.seed("classes", "1", { schoolId: "S1", name: "Playgroup", nameKey: "playgroup", status: "Active" });
fake.seed("classes", "9", { schoolId: "S1", name: "Abacus", nameKey: "abacus", status: "Inactive" });
fake.seed("batches", "dc-am", { schoolId: "S1", code: "DC-AM", codeKey: "DC-AM", name: "Morning", className: "Daycare", classKey: "daycare", startTime: "09:00", endTime: "13:00", capacity: 2, status: "Active" });
fake.seed("batches", "dc-pm", { schoolId: "S1", code: "DC-PM", codeKey: "DC-PM", name: "Afternoon", className: "Daycare", classKey: "daycare", startTime: "13:00", endTime: "17:00", capacity: 10, status: "Inactive" });
fake.seed("batches", "pg-am", { schoolId: "S1", code: "PG-AM", codeKey: "PG-AM", name: "Morning", className: "Playgroup", classKey: "playgroup", startTime: "09:00", endTime: "12:00", capacity: 5, status: "Active" });
fake.seed("students", "k1", { schoolId: "S1", studentName: "Aarav", class: "Daycare", classId: "5", status: "Active" });
fake.seed("students", "k2", { schoolId: "S1", studentName: "Diya", class: "Daycare", status: "Active" });
fake.seed("students", "k3", { schoolId: "S1", studentName: "Kabir", class: "LKG", status: "Active" });
fake.seed("students", "k4", { schoolId: "S1", studentName: "Myra", class: "Daycare", status: "Inactive" });
fake.seed("students", "k9", { schoolId: "S2", studentName: "Other", class: "Daycare", status: "Active" });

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
const URL_ = "/api/academics/student-allocation";
const move = (who, body) => call(who, "POST", `${URL_}/move`, body);
const kid = id => fake.peek("students", id);

test("page holders see active children with class; only leaders may move them", async () => {
  assert.equal((await call("reception", "GET", URL_)).status, 403);
  const t = await call("teacher", "GET", URL_);
  assert.equal(t.status, 200);
  assert.equal(t.body.canEdit, false);
  assert.deepEqual(t.body.children.map(c => [c.name, c.classId, c.className]),
    [["Aarav", "5", "Daycare"], ["Diya", "5", "Daycare"], ["Kabir", "", "LKG"]], "older children match by name; LKG is not set up");
  assert.deepEqual(t.body.classes.map(c => [c.name, c.students]), [["Daycare", 2], ["Playgroup", 0]], "active classes only");
  assert.equal(t.body.batches.find(b => b.id === "dc-am").classId, "5");
  assert.equal((await move("teacher", { studentIds: ["k1"], classId: "5" })).status, 403);
});

test("move children into a class and batch; each move is recorded with who and why", async () => {
  const r = await move("admin", { studentIds: ["k1", "k2"], classId: "5", batchId: "dc-am", reason: "Mornings" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.moved, 2);
  assert.deepEqual([kid("k1"), kid("k2")].map(s => [s.class, s.classId, s.batchId]), [["Daycare", "5", "dc-am"], ["Daycare", "5", "dc-am"]]);

  const h = await call("teacher", "GET", `${URL_}/history/k2`);
  assert.equal(h.body.moves.length, 1);
  assert.deepEqual(h.body.moves[0].from, { classId: "5", className: "Daycare", batchId: "", batchName: "" });
  assert.deepEqual(h.body.moves[0].to, { classId: "5", className: "Daycare", batchId: "dc-am", batchName: "Morning" });
  assert.equal(h.body.moves[0].reason, "Mornings");
  assert.equal(h.body.moves[0].movedByName, "Asha Admin");

  assert.equal((await move("admin", { studentIds: ["k1"], classId: "5", batchId: "dc-am" })).body.moved, 0, "already there: nothing written");
  assert.equal((await call("admin", "GET", `${URL_}/history/k1`)).body.moves.length, 1);
});

test("a full batch refuses the whole move and says how much room is left", async () => {
  const r = await move("admin", { studentIds: ["k3"], classId: "5", batchId: "dc-am" });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "OVER_CAPACITY");
  assert.match(r.body.error, /holds 2 and has 2: room for 0 more, not 1/);
  assert.equal(kid("k3").classId, undefined, "nothing changed");
});

test("the batch must be an active batch of the chosen class, and the class active", async () => {
  const code = async body => (await move("admin", { studentIds: ["k3"], ...body })).body.code;
  assert.equal(await code({ classId: "1", batchId: "dc-am" }), "BAD_BATCH");
  assert.equal(await code({ classId: "5", batchId: "dc-pm" }), "BATCH_INACTIVE");
  assert.equal(await code({ classId: "9" }), "CLASS_INACTIVE");
  assert.equal(await code({ classId: "nope" }), "BAD_CLASS");
  assert.equal(await code({ classId: "5", studentIds: [] }), "NO_CHILDREN");
  assert.equal((await move("admin", { studentIds: ["k4"], classId: "5" })).body.code, "BAD_CHILD", "inactive child");
  assert.equal((await move("admin", { studentIds: ["k9"], classId: "5" })).body.code, "BAD_CHILD", "another school's child");
  assert.equal((await move("otherSchl", { studentIds: ["k3"], classId: "5" })).body.code, "BAD_CLASS", "another school's class");
});

test("moving class clears a batch of the old class; a child with an unset class can be placed", async () => {
  const r = await move("admin", { studentIds: ["k2", "k3"], classId: "1" });
  assert.equal(r.body.moved, 2);
  assert.deepEqual([kid("k2"), kid("k3")].map(s => [s.class, s.classId, s.batchId]), [["Playgroup", "1", ""], ["Playgroup", "1", ""]]);
});

test("Batches shows real children per batch and protects batches that have them", async () => {
  const list = await call("admin", "GET", "/api/academics/batches");
  assert.equal(list.body.batches.find(b => b.id === "dc-am").children, 1);

  const del = await call("admin", "DELETE", "/api/academics/batches/dc-am");
  assert.equal(del.status, 409);
  assert.equal(del.body.code, "HAS_CHILDREN");
  assert.equal((await call("admin", "PUT", "/api/academics/batches/dc-am", { className: "Playgroup" })).body.code, "HAS_CHILDREN");

  await move("admin", { studentIds: ["k2"], classId: "5", batchId: "dc-am" });
  const shrink = await call("admin", "PUT", "/api/academics/batches/dc-am", { capacity: 1 });
  assert.equal(shrink.body.code, "BELOW_ENROLLED");
  assert.equal((await call("admin", "PUT", "/api/academics/batches/dc-am", { capacity: 3, name: "Early" })).status, 200, "growing and renaming are fine");

  assert.equal((await call("admin", "DELETE", "/api/academics/batches/pg-am")).status, 200, "an empty batch can go");
});
