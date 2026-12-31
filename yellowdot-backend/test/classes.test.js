/**
 * classes.test.js — Classes · the school's class list
 *
 * Holders of the "academics-classes" page see every class with counts and
 * the class names children carry with no class yet; only the centre's
 * leaders change classes. Creating a class links the children carrying its
 * name, takes the old picker id for its name when free, and a rename reaches
 * children, batches, allocations, timetables, consent forms, cameras and the
 * class lists on login and staff records. A class
 * something still points at cannot be deleted.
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

const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", permissions: ["academics-classes"] },
  dev:       { userId: "d1", role: "developer",    schoolId: "S1", permissions: [] },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", permissions: ["academics-classes"] },
  reception: { userId: "r1", role: "reception",    schoolId: "S1", permissions: ["students"] },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", permissions: [] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", permissions: ["academics-classes"] },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

// Production-shaped: children carry names only, nothing set up.
fake.seed("students", "s1", { schoolId: "S1", class: "Daycare", status: "Active" });
fake.seed("students", "s2", { schoolId: "S1", class: "daycare ", status: "Active" });
fake.seed("students", "s3", { schoolId: "S1", class: "LKG", status: "Active" });
fake.seed("students", "s4", { schoolId: "S1", class: "Playgroup", status: "Active" });
fake.seed("students", "s5", { schoolId: "S1", class: "Playgroup", status: "Inactive" });
fake.seed("students", "s9", { schoolId: "S2", class: "Daycare", status: "Active" });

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
const URL_ = "/api/academics/classes";
const student = id => fake.peek("students", id);

test("page holders see the list; only leaders may change it", async () => {
  assert.equal((await call("reception", "GET", `${URL_}/manage`)).status, 403);
  const t = await call("teacher", "GET", `${URL_}/manage`);
  assert.equal(t.status, 200);
  assert.equal(t.body.canEdit, false);
  assert.equal((await call("teacher", "POST", URL_, { name: "Nursery" })).status, 403);
  assert.equal((await call("dev", "GET", `${URL_}/manage`)).body.canEdit, true, "bypass roles may edit");
});

test("names children carry with no class are listed, active children only, merged by case", async () => {
  const r = await call("admin", "GET", `${URL_}/manage`);
  assert.deepEqual(r.body.classes, []);
  assert.deepEqual(r.body.notSetUp, [
    { name: "Daycare", students: 2 }, { name: "LKG", students: 1 }, { name: "Playgroup", students: 1 },
  ]);
});

test("creating a class takes its old picker id and links the children carrying its name", async () => {
  const r = await call("admin", "POST", URL_, { name: "Daycare", ageGroup: "1–5 years" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.class.id, "5", "announcements saved against picker id 5 reach these children");
  assert.equal(r.body.linked, 2);
  assert.deepEqual([student("s1"), student("s2")].map(s => [s.class, s.classId]), [["Daycare", "5"], ["Daycare", "5"]]);
  assert.equal(student("s9").classId, undefined, "another school's child is untouched");

  const lkg = await call("admin", "POST", URL_, { name: "LKG" });
  assert.equal(lkg.body.class.id, "3", "LKG is the Junior KG year");
  assert.equal(student("s3").classId, "3");

  const other = await call("otherSchl", "POST", URL_, { name: "Daycare" });
  assert.equal(other.status, 201);
  assert.notEqual(other.body.class.id, "5", "an id already taken is never reused");

  const listed = await call("admin", "GET", `${URL_}/manage`);
  assert.deepEqual(listed.body.notSetUp, [{ name: "Playgroup", students: 1 }]);
  assert.deepEqual(listed.body.classes.map(c => [c.name, c.students]), [["Daycare", 2], ["LKG", 1]]);
});

test("names and codes are unique per school; bad input is refused with a reason", async () => {
  const dup = await call("admin", "POST", URL_, { name: "daycare" });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, "DUPLICATE_NAME");
  assert.equal((await call("admin", "POST", URL_, { name: "Nursery", code: "nr" })).status, 201);
  assert.equal((await call("admin", "POST", URL_, { name: "Toddlers", code: "NR" })).body.code, "DUPLICATE_CODE");
  assert.equal((await call("admin", "POST", URL_, { name: " " })).body.code, "NO_NAME");
  assert.equal((await call("admin", "POST", URL_, { name: "X", code: "a/b" })).body.code, "BAD_CODE");
});

test("the open picker list shows this school's active classes to any signed-in user", async () => {
  const lkg = (await call("admin", "GET", `${URL_}/manage`)).body.classes.find(c => c.name === "LKG");
  await call("admin", "PUT", `${URL_}/${lkg.id}`, { status: "Inactive" });
  const r = await call("parent", "GET", URL_);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.classes.map(c => c.name), ["Daycare", "Nursery"]);
  await call("admin", "PUT", `${URL_}/${lkg.id}`, { status: "Active" });
});

test("a rename reaches children, batches, allocations, timetables and consent forms", async () => {
  fake.seed("batches", "b1", { schoolId: "S1", className: "LKG", classKey: "lkg", name: "Morning" });
  fake.seed("teacherAllocations", "t1", { schoolId: "S1", className: "LKG", classKey: "lkg", userId: "u1" });
  fake.seed("classroomAllocations", "c1", { schoolId: "S1", className: "LKG", classKey: "lkg" });
  fake.seed("timetables", "S1__3", { schoolId: "S1", classId: "3", className: "LKG" });
  fake.seed("timetableChanges", "S1__3__2027-01-05", { schoolId: "S1", classId: "3", className: "LKG", date: "2027-01-05" });
  fake.seed("consentForms", "f1", { schoolId: "S1", classIds: ["5", "3"], classNames: ["Daycare", "LKG"] });
  fake.seed("batches", "bx", { schoolId: "S2", className: "LKG", classKey: "lkg", name: "Theirs" });

  const r = await call("admin", "PUT", `${URL_}/3`, { name: "Junior KG" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(student("s3").class, "Junior KG");
  assert.deepEqual(fake.peek("batches", "b1").classKey, "junior kg");
  assert.equal(fake.peek("teacherAllocations", "t1").className, "Junior KG");
  assert.equal(fake.peek("classroomAllocations", "c1").classKey, "junior kg");
  assert.equal(fake.peek("timetables", "S1__3").className, "Junior KG");
  assert.equal(fake.peek("timetableChanges", "S1__3__2027-01-05").className, "Junior KG");
  assert.deepEqual(fake.peek("consentForms", "f1").classNames, ["Daycare", "Junior KG"]);
  assert.equal(fake.peek("batches", "bx").className, "LKG", "another school's batch is untouched");
  assert.equal((await call("admin", "PUT", `${URL_}/3`, { name: "Daycare" })).body.code, "DUPLICATE_NAME");
});

test("a rename reaches cameras, so parents and teachers of the class keep their live view", async () => {
  const resolver = require("../services/cctvAccessResolver");
  const slot = (id, classroom, startTime, endTime) => ({ id, classroom, days: [1, 2, 3, 4, 5], startTime, endTime });
  const cam = { schoolId: "S1", centerId: "c1", status: "Active", password: "enc", classroom: "Daycare",
    classrooms: ["Daycare", "Hill Room"], timeline: [slot("a", "Daycare", "08:00", "18:00"), slot("b", "hill room ", "09:00", "13:00")] };
  fake.seed("classes", "hill", { schoolId: "S1", name: "Hill Room", nameKey: "hill room", status: "Active" });
  fake.seed("cameras", "k1", cam);
  fake.seed("cameras", "k2", { schoolId: "S1", centerId: "c1", classroom: "Hill Room", classrooms: ["Hill Room"] });
  fake.seed("cameras", "k3", { ...cam, classrooms: ["Daycare"], timeline: [cam.timeline[0]] });
  fake.seed("cameras", "kx", { ...cam, schoolId: "S2" });
  fake.seed("users", "u1", { schoolId: "S1", role: "teacher", centerId: "c1", classrooms: ["Hill Room", "Daycare"] });
  fake.seed("staff", "e1", { schoolId: "S1", assignedClassrooms: ["Hill Room"], assignedClassroom: "Hill Room" });
  fake.seed("students", "h1", { schoolId: "S1", class: "Hill Room", classId: "hill", status: "Active" });
  const untouched = JSON.stringify([fake.peek("cameras", "k3"), fake.peek("cameras", "kx")]);

  const r = await call("admin", "PUT", `${URL_}/hill`, { name: "River Room" });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  const k1 = fake.peek("cameras", "k1");
  assert.deepEqual(k1.timeline, [cam.timeline[0], { ...cam.timeline[1], classroom: "River Room" }], "only the class name of its own slot changes");
  assert.deepEqual(k1.classrooms, ["Daycare", "River Room"]);
  assert.equal(k1.classroom, "Daycare");
  assert.equal(k1.password, "enc");
  assert.equal(fake.peek("cameras", "k2").classroom, "River Room", "a camera with no time slots");
  assert.deepEqual(fake.peek("users", "u1").classrooms, ["River Room", "Daycare"]);
  assert.deepEqual(fake.peek("staff", "e1").assignedClassrooms, ["River Room"]);
  assert.equal(fake.peek("staff", "e1").assignedClassroom, "River Room");
  assert.equal(JSON.stringify([fake.peek("cameras", "k3"), fake.peek("cameras", "kx")]), untouched, "other classes and other schools stay as they were");

  // The real access rules, on a Wednesday at 10:00 in India.
  const child = { studentId: "h1", schoolId: "S1", centerId: "c1", classroom: student("h1").class };
  assert.equal(child.classroom, "River Room");
  const now = new Date("2027-01-06T04:30:00Z");
  assert.deepEqual(resolver.canParentViewCamera(child, { status: "PRESENT" }, k1, { now }).allowed, true);
  assert.equal(resolver.canParentViewCamera(child, { status: "PRESENT" }, { ...cam }, { now }).allowed, false, "the old name would have shut the parent out");
  assert.equal(resolver.canViewCamera(fake.peek("users", "u1"), fake.peek("cameras", "k2")).allowed, true);
});

test("a class something points at cannot be deleted; an unused one can", async () => {
  const used = await call("admin", "DELETE", `${URL_}/3`);
  assert.equal(used.status, 409);
  assert.equal(used.body.code, "IN_USE");
  assert.match(used.body.error, /1 child, 1 batch, 1 teacher allocation, 1 room allocation, a timetable/);

  const nursery = (await call("admin", "GET", `${URL_}/manage`)).body.classes.find(c => c.name === "Nursery");
  assert.equal((await call("teacher", "DELETE", `${URL_}/${nursery.id}`)).status, 403);
  assert.equal((await call("otherSchl", "DELETE", `${URL_}/${nursery.id}`)).status, 404, "another school's class is not found");
  assert.equal((await call("admin", "DELETE", `${URL_}/${nursery.id}`)).status, 200);
  assert.equal(fake.peek("classes", nursery.id), undefined);
});

test("each class lists its teachers, batches, room, timetable and children", async () => {
  fake.seed("classes", "dt", { schoolId: "S1", name: "Detail Room", nameKey: "detail room", status: "Active" });
  fake.seed("students", "d1", { schoolId: "S1", studentName: "Zoya", class: "Detail Room", classId: "dt", batchId: "dt-am", status: "Active" });
  fake.seed("students", "d2", { schoolId: "S1", studentName: "Arjun", class: "Detail Room", classId: "dt", status: "Active" });
  fake.seed("batches", "dt-am", { schoolId: "S1", name: "Morning", className: "Detail Room", classKey: "detail room", startTime: "09:00", endTime: "12:00", capacity: 8, status: "Active" });
  fake.seed("teacherAllocations", "ta1", { schoolId: "S1", teacherName: "Rita", classId: "dt", className: "Detail Room", classKey: "detail room", batchId: "dt-am", classRole: "assistant", status: "Active" });
  fake.seed("teacherAllocations", "ta2", { schoolId: "S1", teacherName: "Meena", className: "Detail Room", classKey: "detail room", status: "Active" });
  fake.seed("teacherAllocations", "ta3", { schoolId: "S1", teacherName: "Gone", classId: "dt", classKey: "detail room", status: "Inactive" });
  fake.seed("classroomAllocations", "ra1", { schoolId: "S1", roomName: "Sun Room", className: "Detail Room", classKey: "detail room", status: "Active" });
  fake.seed("timetables", "S1__dt", { schoolId: "S1", classId: "dt", className: "Detail Room" });

  const c = (await call("admin", "GET", `${URL_}/manage`)).body.classes.find(x => x.id === "dt");
  assert.deepEqual(c.teachers, [{ name: "Meena", role: "lead", batchName: "" }, { name: "Rita", role: "assistant", batchName: "Morning" }],
    "lead first; a name-only allocation still counts; inactive left out");
  assert.deepEqual(c.batchList.map(b => [b.name, b.startTime, b.capacity, b.children]), [["Morning", "09:00", 8, 1]]);
  assert.equal(c.roomName, "Sun Room");
  assert.equal(c.hasTimetable, true);
  assert.deepEqual(c.children.map(k => k.name), ["Arjun", "Zoya"]);
  const other = (await call("admin", "GET", `${URL_}/manage`)).body.classes.find(x => x.id !== "dt");
  assert.deepEqual([other.teachers, other.roomName, other.hasTimetable], [[], "", false]);
});
