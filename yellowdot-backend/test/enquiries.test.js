/**
 * enquiries.test.js — Admissions & Enquiries (module 37)
 *
 * Staff log an enquiry, follow up, move it through the stages, attach a
 * visitor-log tour, and admit the child (linking the student the Add Student
 * wizard made) or mark it lost with a reason. The funnel counts how far each
 * family got; the morning job counts follow-ups per person, once a day.
 * Every lookup school-scoped; each write checks the role's admissions action.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller.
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

const FULL   = { admissions: { view: true, create: true, edit: true, approve: true } };
const EDITOR = { admissions: { view: true, create: true, edit: true } };
const VIEWER = { admissions: { view: true } };
const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha", permissions: ["admissions"], roleMatrix: FULL },
  editor:    { userId: "e1", role: "reception",    schoolId: "S1", name: "Esha", permissions: ["admissions"], roleMatrix: EDITOR },
  viewer:    { userId: "v1", role: "accountant",   schoolId: "S1", name: "Vik",  permissions: ["admissions"], roleMatrix: VIEWER },
  noModule:  { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara", permissions: ["attendance"], roleMatrix: {} },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi", permissions: ["admissions"], roleMatrix: FULL },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera" },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});
const HOLDERS = { S1: ["a1", "e1"], S2: ["x1"] };
const realStaff = require("../services/staffNotificationService");
stub("services/staffNotificationService.js", { ...realStaff, staffWith: async ({ schoolId }) => HOLDERS[schoolId] || [] });

const svc = require("../services/enquiryService");
const followUpJob = require("../services/enquiryFollowUps");
const { schoolToday } = require("../utils/schoolDate");
const TODAY = schoolToday();
const shift = n => { const d = new Date(`${TODAY}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

fake.seed("users", "a1", { name: "Asha Admin", schoolId: "S1", role: "center_admin", status: "active" });
fake.seed("users", "e1", { name: "Esha Desk",  schoolId: "S1", role: "reception",    status: "active" });
fake.seed("users", "x1", { name: "Xavi",       schoolId: "S2", role: "center_admin", status: "active" });
fake.seed("classes", "c-but", { schoolId: "S1", name: "Butterfly", status: "Active" });
fake.seed("students", "YD010", { studentId: "YD010", studentName: "Riya Desai", schoolId: "S1" });
fake.seed("students", "YD099", { studentId: "YD099", studentName: "Elsewhere", schoolId: "S2" });
fake.seed("visitorLog", "vis-1", { schoolId: "S1", name: "Anita Desai", phone: "9123456780", visitorType: "prospective_parent", purpose: "School tour", status: "on_site" });
fake.seed("visitorLog", "vis-2", { schoolId: "S1", name: "Walk In", phone: "9000000001", visitorType: "prospective_parent", purpose: "Tour", status: "on_site" });
fake.seed("visitorLog", "vis-x", { schoolId: "S2", name: "Elsewhere", phone: "9000000002", visitorType: "prospective_parent", status: "on_site" });

const app = express();
app.use(express.json());
app.use(require("../routes/enquiryRoutes"));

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

const newEnquiry = (over = {}) => ({
  childName: "Riya Desai", parentName: "Anita Desai", phone: "+91 91234 56780", source: "phone",
  classSought: "Playgroup", ...over,
});

test("staff without the page, and parents, are refused", async () => {
  assert.equal((await call("noModule", "GET", "/api/enquiries/meta")).status, 403);
  assert.equal((await call("parent", "GET", "/api/enquiries")).status, 403);
});

test("meta lists stages, sources, classes, who can be assigned, and what the caller may do", async () => {
  const r = await call("editor", "GET", "/api/enquiries/meta");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.stages.map(s => s.id), ["new", "contacted", "tour_booked", "toured", "form_given", "admitted", "lost"]);
  assert.deepEqual(r.body.assignees.map(a => a.name), ["Asha Admin", "Esha Desk"]);
  assert.ok(r.body.programmes.includes("Playgroup"));
  assert.deepEqual(r.body.can, { create: true, edit: true, approve: false });
});

test("logging an enquiry: required fields, phone and date checks, assignee must hold the page", async () => {
  assert.equal((await call("viewer", "POST", "/api/enquiries", newEnquiry())).status, 403);
  assert.equal((await call("editor", "POST", "/api/enquiries", newEnquiry({ childName: "" }))).body.code, "NO_CHILD");
  assert.equal((await call("editor", "POST", "/api/enquiries", newEnquiry({ phone: "" }))).body.code, "NO_PHONE");
  assert.equal((await call("editor", "POST", "/api/enquiries", newEnquiry({ phone: "12ab" }))).body.code, "BAD_PHONE");
  assert.equal((await call("editor", "POST", "/api/enquiries", newEnquiry({ nextFollowUpAt: "2026-02-30" }))).body.code, "BAD_DATE");
  assert.equal((await call("editor", "POST", "/api/enquiries", newEnquiry({ source: "carrier-pigeon" }))).body.code, "BAD_CHOICE");
  assert.equal((await call("editor", "POST", "/api/enquiries", newEnquiry({ assignedTo: "x1" }))).body.code, "BAD_ASSIGNEE");

  const r = await call("editor", "POST", "/api/enquiries", newEnquiry({ assignedTo: "a1", nextFollowUpAt: TODAY, note: "Asked about fees." }));
  assert.equal(r.status, 201);
  assert.equal(r.body.enquiry.stage, "new");
  assert.equal(r.body.enquiry.phone, "+919123456780");
  assert.deepEqual(r.body.enquiry.assignedTo, { id: "a1", name: "Asha Admin" });

  const got = await call("viewer", "GET", `/api/enquiries/${r.body.enquiry.id}`);
  assert.equal(got.body.enquiry.followUp, "today");
  assert.equal(got.body.activity[0].type, "created");
  assert.equal(got.body.activity[0].text, "Asked about fees.");
});

test("another school's enquiry is a 404 everywhere", async () => {
  const mine = (await call("admin", "POST", "/api/enquiries", newEnquiry({ childName: "Private" }))).body.enquiry;
  assert.equal((await call("otherSchl", "GET", `/api/enquiries/${mine.id}`)).status, 404);
  assert.equal((await call("otherSchl", "PUT", `/api/enquiries/${mine.id}`, { childName: "x" })).status, 404);
  assert.equal((await call("otherSchl", "POST", `/api/enquiries/${mine.id}/stage`, { stage: "contacted" })).status, 404);
  const list = await call("otherSchl", "GET", "/api/enquiries");
  assert.ok(!list.body.enquiries.some(e => e.id === mine.id));
});

test("stages: move between open stages; admitted only by Admit; lost needs a reason and approve; reopen", async () => {
  const e = (await call("admin", "POST", "/api/enquiries", newEnquiry({ childName: "Stage Kid", phone: "9811111111" }))).body.enquiry;
  const url = `/api/enquiries/${e.id}`;
  assert.equal((await call("viewer", "POST", `${url}/stage`, { stage: "contacted" })).status, 403);
  const toured = await call("editor", "POST", `${url}/stage`, { stage: "toured", nextFollowUpAt: shift(2) });
  assert.equal(toured.body.enquiry.stage, "toured");
  assert.equal(toured.body.enquiry.nextFollowUpAt, shift(2));
  const back = await call("editor", "POST", `${url}/stage`, { stage: "contacted" });
  assert.equal(back.body.enquiry.furthestStage, "toured", "moving back keeps how far they got");

  assert.equal((await call("admin", "POST", `${url}/stage`, { stage: "admitted" })).body.code, "USE_ADMIT");
  assert.equal((await call("editor", "POST", `${url}/stage`, { stage: "lost", lostReason: "fees" })).status, 403, "closing needs approve");
  assert.equal((await call("admin", "POST", `${url}/stage`, { stage: "lost" })).body.code, "NO_REASON");
  const lost = await call("admin", "POST", `${url}/stage`, { stage: "lost", lostReason: "fees", note: "Too far over budget" });
  assert.equal(lost.body.enquiry.stage, "lost");
  assert.equal(lost.body.enquiry.nextFollowUpAt, "");
  assert.equal((await call("admin", "POST", `${url}/stage`, { stage: "contacted" })).body.code, "CLOSED");

  assert.equal((await call("editor", "POST", `${url}/reopen`)).status, 403);
  const re = await call("admin", "POST", `${url}/reopen`);
  assert.equal(re.body.enquiry.stage, "contacted");
  assert.equal(re.body.enquiry.lostReason, "");

  const acts = (await call("admin", "GET", url)).body.activity;
  assert.ok(acts.some(a => a.type === "stage_change" && a.toStage === "lost" && a.text === "Fees — Too far over budget"));
});

test("a logged call moves a new enquiry to Contacted and sets the next follow-up", async () => {
  const e = (await call("admin", "POST", "/api/enquiries", newEnquiry({ childName: "Call Kid", phone: "9822222222" }))).body.enquiry;
  assert.equal((await call("editor", "POST", `/api/enquiries/${e.id}/activity`, { type: "call", text: "" })).body.code, "NO_TEXT");
  const r = await call("editor", "POST", `/api/enquiries/${e.id}/activity`, { type: "call", text: "Booked for Friday.", nextFollowUpAt: shift(3) });
  assert.equal(r.status, 201);
  assert.equal(r.body.enquiry.stage, "contacted");
  assert.equal(r.body.enquiry.nextFollowUpAt, shift(3));
});

test("admit links the student added by the wizard and closes the enquiry", async () => {
  const e = (await call("admin", "POST", "/api/enquiries", newEnquiry({ childName: "Admit Kid", phone: "9833333333" }))).body.enquiry;
  const url = `/api/enquiries/${e.id}/admit`;
  assert.equal((await call("editor", "POST", url, { studentId: "YD010" })).status, 403);
  assert.equal((await call("admin", "POST", url, { studentId: "YD099" })).status, 404, "another school's student");
  assert.equal((await call("admin", "POST", url, { studentId: "nope" })).status, 404);
  const r = await call("admin", "POST", url, { studentId: "YD010" });
  assert.equal(r.body.enquiry.stage, "admitted");
  assert.equal(r.body.enquiry.studentId, "YD010");
  assert.equal((await call("admin", "POST", url, { studentId: "YD010" })).body.code, "CLOSED");
  assert.equal((await call("admin", "POST", `/api/enquiries/${e.id}/stage`, { stage: "contacted" })).body.code, "CLOSED");
});

test("visitor log: match by phone, attach a tour (moves to Toured), or start an enquiry from the visit", async () => {
  const e = (await call("admin", "POST", "/api/enquiries", newEnquiry({ childName: "Tour Kid", phone: "09123456780" }))).body.enquiry;
  const match = await call("editor", "GET", "/api/enquiries/match?phone=%2B91%2091234%2056780");
  assert.ok(match.body.enquiries.some(m => m.id === e.id), "same last ten digits match");

  assert.equal((await call("editor", "POST", `/api/enquiries/${e.id}/visits`, { visitorId: "vis-x" })).status, 404, "another school's visit");
  const linked = await call("editor", "POST", `/api/enquiries/${e.id}/visits`, { visitorId: "vis-1" });
  assert.equal(linked.body.enquiry.stage, "toured");
  assert.deepEqual(linked.body.enquiry.visitorIds, ["vis-1"]);
  const again = await call("editor", "POST", `/api/enquiries/${e.id}/visits`, { visitorId: "vis-1" });
  assert.deepEqual(again.body.enquiry.visitorIds, ["vis-1"], "attaching twice changes nothing");

  const fresh = await call("editor", "POST", "/api/enquiries/from-visit", { visitorId: "vis-2", childName: "New Kid" });
  assert.equal(fresh.status, 201);
  assert.equal(fresh.body.enquiry.parentName, "Walk In");
  assert.equal(fresh.body.enquiry.phone, "9000000001");
  assert.equal(fresh.body.enquiry.stage, "toured");
});

test("list filters: open, stage, assigned to me or nobody, search by name or phone digits, due today", async () => {
  const all = (await call("admin", "GET", "/api/enquiries")).body.enquiries;
  const open = (await call("admin", "GET", "/api/enquiries?stage=open")).body.enquiries;
  assert.ok(open.length < all.length);
  assert.ok(open.every(e => svc.OPEN_STAGES.includes(e.stage)));
  const mine = (await call("admin", "GET", "/api/enquiries?assignedTo=me")).body.enquiries;
  assert.ok(mine.length && mine.every(e => e.assignedTo?.id === "a1"));
  assert.ok((await call("admin", "GET", "/api/enquiries?assignedTo=none")).body.enquiries.every(e => !e.assignedTo));
  assert.ok((await call("admin", "GET", "/api/enquiries?q=call%20kid")).body.enquiries.some(e => e.childName === "Call Kid"));
  assert.ok((await call("admin", "GET", "/api/enquiries?q=98222")).body.enquiries.some(e => e.childName === "Call Kid"));
  const due = (await call("admin", "GET", "/api/enquiries?due=today")).body.enquiries;
  assert.ok(due.length && due.every(e => ["today", "overdue"].includes(e.followUp)));
});

test("follow-ups and the funnel numbers", async () => {
  const late = (await call("admin", "POST", "/api/enquiries", newEnquiry({ childName: "Late Kid", phone: "9844444444", nextFollowUpAt: shift(-3), assignedTo: "e1" }))).body.enquiry;
  const f = await call("viewer", "GET", "/api/enquiries/follow-ups");
  assert.ok(f.body.overdue.some(e => e.id === late.id));
  assert.ok(f.body.dueToday.every(e => e.nextFollowUpAt === TODAY));
  const mineOnly = await call("editor", "GET", "/api/enquiries/follow-ups?mine=1");
  assert.ok([...mineOnly.body.overdue, ...mineOnly.body.dueToday].every(e => e.assignedTo?.id === "e1"));

  // The window is named rather than left to default, because the default is
  // "this month so far" measured in SCHOOL time (Asia/Kolkata) while createdAt
  // is stamped in UTC. India is UTC+05:30, so any run between 18:30 and 24:00
  // UTC has the two naming different days - and across a month boundary,
  // different months, which is when the default window counts none of the rows
  // this file just wrote. CI runs in UTC, so it is an evening-run failure, not
  // only a 1st-of-the-month one. Whether the funnel should read createdAt in
  // school time is the service's question; this test is about the arithmetic.
  const s = await call("viewer", "GET", `/api/enquiries/summary?from=${shift(-60)}`);
  assert.equal(s.status, 200);
  assert.equal(s.body.to, TODAY);
  assert.equal(s.body.received, s.body.admitted + s.body.lost + s.body.open);
  assert.equal(s.body.reached.new, s.body.received, "every enquiry reached New");
  assert.ok(s.body.reached.toured >= s.body.admitted);
  assert.ok(s.body.admitted >= 1);
  assert.equal(s.body.bySource.phone >= 1, true);
  assert.equal(s.body.conversion, Math.round((s.body.admitted / s.body.received) * 1000) / 10);
  assert.equal((await call("viewer", "GET", "/api/enquiries/summary?from=2026-12-10&to=2026-12-01")).body.code, "BAD_RANGE");
});

test("morning job: one alert per person per day; unassigned and stale assignees shared; not before 09:00", async () => {
  fake.seed("enquiries", "job-1", { schoolId: "S9", stage: "contacted", nextFollowUpAt: shift(0),  assignedTo: { id: "u1", name: "U1" } });
  fake.seed("enquiries", "job-2", { schoolId: "S9", stage: "toured",    nextFollowUpAt: shift(-2), assignedTo: { id: "u1", name: "U1" } });
  fake.seed("enquiries", "job-3", { schoolId: "S9", stage: "new",       nextFollowUpAt: shift(0),  assignedTo: null });
  fake.seed("enquiries", "job-4", { schoolId: "S9", stage: "new",       nextFollowUpAt: shift(-1), assignedTo: { id: "gone", name: "Left" } });
  fake.seed("enquiries", "job-5", { schoolId: "S9", stage: "new",       nextFollowUpAt: shift(4),  assignedTo: { id: "u1", name: "U1" } });
  fake.seed("enquiries", "job-6", { schoolId: "S9", stage: "lost",      nextFollowUpAt: shift(-1), assignedTo: { id: "u1", name: "U1" } });

  const holders = async schoolId => (schoolId === "S9" ? ["u1", "u2"] : HOLDERS[schoolId] || []);
  const got = [];
  const notify = async a => { got.push(a); };
  // 06:00 IST = 00:30 UTC
  const early = new Date(`${TODAY}T00:30:00Z`);
  assert.deepEqual(await followUpJob.runOnce({ now: early, notify, holders }), []);

  const morning = new Date(`${TODAY}T04:30:00Z`);   // 10:00 IST
  await followUpJob.runOnce({ now: morning, notify, holders });
  const s9 = got.filter(a => a.schoolId === "S9");
  const u1 = s9.find(a => a.userIds.length === 1 && a.userIds[0] === "u1");
  const shared = s9.find(a => a.userIds.length === 2);
  assert.deepEqual({ due: u1.due, overdue: u1.overdue }, { due: 1, overdue: 1 });
  assert.deepEqual({ due: shared.due, overdue: shared.overdue }, { due: 1, overdue: 1 }, "nobody's and a leaver's go to every holder");

  got.length = 0;
  await followUpJob.runOnce({ now: morning, notify, holders });
  assert.equal(got.filter(a => a.schoolId === "S9").length, 0, "never twice in a day");
});

test("the follow-up alert reads well in English", () => {
  const { render } = require("../services/notificationText");
  assert.equal(render("en", "staffEnquiryFollowUps", { count: 3, overdue: 1 }).title, "3 enquiries to follow up today");
  assert.equal(render("en", "staffEnquiryFollowUps", { count: 3, overdue: 1 }).message, "Including 1 overdue.");
  assert.equal(render("en", "staffEnquiryFollowUps", { count: 1, overdue: 0, _variant: "ontime" }).title, "1 enquiry to follow up today");
  assert.equal(render("en", "staffEnquiryFollowUps", { count: 1, overdue: 0, _variant: "ontime" }).message, "Open Enquiries to see who to call.");
});
