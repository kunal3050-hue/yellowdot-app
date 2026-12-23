/**
 * timetable.test.js — Timetable
 *
 * Admins build each class's weekly schedule and day changes; teachers only
 * read. The week view applies a date's change (class before whole school) and
 * shows lesson plan activities by learning area, to parents only once the
 * week plan is shared. Every lookup is school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header picks
 * the caller.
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

const FULL = { timetable: { view: true, create: true, edit: true, delete: true } };
const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha", permissions: ["timetable"], roleMatrix: FULL },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara", permissions: ["timetable"], roleMatrix: { timetable: { view: true } } },
  noModule:  { userId: "t2", role: "teacher",      schoolId: "S1", name: "Ravi", permissions: ["attendance"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi", permissions: ["timetable"], roleMatrix: FULL },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera", permissions: ["timetable"] },
  parent2:   { userId: "p2", role: "parent",       schoolId: "S1", name: "Neha" },
};
const PARENTS = {
  p1: { uid: "p1", name: "Meera Parent", schoolId: "S1", studentIds: ["YD001"] },
  p2: { uid: "p2", name: "Neha Parent",  schoolId: "S1", studentIds: ["YD003"] },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});
stub("services/parentProfileService.js", { getOrCreateParent: async user => PARENTS[user.userId] || null });

fake.seed("classes", "c-but", { schoolId: "S1", name: "Butterfly", status: "Active" });
fake.seed("classes", "c-sun", { schoolId: "S1", name: "Sunflower", status: "Active" });
fake.seed("classes", "c-x",   { schoolId: "S2", name: "Elsewhere", status: "Active" });
fake.seed("students", "YD001", { studentId: "YD001", studentName: "Aarav Sharma", schoolId: "S1", classId: "c-but", class: "Butterfly", status: "Active" });
// An older record with only the class name.
fake.seed("students", "YD003", { studentId: "YD003", studentName: "Kabir Iyer", schoolId: "S1", class: "sunflower", status: "Active" });
fake.seed("teacherAllocations", "al1", { schoolId: "S1", userId: "t1", className: "Sunflower", classKey: "sunflower", status: "Active" });

const app = express();
app.use(express.json());
app.use(require("../routes/timetableRoutes"));
app.use(require("../routes/parentRoutes"));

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

const svc = require("../services/timetableService");
const WEEK = "2027-01-04";          // a Monday
const WED  = "2027-01-06";
const THU  = "2027-01-07";

const s = (start, end, title, extra = {}) => ({ start, end, title, kind: "activity", ...extra });
const WEEKLY = {
  mon: [s("09:00", "09:30", "Circle time", { learningArea: "language" }), s("09:30", "10:00", "Snack", { kind: "meal" })],
  wed: [s("10:00", "10:30", "Numbers", { learningArea: "numeracy" }), s("09:00", "09:20", "Hello song")],
};

test("slot rules: times, names, overlaps, sorted, at most 20 a day", () => {
  assert.throws(() => svc.cleanSlots([s("09:00", "09:00", "Zero")], "Monday"), /end after it starts/);
  assert.throws(() => svc.cleanSlots([s("9:00", "10:00", "Bad")], "Monday"), /start and end time/);
  assert.throws(() => svc.cleanSlots([s("09:00", "10:00", " ")], "Monday"), /needs a name/);
  assert.throws(() => svc.cleanSlots([s("09:00", "10:00", "A"), s("09:59", "10:30", "B")], "Monday"), /overlap/);
  assert.throws(() => svc.cleanSlots([s("09:00", "10:00", "A", { learningArea: "astrology" })], "Monday"), /unknown learning area/);
  assert.throws(() => svc.cleanSlots(Array.from({ length: 21 }, (_, i) => s(`0${Math.floor(i / 6)}:${String((i % 6) * 10).padStart(2, "0")}`, `0${Math.floor(i / 6)}:${String((i % 6) * 10 + 5).padStart(2, "0")}`, `S${i}`)), "Monday"), /at most 20/);
  const ok = svc.cleanSlots([s("10:00", "10:30", "Later", { kind: "nonsense" }), s("09:00", "10:00", "First")], "Monday");
  assert.deepEqual(ok.map(x => x.title), ["First", "Later"], "sorted by start");
  assert.equal(ok[1].kind, "activity", "an unknown kind falls back");
  assert.ok(ok.every(x => x.id), "every slot gets an id");
  assert.equal(svc.dayKeyOf("2027-01-10"), "", "Sunday");
});

test("only holders of the page reach it; parents never do", async () => {
  assert.equal((await call("noModule", "GET", "/api/timetable/meta")).status, 403);
  assert.equal((await call("parent", "GET", "/api/timetable/meta")).status, 403, "staffOnly runs before the page check");
  const meta = await call("teacher", "GET", "/api/timetable/meta");
  assert.equal(meta.status, 200);
  assert.deepEqual(meta.body.classes.map(c => c.name), ["Sunflower", "Butterfly"], "the teacher's own class first, this school only");
  assert.deepEqual(meta.body.myClassIds, ["c-sun"]);
  assert.deepEqual(meta.body.can, { edit: false, delete: false });
  const admin = await call("admin", "GET", "/api/timetable/meta");
  assert.deepEqual(admin.body.can, { edit: true, delete: true });
  assert.equal(admin.body.days.length, 6);
});

test("admins save a class's week; teachers cannot", async () => {
  assert.equal((await call("teacher", "PUT", "/api/timetable/classes/c-but", { days: WEEKLY })).status, 403);
  const r = await call("admin", "PUT", "/api/timetable/classes/c-but", { days: WEEKLY });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.days.wed.map(x => x.title), ["Hello song", "Numbers"]);
  assert.deepEqual(r.body.days.tue, []);
  assert.equal(r.body.updatedByName, "Asha");
  const bad = await call("admin", "PUT", "/api/timetable/classes/c-but", { days: { mon: [s("09:00", "10:00", "A"), s("09:30", "10:30", "B")] } });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, "OVERLAP");
  const again = await call("teacher", "GET", "/api/timetable/classes/c-but");
  assert.equal(again.body.days.mon.length, 2, "the overlapping save changed nothing");
});

test("another school's class is a 404", async () => {
  assert.equal((await call("admin", "GET", "/api/timetable/classes/c-x")).status, 404);
  assert.equal((await call("admin", "PUT", "/api/timetable/classes/c-x", { days: WEEKLY })).status, 404);
  assert.equal((await call("otherSchl", "GET", "/api/timetable/classes/c-but")).status, 404);
});

test("day changes: a reason, slots or closed, never a Sunday", async () => {
  assert.equal((await call("teacher", "PUT", "/api/timetable/changes", { date: WED, closed: true, reason: "Holiday" })).status, 403);
  assert.equal((await call("admin", "PUT", "/api/timetable/changes", { date: WED, closed: true })).body.code, "NO_REASON");
  assert.equal((await call("admin", "PUT", "/api/timetable/changes", { date: WED, reason: "Odd day" })).body.code, "NO_SLOTS");
  assert.equal((await call("admin", "PUT", "/api/timetable/changes", { date: "2027-01-10", closed: true, reason: "Sun" })).body.code, "SUNDAY");
  assert.equal((await call("admin", "PUT", "/api/timetable/changes", { date: WED, classId: "c-x", closed: true, reason: "No" })).status, 404);

  const school = await call("admin", "PUT", "/api/timetable/changes", { date: WED, closed: true, reason: "School holiday", slots: [s("09:00", "10:00", "Ignored")] });
  assert.equal(school.status, 200);
  assert.equal(school.body.className, "Whole school");
  assert.deepEqual(school.body.slots, [], "a closed day keeps no slots");
  const cls = await call("admin", "PUT", "/api/timetable/changes", { date: THU, classId: "c-but", reason: "Sports day", slots: [s("09:00", "11:00", "Races", { learningArea: "physical" })] });
  assert.equal(cls.status, 200);
  const again = await call("admin", "PUT", "/api/timetable/changes", { date: THU, classId: "c-but", reason: "Sports day!", slots: [s("09:00", "11:00", "Races")] });
  assert.equal(again.body.id, cls.body.id, "the same class and date write one change");

  const list = await call("teacher", "GET", `/api/timetable/changes?from=${WEEK}&to=2027-01-09`);
  assert.deepEqual(list.body.changes.map(c => c.reason), ["School holiday", "Sports day!"]);
  assert.equal((await call("otherSchl", "GET", `/api/timetable/changes?from=${WEEK}&to=2027-01-09`)).body.changes.length, 0);
});

test("the week view applies changes, class before whole school", async () => {
  // Butterfly also has its own change on the holiday: it wins.
  await call("admin", "PUT", "/api/timetable/changes", { date: WED, classId: "c-but", reason: "Half day", slots: [s("09:00", "10:00", "Short day")] });
  const r = await call("teacher", "GET", `/api/timetable/classes/c-but/week?week=${WED}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.week, WEEK, "any date opens its Monday's week");
  const day = id => r.body.days.find(d => d.day === id);
  assert.deepEqual(day("mon").slots.map(x => x.title), ["Circle time", "Snack"], "the template");
  assert.equal(day("mon").change, null);
  assert.deepEqual(day("wed").slots.map(x => x.title), ["Short day"]);
  assert.equal(day("wed").change.wholeSchool, false);
  assert.deepEqual(day("thu").slots.map(x => x.title), ["Races"]);

  const sun = await call("teacher", "GET", `/api/timetable/classes/c-sun/week?week=${WEEK}`);
  const wed = sun.body.days.find(d => d.day === "wed");
  assert.equal(wed.closed, true, "the whole-school holiday reaches every other class");
  assert.equal(wed.change.reason, "School holiday");
  assert.equal(sun.body.hasTemplate, false);

  assert.equal((await call("admin", "DELETE", `/api/timetable/changes/${encodeURIComponent(svc.changeId("S1", "c-but", WED))}`)).status, 200);
  assert.equal((await call("teacher", "DELETE", `/api/timetable/changes/${encodeURIComponent(svc.changeId("S1", "", WED))}`)).status, 403);
  assert.equal((await call("otherSchl", "DELETE", `/api/timetable/changes/${encodeURIComponent(svc.changeId("S1", "", WED))}`)).status, 404);
  const after = await call("teacher", "GET", `/api/timetable/classes/c-but/week?week=${WEEK}`);
  assert.equal(after.body.days.find(d => d.day === "wed").closed, true, "with its own change gone, Butterfly follows the holiday");
});

test("lesson plan activities sit next to slots of the same learning area", async () => {
  fake.seed("lessonPlans", `S1__week__c-but__${WEEK}`, {
    schoolId: "S1", level: "week", classId: "c-but", period: WEEK, shared: false,
    days: {
      mon: [
        { id: "i1", title: "Rhyme time", learningArea: "language", durationMins: 15, done: true, doneByName: "Tara" },
        { id: "i2", title: "Leaf sorting", learningArea: "sensory", durationMins: 20 },
      ],
      tue: [], wed: [], thu: [], fri: [], sat: [],
    },
  });
  const r = await call("teacher", "GET", `/api/timetable/classes/c-but/week?week=${WEEK}`);
  const mon = r.body.days.find(d => d.day === "mon");
  assert.deepEqual(mon.slots[0].lessons.map(i => i.title), ["Rhyme time"]);
  assert.equal(mon.slots[0].lessons[0].done, true);
  assert.equal(mon.slots[0].lessons[0].doneByName, undefined, "never who ticked it");
  assert.deepEqual(mon.slots[1].lessons, [], "a slot without an area has none");
  assert.deepEqual(mon.otherLessons.map(i => i.title), ["Leaf sorting"]);
});

test("parents see their own child's class week, lessons only once shared", async () => {
  const r = await call("parent", "GET", `/api/parent/timetable?studentId=YD001&week=${WEEK}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.className, "Butterfly");
  const mon = r.body.days.find(d => d.day === "mon");
  assert.deepEqual(mon.slots.map(x => x.title), ["Circle time", "Snack"]);
  assert.deepEqual(mon.slots[0].lessons, [], "the week plan is not shared yet");
  assert.deepEqual(mon.otherLessons, []);
  assert.equal(r.body.updatedByName, undefined, "no staff names");

  fake.seed("lessonPlans", `S1__week__c-but__${WEEK}`, {
    schoolId: "S1", level: "week", classId: "c-but", period: WEEK, shared: true,
    days: { mon: [{ id: "i1", title: "Rhyme time", learningArea: "language" }], tue: [], wed: [], thu: [], fri: [], sat: [] },
  });
  const shared = await call("parent", "GET", `/api/parent/timetable?studentId=YD001&week=${WEEK}`);
  assert.deepEqual(shared.body.days.find(d => d.day === "mon").slots[0].lessons.map(i => i.title), ["Rhyme time"]);

  assert.equal((await call("parent", "GET", "/api/parent/timetable?studentId=YD003")).status, 404, "not their child");
  const byName = await call("parent2", "GET", `/api/parent/timetable?studentId=YD003&week=${WEEK}`);
  assert.equal(byName.status, 200);
  assert.equal(byName.body.classId, "c-sun", "an older record matched by class name");
  assert.equal(byName.body.days.find(d => d.day === "wed").closed, true);
});
