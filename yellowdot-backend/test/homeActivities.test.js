/**
 * homeActivities.test.js — Home activities (module 57)
 *
 * Suggestions that follow the class's lesson plan; drafts parents cannot see
 * until they are sent, once; worksheets; a family's answer with photo and
 * note; the teacher's heart and reply; one weekend reminder. School-scoped,
 * class-scoped and child-scoped throughout.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller. Files are kept in memory.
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

const PAGE = ["home-activities"];
const ADMIN_M   = { home_activities: { view: true, create: true, edit: true, delete: true } };
const TEACHER_M = { home_activities: { view: true, create: true, edit: true } };
const CALLERS = {
  owner:   { userId: "o1", name: "Omar",   role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: ADMIN_M },
  teacher: { userId: "t1", name: "Tara",   role: "teacher",      schoolId: "S1", permissions: PAGE, roleMatrix: TEACHER_M },
  teach2:  { userId: "t2", name: "Tom",    role: "teacher",      schoolId: "S1", permissions: PAGE, roleMatrix: TEACHER_M },
  viewer:  { userId: "v1", name: "Vic",    role: "teacher",      schoolId: "S1", permissions: PAGE, roleMatrix: { home_activities: { view: true } } },
  noPage:  { userId: "a1", name: "Ana",    role: "accountant",   schoolId: "S1", permissions: ["billing"], roleMatrix: {} },
  other:   { userId: "x1", name: "Xavier", role: "center_owner", schoolId: "S2", permissions: PAGE, roleMatrix: ADMIN_M },
  parent:  { userId: "p1", name: "Pam",    role: "parent",       schoolId: "S1" },
  parent2: { userId: "p2", name: "Raj",    role: "parent",       schoolId: "S1" },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});
const PARENTS = {
  p1: { uid: "p1", schoolId: "S1", name: "Pam", studentIds: ["k1"] },
  p2: { uid: "p2", schoolId: "S1", name: "Raj", studentIds: ["k3"] },   // a child in another class
};
const realParent = require("../services/parentProfileService");
stub("services/parentProfileService.js", { ...realParent, getOrCreateParent: async u => PARENTS[u.userId] || null });

const pushes = [];
const realNotif = require("../services/notificationService");
stub("services/notificationService.js", {
  ...realNotif,
  fireForStudent: async (studentId, schoolId, payload) => { pushes.push({ studentId, schoolId, payload }); return []; },
  notifyAsync: fn => { Promise.resolve().then(fn).catch(() => {}); },
});
const files = new Map();
stub("services/privateFileStore.js", {
  save: async (p, b) => { files.set(p, b); }, read: async p => files.get(p), remove: async p => { files.delete(p); },
});

const lessons = require("../services/lessonPlanService");
const svc = require("../services/homeActivityService");
const reminders = require("../services/homeActivityReminders");
const { schoolToday } = require("../utils/schoolDate");
const WEEK = lessons.weekStart(schoolToday());

fake.seed("classes", "c1", { name: "Nursery", schoolId: "S1", status: "Active" });
fake.seed("classes", "c2", { name: "Senior KG", schoolId: "S1", status: "Active" });
fake.seed("classes", "c9", { name: "Nursery", schoolId: "S2", status: "Active" });
fake.seed("students", "k1", { studentId: "k1", studentName: "Kiara Shah", class: "Nursery", classId: "c1", schoolId: "S1" });
fake.seed("students", "k2", { studentId: "k2", studentName: "Kabir", class: "Nursery", classId: "", schoolId: "S1" });   // class by name only
fake.seed("students", "k3", { studentId: "k3", studentName: "Kian", class: "Senior KG", classId: "c2", schoolId: "S1" });
fake.seed("students", "k4", { studentId: "k4", studentName: "Left", class: "Nursery", classId: "c1", schoolId: "S1", status: "Inactive" });

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(require("../routes/homeActivityRoutes"));
app.use(require("../routes/parentRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body, raw) {
  const res = await fetch(base + url, {
    method,
    headers: { "x-test-user": who, ...(raw ? { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent("Count & colour.pdf") } : body ? { "content-type": "application/json" } : {}) },
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, headers: res.headers, body: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
const S = "/api/home-activities", P = "/api/parent/home-activities";
const PDF = Buffer.from("%PDF-1.4 worksheet");
const PHOTO = "data:image/jpeg;base64,AAAA";
const settle = () => new Promise(r => setTimeout(r, 20));
let first;   // the activity most tests use

// ── Suggestions ────────────────────────────────────────────────────────

test("a class name says which age it is", () => {
  const cases = { Playgroup: "playgroup", "Play Group A": "playgroup", "Nursery B": "nursery", "Junior KG": "junior_kg", LKG: "junior_kg", "Sr KG": "senior_kg", "KG 2": "senior_kg", "Butterfly Room": "" };
  for (const [name, age] of Object.entries(cases)) assert.equal(svc.ageOfClass(name), age, name);
});

test("suggestions follow the plan's activities and theme, and suit the age", async () => {
  fake.seed("lessonPlans", lessons.planId("S1", "week", "c1", WEEK), {
    schoolId: "S1", level: "week", classId: "c1", className: "Nursery", period: WEEK, theme: "Animals on the farm",
    days: { mon: [{ id: "i1", activityId: "lib-feely-bag", title: "Feely bag", learningArea: "sensory" }] },
  });
  const { body } = await call("teacher", "GET", `${S}?classId=c1`);
  assert.equal(body.week, WEEK);
  assert.equal(body.theme, "Animals on the farm");
  assert.equal(body.childCount, 2);
  const bag = body.suggestions.find(s => s.id === "home-feely-bag");
  assert.deepEqual(bag.because, { kind: "activity", text: "Feely bag" });
  assert.equal(body.suggestions[0].id, "home-feely-bag");
  assert.deepEqual(body.suggestions.find(s => s.id === "home-animal-sounds").because, { kind: "theme", text: "Animals on the farm" });
  assert.ok(body.suggestions.every(s => s.ageGroups.includes("nursery")));
  // No plan: still a mix, one from each learning area.
  const none = (await call("teacher", "GET", `${S}?classId=c2`)).body;
  assert.equal(none.hasPlan, false);
  assert.equal(new Set(none.suggestions.map(s => s.learningArea)).size, none.suggestions.length);
});

// ── Drafts and sending ─────────────────────────────────────────────────

test("only staff with the page and the right can add; the class must be this school's", async () => {
  const add = { classId: "c1", libraryId: "home-feely-bag" };
  assert.equal((await call("noPage", "GET", `${S}/meta`)).status, 403);
  assert.equal((await call("parent", "GET", `${S}/meta`)).status, 403);
  assert.equal((await call("viewer", "POST", S, add)).status, 403);
  assert.equal((await call("teacher", "POST", S, { ...add, classId: "c9" })).status, 404);
  assert.equal((await call("teacher", "POST", S, { classId: "c1", title: "No steps" })).body.code, "NEEDS_STEPS");
  const ok = await call("teacher", "POST", S, add);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.activity.title, "Mystery bag");
  assert.equal(ok.body.activity.status, "draft");
  first = ok.body.activity.id;
  const own = await call("teacher", "POST", S, { classId: "c1", title: "  Our  own ", steps: "Do it.", learningArea: "nonsense" });
  assert.equal(own.body.activity.title, "Our own");
  assert.equal(own.body.activity.learningArea, "");
  const week = (await call("teacher", "GET", `${S}?classId=c1`)).body;
  assert.equal(week.activities.length, 2);
  assert.ok(!week.suggestions.some(s => s.id === "home-feely-bag"), "already added, so not suggested");
});

test("a draft is invisible to parents until sent, and sending twice tells them once", async () => {
  assert.equal((await call("parent", "GET", P)).body.activities.length, 0);
  assert.equal((await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1" })).status, 404);

  const both = await Promise.all([1, 2].map(() => call("teacher", "POST", `${S}/send`, { classId: "c1", week: WEEK })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  await settle();
  assert.deepEqual(pushes.map(p => p.studentId).sort(), ["k1", "k2"], "active children of the class, once each");
  assert.equal(pushes[0].payload.type, "home_activities_sent");
  assert.equal(pushes.find(p => p.studentId === "k1").payload.title, "🏡 2 home activities for Kiara");

  assert.equal((await call("parent", "GET", P)).body.activities.length, 2);
  assert.equal((await call("parent2", "GET", P)).body.activities.length, 0, "another class sees nothing");
  assert.equal((await call("parent2", "POST", `${P}/${first}/done`, { studentId: "k3" })).status, 404);
  assert.equal((await call("parent", "GET", `${P}?studentId=k3`)).status, 404, "not their child");
});

test("another school cannot see or touch an activity", async () => {
  assert.equal((await call("other", "GET", `${S}?classId=c1`)).status, 404);
  assert.equal((await call("other", "GET", `${S}/${first}/responses`)).status, 404);
  assert.equal((await call("other", "PUT", `${S}/${first}`, { title: "x" })).status, 404);
  assert.equal((await call("other", "DELETE", `${S}/${first}`)).status, 404);
});

// ── Worksheets ─────────────────────────────────────────────────────────

test("worksheets: PDF or picture, three at most, opened only by the class's families", async () => {
  assert.equal((await call("teacher", "POST", `${S}/${first}/files`, null, Buffer.from("just text"))).status, 415);
  const up = await call("teacher", "POST", `${S}/${first}/files`, null, PDF);
  assert.equal(up.status, 201);
  const f = up.body.activity.files[0];
  assert.equal(f.fileName, "Count & colour.pdf");
  assert.equal(f.path, undefined, "where it is stored is not told");
  const got = await call("parent", "GET", `${P}/${first}/files/${f.id}?studentId=k1`);
  assert.equal(got.status, 200);
  assert.deepEqual(got.body, PDF);
  assert.equal(got.headers.get("content-type"), "application/pdf");
  assert.equal((await call("parent2", "GET", `${P}/${first}/files/${f.id}`)).status, 404);
  await call("teacher", "POST", `${S}/${first}/files`, null, PDF);
  await call("teacher", "POST", `${S}/${first}/files`, null, PDF);
  assert.equal((await call("teacher", "POST", `${S}/${first}/files`, null, PDF)).status, 409);
  assert.equal(files.size, 3);
  assert.equal((await call("teacher", "DELETE", `${S}/${first}/files/${f.id}`)).body.activity.files.length, 2);
  assert.equal(files.size, 2);
});

// ── Answers ────────────────────────────────────────────────────────────

test("a family marks it done with a photo and note; the teacher answers", async () => {
  assert.equal((await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1", photo: "http://x/y.jpg" })).status, 400);
  assert.equal((await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1", photo: `data:image/jpeg;base64,${"A".repeat(200_001)}` })).status, 413);
  const done = await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1", note: "She loved it", photo: PHOTO });
  assert.equal(done.status, 200);
  assert.equal(done.body.response.doneByName, "Pam");

  const list = (await call("teacher", "GET", `${S}/${first}/responses`)).body;
  assert.deepEqual(list.children.map(c => [c.studentId, !!c.response]), [["k1", true], ["k2", false]]);
  assert.equal((await call("teacher", "GET", `${S}/${first}/responses/k1/photo`)).body.photo, PHOTO);
  assert.equal((await call("viewer", "POST", `${S}/${first}/responses/k1`, { heart: true })).status, 403);
  assert.equal((await call("teacher", "POST", `${S}/${first}/responses/k2`, { heart: true })).status, 404);
  await call("teacher", "POST", `${S}/${first}/responses/k1`, { heart: true });
  const r = await call("teacher", "POST", `${S}/${first}/responses/k1`, { reply: "Wonderful!" });
  assert.equal(r.body.response.heart, true, "a reply keeps the heart");

  // Changing the note keeps the photo and the teacher's answer.
  const again = (await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1", note: "She loved it a lot" })).body.response;
  assert.deepEqual([again.hasPhoto, again.heart, again.reply, again.note], [true, true, "Wonderful!", "She loved it a lot"]);
  assert.equal((await call("parent", "GET", `${P}/${first}/photo?studentId=k1`)).body.photo, PHOTO);
  assert.equal((await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1", photo: "" })).body.response.hasPhoto, false);

  const o = (await call("owner", "GET", `${S}/overview`)).body.classes.find(c => c.classId === "c1");
  assert.deepEqual([o.children, o.sent, o.drafts, o.families, o.done], [2, 2, 0, 1, 1]);
});

// ── Weekend reminder ───────────────────────────────────────────────────

test("one weekend reminder, only for families who have done none", async () => {
  const at = (days, time) => new Date(`${lessons.addDays(WEEK, days)}T${time}:00+05:30`);
  // Pretend both were sent on Monday.
  for (const d of (await db.collection("homeActivities").where("schoolId", "==", "S1").get()).docs) {
    await db.collection("homeActivities").doc(d.id).update({ sentAt: at(0, "10:00").toISOString() });
  }
  reminders._reset();
  assert.deepEqual(await reminders.runOnce({ now: at(4, "11:00") }), [], "not on Friday");
  assert.deepEqual(await reminders.runOnce({ now: at(5, "08:00") }), [], "not before ten");
  pushes.length = 0;
  assert.deepEqual(await reminders.runOnce({ now: at(5, "10:30") }), [{ studentId: "k2", count: 2 }], "k1 did one");
  assert.equal(pushes[0].payload.type, "home_activity_reminder");
  assert.match(pushes[0].payload.message, /^2 home activities/);
  reminders._reset();
  assert.deepEqual(await reminders.runOnce({ now: at(6, "10:30") }), [], "Sunday does not repeat it");
});

test("activities sent on Saturday are not reminded the same day", async () => {
  const sat = lessons.addDays(WEEK, 5);
  fake.seed("homeActivities", "late", { schoolId: "S1", classId: "c2", className: "Senior KG", week: WEEK, status: "sent", title: "Late", sentAt: `${sat}T05:00:00.000Z` });
  reminders._reset();
  assert.deepEqual(await reminders.runOnce({ now: new Date(`${sat}T12:00:00+05:30`) }), []);
  reminders._reset();
  assert.deepEqual(await reminders.runOnce({ now: new Date(`${lessons.addDays(sat, 1)}T12:00:00+05:30`) }), [{ studentId: "k3", count: 1 }]);
});

// ── Undo and removal ───────────────────────────────────────────────────

test("undo clears the answer; removing an activity clears everything with it", async () => {
  await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1", photo: PHOTO });
  assert.equal((await call("parent", "DELETE", `${P}/${first}/done?studentId=k1`)).status, 200);
  assert.equal((await db.collection("homeActivityPhotos").doc(`${first}__k1`).get()).exists, false);
  await call("parent", "POST", `${P}/${first}/done`, { studentId: "k1", photo: PHOTO });

  assert.equal((await call("teach2", "DELETE", `${S}/${first}`)).status, 403, "not theirs");
  assert.equal((await call("owner", "DELETE", `${S}/${first}`)).status, 200);
  assert.equal(files.size, 0);
  assert.equal((await db.collection("homeActivityResponses").doc(`${first}__k1`).get()).exists, false);
  assert.equal((await db.collection("homeActivityPhotos").doc(`${first}__k1`).get()).exists, false);
});

test("deleting a child removes their answers, and only theirs", async () => {
  fake.seed("homeActivityResponses", "a__k1", { schoolId: "S1", studentId: "k1", activityId: "a" });
  fake.seed("homeActivityPhotos", "a__k1", { schoolId: "S1", studentId: "k1", photo: PHOTO });
  fake.seed("homeActivityResponses", "a__k2", { schoolId: "S1", studentId: "k2", activityId: "a" });
  await svc.removeAllFor({ schoolId: "S1", studentId: "k1" });
  assert.equal((await db.collection("homeActivityResponses").doc("a__k1").get()).exists, false);
  assert.equal((await db.collection("homeActivityPhotos").doc("a__k1").get()).exists, false);
  assert.equal((await db.collection("homeActivityResponses").doc("a__k2").get()).exists, true);
});
