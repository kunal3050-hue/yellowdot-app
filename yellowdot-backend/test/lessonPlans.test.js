/**
 * lessonPlans.test.js — Lesson Plans & Curriculum
 *
 * Staff holding the page plan month and week plans, tick activities and share
 * a week with the class's parents; the year plan, deleting plans and other
 * people's library activities are admin-tier. One plan per level, class and
 * period. An edit never undoes a tick made meanwhile. Parents see only a
 * shared week of their own linked child's class. Every lookup school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header picks
 * the caller, and parent notifications are recorded instead of sent.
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
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha",  permissions: ["lesson-plans"] },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara",  permissions: ["lesson-plans"] },
  teacher2:  { userId: "t3", role: "teacher",      schoolId: "S1", name: "Uma",   permissions: ["lesson-plans"] },
  noModule:  { userId: "t2", role: "teacher",      schoolId: "S1", name: "Ravi",  permissions: ["attendance"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi",  permissions: ["lesson-plans"] },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera", permissions: ["lesson-plans"] },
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
const sent = [];
const realNotif = require("../services/notificationService");
stub("services/notificationService.js", {
  ...realNotif,
  notifyAsync: fn => fn(),
  fireForStudent: async (studentId, schoolId, p) => { sent.push({ studentId, schoolId, ...p }); return []; },
});

fake.seed("classes", "c-but", { schoolId: "S1", name: "Butterfly", status: "Active" });
fake.seed("classes", "c-sun", { schoolId: "S1", name: "Sunflower", status: "Active" });
fake.seed("classes", "c-x",   { schoolId: "S2", name: "Elsewhere", status: "Active" });
fake.seed("students", "YD001", { studentId: "YD001", studentName: "Aarav Sharma", schoolId: "S1", classId: "c-but", class: "Butterfly", status: "Active" });
fake.seed("students", "YD002", { studentId: "YD002", studentName: "Diya Patel",   schoolId: "S1", classId: "c-but", class: "Butterfly", status: "Active" });
fake.seed("students", "YD003", { studentId: "YD003", studentName: "Kabir Iyer",   schoolId: "S1", classId: "c-sun", class: "Sunflower", status: "Active" });
fake.seed("students", "YD004", { studentId: "YD004", studentName: "Old Child",    schoolId: "S1", classId: "c-but", class: "Butterfly", status: "Inactive" });

const app = express();
app.use(express.json());
app.use(require("../routes/lessonPlanRoutes"));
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

const svc = require("../services/lessonPlanService");
const WEEK = "2027-01-04";            // a Monday
const MID_WEEK = "2027-01-06";        // its Wednesday

test("period helpers: Monday weeks, April academic years", () => {
  assert.equal(svc.weekStart("2027-01-10"), "2027-01-04", "Sunday belongs to the week before");
  assert.equal(svc.weekStart("2027-01-04"), "2027-01-04");
  assert.equal(svc.academicYearOf("2027-03-31"), "2026");
  assert.equal(svc.academicYearOf("2027-04-01"), "2027");
  const months = svc.monthsOfYear("2026");
  assert.equal(months.length, 12);
  assert.equal(months[0], "2026-04");
  assert.equal(months[11], "2027-03");
  assert.equal(svc.dayKeyOf("2027-01-09"), "sat");
  assert.equal(svc.dayKeyOf("2027-01-10"), "");
});

test("only holders of the page reach it; parents and other staff never do", async () => {
  assert.equal((await call("noModule", "GET", "/api/lesson-plans/meta")).status, 403);
  assert.equal((await call("parent", "GET", "/api/lesson-plans/meta")).status, 403, "staffOnly runs before the page check");
  const meta = await call("teacher", "GET", "/api/lesson-plans/meta");
  assert.equal(meta.status, 200);
  assert.equal(meta.body.canManage, false);
  assert.deepEqual(meta.body.classes.map(c => c.name), ["Butterfly", "Sunflower"], "only this school's classes");
  assert.equal(meta.body.areas.length, 8);
  assert.ok(meta.body.current.week);
});

test("the library has built-in activities in every area, read-only", async () => {
  const r = await call("teacher", "GET", "/api/lesson-plans/activities");
  assert.equal(r.status, 200);
  const builtIn = r.body.activities.filter(a => a.builtIn);
  assert.ok(builtIn.length >= 24);
  for (const area of svc.LEARNING_AREAS) assert.ok(builtIn.some(a => a.learningArea === area.id), area.id);
  assert.equal(new Set(builtIn.map(a => a.id)).size, builtIn.length, "ids are unique");
  assert.equal((await call("admin", "PUT", "/api/lesson-plans/activities/lib-rhyme-circle", { title: "x" })).status, 403);
});

let actId;
test("teachers add activities; only the author or the admin tier changes them", async () => {
  const bad = await call("teacher", "POST", "/api/lesson-plans/activities", { title: "Clay", learningArea: "nope", ageGroups: ["nursery"] });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, "BAD_AREA");
  const r = await call("teacher", "POST", "/api/lesson-plans/activities", {
    title: "  Clay   diyas ", learningArea: "creative", ageGroups: ["nursery", "nursery", "elders"], durationMins: "30", steps: "Roll\r\nPinch",
  });
  assert.equal(r.status, 201);
  actId = r.body.activity.id;
  assert.equal(r.body.activity.title, "Clay diyas");
  assert.deepEqual(r.body.activity.ageGroups, ["nursery"]);
  assert.equal(r.body.activity.durationMins, 30);
  assert.equal(r.body.activity.steps, "Roll\nPinch");

  const edit = { title: "Clay diyas for Diwali", learningArea: "creative", ageGroups: ["nursery"] };
  assert.equal((await call("teacher2", "PUT", `/api/lesson-plans/activities/${actId}`, edit)).status, 403, "another teacher");
  assert.equal((await call("otherSchl", "PUT", `/api/lesson-plans/activities/${actId}`, edit)).status, 404, "another school");
  assert.equal((await call("teacher", "PUT", `/api/lesson-plans/activities/${actId}`, edit)).status, 200, "the author");
  assert.equal((await call("admin", "PUT", `/api/lesson-plans/activities/${actId}`, edit)).status, 200, "the admin tier");
  const list = await call("teacher", "GET", "/api/lesson-plans/activities");
  assert.equal(list.body.activities[0].id, actId, "the school's own come first");
  assert.equal((await call("otherSchl", "GET", "/api/lesson-plans/activities")).body.activities.filter(a => !a.builtIn).length, 0);
});

test("only the admin tier writes the year plan", async () => {
  const body = { level: "year", period: "2026", theme: "Curious explorers", months: [{ month: "2026-04", theme: "Me" }, { month: "2031-01", theme: "x" }] };
  assert.equal((await call("teacher", "PUT", "/api/lesson-plans", body)).status, 403);
  const r = await call("admin", "PUT", "/api/lesson-plans", body);
  assert.equal(r.status, 200);
  assert.equal(r.body.plan.className, "Whole school");
  assert.equal(r.body.plan.months.length, 12, "every month of the year, filled or blank");
  assert.equal(r.body.plan.months[0].theme, "Me");
  assert.ok(!r.body.plan.months.some(m => m.month === "2031-01"), "months outside the year are dropped");
});

test("a teacher writes a month plan with goals per area", async () => {
  const r = await call("teacher", "PUT", "/api/lesson-plans", {
    level: "month", period: "2027-01", classId: "c-but", theme: "Food we eat", areaGoals: { numeracy: "Count to 10", bogus: "x" },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.plan.areaGoals.numeracy, "Count to 10");
  assert.ok(!("bogus" in r.body.plan.areaGoals));
  assert.equal((await call("teacher", "PUT", "/api/lesson-plans", { level: "month", period: "2027-13" })).body.code, "BAD_PERIOD");
});

let weekId;
test("a week plan is one per class and week, whatever day is sent", async () => {
  assert.equal((await call("teacher", "PUT", "/api/lesson-plans", { level: "week", period: WEEK })).body.code, "NEEDS_CLASS");
  assert.equal((await call("teacher", "PUT", "/api/lesson-plans", { level: "week", period: WEEK, classId: "c-x" })).status, 404, "another school's class");
  const days = {
    mon: [{ activityId: "lib-rhyme-circle", title: "Rhyme time circle", learningArea: "language", durationMins: 15 }, { title: "  " }],
    tue: [{ activityId: actId, title: "Clay diyas", learningArea: "creative", durationMins: 30 }],
  };
  const r = await call("teacher", "PUT", "/api/lesson-plans", { level: "week", period: MID_WEEK, classId: "c-but", theme: "Food", days });
  assert.equal(r.status, 200);
  weekId = r.body.plan.id;
  assert.equal(r.body.plan.period, WEEK, "stored under the Monday");
  assert.equal(r.body.plan.days.mon.length, 1, "blank rows are dropped");
  assert.ok(r.body.plan.days.mon[0].id);
  assert.deepEqual(r.body.plan.counts, { total: 2, done: 0 });
  assert.equal(r.body.plan.shared, false);

  const again = await call("teacher2", "PUT", "/api/lesson-plans", { level: "week", period: WEEK, classId: "c-but", theme: "Food!", days: r.body.plan.days });
  assert.equal(again.body.plan.id, weekId, "the same plan, not a second one");

  const tooMany = { mon: Array.from({ length: 13 }, (_, i) => ({ title: `A${i}` })) };
  assert.equal((await call("teacher", "PUT", "/api/lesson-plans", { level: "week", period: WEEK, classId: "c-but", days: tooMany })).body.code, "TOO_MANY");

  const list = await call("teacher", "GET", `/api/lesson-plans?level=week&period=${MID_WEEK}`);
  assert.equal(list.body.plans.length, 1);
  assert.equal((await call("otherSchl", "GET", `/api/lesson-plans/${encodeURIComponent(weekId)}`)).status, 404);
});

test("the week comes with its month theme", async () => {
  const r = await call("teacher", "GET", `/api/lesson-plans/${encodeURIComponent(weekId)}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.framing.monthTheme, "Food we eat", "the class's own month plan wins");
});

test("ticking an activity survives an edit made from an older copy", async () => {
  const before = (await call("teacher", "GET", `/api/lesson-plans/${encodeURIComponent(weekId)}`)).body.plan;
  const item = before.days.mon[0];
  const t = await call("teacher2", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/items/${item.id}/done`, { done: true });
  assert.equal(t.status, 200);
  assert.equal(t.body.plan.days.mon[0].done, true);
  assert.equal(t.body.plan.days.mon[0].doneByName, "Uma");

  // Tara saves from the copy she loaded before Uma's tick, sending done:false.
  const stale = { ...before.days, mon: [{ ...item, done: false, note: "Use puppets" }] };
  const s = await call("teacher", "PUT", "/api/lesson-plans", { level: "week", period: WEEK, classId: "c-but", theme: "Food", days: stale });
  assert.equal(s.body.plan.days.mon[0].done, true, "the tick is kept");
  assert.equal(s.body.plan.days.mon[0].note, "Use puppets");
  assert.equal(s.body.plan.counts.done, 1);

  const u = await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/items/${item.id}/done`, { done: false });
  assert.equal(u.body.plan.days.mon[0].done, false);
  assert.equal((await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/items/nope/done`, {})).status, 404);
  await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/items/${item.id}/done`, { done: true });
});

test("parents see nothing until the week is shared", async () => {
  const r = await call("parent", "GET", `/api/parent/lesson-plans?studentId=YD001&week=${WEEK}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.plan, null);
  assert.equal(r.body.monthTheme, "Food we eat");
});

test("sharing tells the class's active parents once", async () => {
  sent.length = 0;
  const r = await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/share`);
  assert.equal(r.status, 200);
  assert.equal(r.body.plan.shared, true);
  assert.equal(r.body.notified, 2, "two active Butterfly children; the inactive one is not told");
  assert.deepEqual(sent.map(s => s.studentId).sort(), ["YD001", "YD002"]);
  assert.equal(sent[0].type, "lesson_plan_shared");
  assert.match(sent[0].deepLink, /^\/parent-lessons\?week=2027-01-04&child=/);

  await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/unshare`);
  sent.length = 0;
  const again = await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/share`);
  assert.equal(again.body.notified, 0, "sharing again after a change of mind does not notify twice");
});

test("a parent sees their own child's shared week, without who ticked what", async () => {
  const r = await call("parent", "GET", `/api/parent/lesson-plans?studentId=YD001&week=${MID_WEEK}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.week, WEEK);
  assert.equal(r.body.prevWeek, "2026-12-28");
  assert.equal(r.body.plan.className, "Butterfly");
  const mon = r.body.plan.days.mon[0];
  assert.equal(mon.done, true);
  assert.ok(mon.objective, "the library objective comes along");
  assert.ok(!("doneByName" in mon) && !("doneBy" in mon));

  assert.equal((await call("parent", "GET", "/api/parent/lesson-plans?studentId=YD003")).status, 404, "not their child");
  const other = await call("parent2", "GET", `/api/parent/lesson-plans?studentId=YD003&week=${WEEK}`);
  assert.equal(other.body.plan, null, "Sunflower has no shared week");
  assert.equal(other.body.monthTheme, "", "Butterfly's month plan is not Sunflower's");
});

test("an empty week cannot be shared", async () => {
  const r = await call("teacher", "PUT", "/api/lesson-plans", { level: "week", period: WEEK, classId: "c-sun" });
  const s = await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(r.body.plan.id)}/share`);
  assert.equal(s.status, 400);
  assert.equal(s.body.code, "EMPTY");
});

test("copying a week brings activities across unticked and never overwrites by default", async () => {
  const r = await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/copy`, { toPeriod: "2027-01-11", toClassIds: ["c-but", "c-sun"] });
  assert.equal(r.status, 200);
  assert.equal(r.body.copied.length, 2);
  for (const p of r.body.copied) {
    assert.equal(p.period, "2027-01-11");
    assert.equal(p.counts.done, 0);
    assert.equal(p.shared, false);
    assert.notEqual(p.days.mon[0].id, undefined);
  }
  const again = await call("teacher", "POST", `/api/lesson-plans/${encodeURIComponent(weekId)}/copy`, { toPeriod: "2027-01-11", toClassIds: ["c-sun"] });
  assert.deepEqual(again.body.skipped, [{ classId: "c-sun", reason: "exists" }]);
});

test("only the admin tier deletes plans and others' activities", async () => {
  assert.equal((await call("teacher", "DELETE", `/api/lesson-plans/${encodeURIComponent(weekId)}`)).status, 403);
  assert.equal((await call("otherSchl", "DELETE", `/api/lesson-plans/${encodeURIComponent(weekId)}`)).status, 404);
  assert.equal((await call("admin", "DELETE", `/api/lesson-plans/${encodeURIComponent(weekId)}`)).status, 200);
  assert.equal((await call("teacher", "GET", `/api/lesson-plans/${encodeURIComponent(weekId)}`)).status, 404);
  assert.equal((await call("teacher2", "DELETE", `/api/lesson-plans/activities/${actId}`)).status, 403);
  assert.equal((await call("admin", "DELETE", `/api/lesson-plans/activities/${actId}`)).status, 200);
});
