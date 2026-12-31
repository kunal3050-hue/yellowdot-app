/**
 * franchisePhase3.test.js — franchise enquiries and opening a centre
 * Runs the whole server with the real authMiddleware on the fake Firestore.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db, auth } = require("../firebaseAdmin");
const fake = require("./helpers/fakeFirestore").createFakeFirestore();
Object.assign(db, { collection: fake.collection, runTransaction: fake.runTransaction, batch: fake.batch });

const PEOPLE = { hq: "hq@brand.com", hqOther: "hq@other.com", owner: "owner@s1.com", dev: "dev@kb.com" };
auth.verifyIdToken = async t => { if (!PEOPLE[t]) throw new Error("bad token"); return { uid: `u-${t}`, email: PEOPLE[t], email_verified: true, name: t }; };

for (const [id, name] of [["S1", "Nerul"], ["S2", "Vashi"], ["S3", "Panvel"]]) fake.seed("tenants", id, { tenantId: id, schoolName: name, status: "active" });
fake.seed("franchiseOrgs", "ORG1", { name: "Brand", status: "active", memberEmails: [PEOPLE.hq], schoolIds: ["S1", "S2"] });
fake.seed("franchiseOrgs", "ORG2", { name: "Other", status: "active", memberEmails: [PEOPLE.hqOther], schoolIds: ["S3"] });
fake.seed("users", "u-owner", { role: "center_owner", schoolId: "S1", email: PEOPLE.owner, name: "Owner" });
fake.seed("users", "u-dev", { role: "developer", schoolId: "S1", email: PEOPLE.dev, name: "Dev" });

const { schoolToday } = require("../utils/schoolDate");
const TODAY = schoolToday();
const day = n => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const app = require("../server");
const svc = require("../services/franchiseEnquiryService");
const ORG = { orgId: "ORG1", name: "Brand", schoolIds: ["S1", "S2"] };

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); setTimeout(() => process.exit(), 200).unref(); });

async function call(who, method, url, body) {
  const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${who}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}
const HQ = "/api/franchise-hq", ENQ = `${HQ}/enquiries`;
let n = 0;
async function add(over = {}) {
  n++;
  const r = await call("hq", "POST", ENQ, { name: `Person ${n}`, phone: `98000000${String(n).padStart(2, "0")}`, city: "Kharghar", source: "referral", ...over });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.enquiry;
}
const on = (e, method, path, body, who = "hq") => call(who, method, `${ENQ}/${e.enquiryId}${path}`, body);
async function opening(date = day(60)) {
  const e = await add();
  await on(e, "POST", "/stage", { stage: "agreement" });
  const r = await on(e, "POST", "/opening", { date });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.enquiry;
}

test("only a head office can open enquiries, and only its own", async () => {
  const e = await add();
  for (const who of ["owner", "dev"]) assert.equal((await call(who, "GET", ENQ)).status, 403, who);
  assert.deepEqual((await call("hqOther", "GET", ENQ)).body.enquiries, []);
  for (const [m, p, b] of [["GET", ""], ["PUT", "", { name: "X", phone: "9811111111" }], ["DELETE", ""], ["POST", "/notes", { text: "x" }], ["PUT", "/next", { date: day(1), note: "x" }],
    ["POST", "/stage", { stage: "meeting" }], ["POST", "/opening", { date: day(9) }], ["POST", "/live", { schoolId: "S3" }], ["POST", "/close", { reason: "budget" }], ["POST", "/reopen"],
    ["POST", "/tasks", { text: "x", dueDate: day(1) }], ["PUT", "/tasks/x", { done: true }], ["DELETE", "/tasks/x"]]) {
    assert.equal((await on(e, m, p, b, "hqOther")).status, 404, `${m} ${p}`);
  }
});

test("an enquiry needs a name and a way to reach the person", async () => {
  for (const bad of [{ name: "" }, { phone: "", email: "" }, { phone: "123" }, { email: "nope" }, { receivedOn: day(1) }, { receivedOn: "2026-02-31" }]) {
    assert.equal((await call("hq", "POST", ENQ, { name: "A", phone: "9822222222", ...bad })).status, 400, JSON.stringify(bad));
  }
});

test("the same phone number is flagged, however it is written, and can be added anyway", async () => {
  await add({ phone: "+91 98765 43210" });
  const twin = { name: "Twin", phone: "098765-43210" };
  const r = await call("hq", "POST", ENQ, twin);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "DUPLICATE");
  assert.equal((await call("hq", "POST", ENQ, { ...twin, allowDuplicate: true })).status, 201);
});

test("notes and the next step are kept, and due ones reach the overview", async () => {
  const e = await add();
  assert.equal((await on(e, "PUT", "/next", { date: day(-1), note: "Call" })).status, 400);
  assert.equal((await on(e, "PUT", "/next", { date: day(1), note: "" })).status, 400);
  assert.equal((await on(e, "PUT", "/next", { date: TODAY, note: "Call back" })).body.enquiry.due, true);
  const noted = (await on(e, "POST", "/notes", { text: "Has 2,000 sq ft" })).body.enquiry;
  assert.equal(noted.history[0].text, "Has 2,000 sq ft");
  assert.equal(noted.history[0].by, "hq");
  const mine = async () => (await call("hq", "GET", `${HQ}/overview`)).body.pipeline.due.find(d => d.enquiryId === e.enquiryId);
  assert.equal((await mine()).nextNote, "Call back");
  await on(e, "POST", "/close", { reason: "budget" });
  assert.equal(await mine(), undefined);
});

test("the checklist belongs to each head office and keeps its days", async () => {
  assert.equal((await call("hq", "GET", `${HQ}/opening-template`)).body.starter, true);
  const point = { text: "Paint", daysBefore: "30" };
  for (const daysBefore of [-1, 1.5, "x", 5000]) {
    assert.equal((await call("hqOther", "PUT", `${HQ}/opening-template`, { sections: [{ name: "Site", points: [{ ...point, daysBefore }] }] })).status, 400);
  }
  const saved = await call("hqOther", "PUT", `${HQ}/opening-template`, { sections: [{ name: "Site", points: [point] }] });
  assert.equal(saved.body.sections[0].points[0].daysBefore, 30);
  assert.equal((await call("hq", "GET", `${HQ}/opening-template`)).body.starter, true);
});

test("a job already due becomes due today, and an overdue one stays overdue", () => {
  assert.equal(svc.dueFor("2027-03-31", 30, "2027-01-01"), "2027-03-01");
  assert.equal(svc.dueFor("2027-01-10", 30, "2027-01-01"), "2027-01-01");
  assert.equal(svc.dueFor("2027-01-10", 30, "2027-01-01", "2026-12-20"), "2026-12-20");
});

test("opening starts from Agreement and copies the checklist with dates", async () => {
  const e = await add();
  assert.equal((await on(e, "POST", "/opening", { date: day(60) })).status, 409);
  await on(e, "POST", "/stage", { stage: "agreement" });
  assert.equal((await on(e, "POST", "/opening", { date: day(-1) })).status, 400);
  const o = (await on(e, "POST", "/opening", { date: day(60) })).body.enquiry;
  assert.equal(o.stage, "opening");
  assert.equal(o.tasks.length, svc.STARTER_SECTIONS.flatMap(s => s.points).length);
  assert.equal(o.opening.late, 0);
  assert.equal(o.tasks.find(t => t.text === "Open day held").dueDate, day(53));
  assert.equal(o.tasks.find(t => t.text === "Franchise fee received").dueDate, TODAY);
});

test("moving the opening day moves jobs, but not done ones or dates set by hand", async () => {
  const o = await opening(day(200));
  const id = text => o.tasks.find(t => t.text === text).id;
  await on(o, "PUT", `/tasks/${id("Open day held")}`, { dueDate: day(150) });
  await on(o, "PUT", `/tasks/${id("Signboard put up")}`, { done: true, note: "Looks good" });
  const m = (await on(o, "POST", "/opening", { date: day(210) })).body.enquiry;
  const due = text => m.tasks.find(t => t.text === text).dueDate;
  assert.equal(due("Staff training finished"), day(200));
  assert.equal(due("Open day held"), day(150));
  assert.equal(due("Signboard put up"), day(185));
  const done = m.tasks.find(t => t.text === "Signboard put up");
  assert.deepEqual([done.doneOn, done.note], [TODAY, "Looks good"]);
  assert.equal(m.opening.done, 1);
});

test("two jobs ticked at once are both kept", async () => {
  const o = await opening();
  await Promise.all(o.tasks.slice(0, 4).map(t => svc.saveTask(ORG, o.enquiryId, t.id, { done: true })));
  assert.equal((await on(o, "GET", "")).body.enquiry.opening.done, 4);
});

test("a centre can have its own jobs added and removed", async () => {
  const o = await opening();
  assert.equal((await on(o, "POST", "/tasks", { text: "", dueDate: day(3) })).status, 400);
  const a = (await on(o, "POST", "/tasks", { text: "Lift licence", dueDate: day(3) })).body.enquiry;
  const t = a.tasks.at(-1);
  assert.deepEqual([t.text, t.section], ["Lift licence", "Added for this centre"]);
  assert.equal((await on(o, "DELETE", `/tasks/${t.id}`)).body.enquiry.tasks.length, o.tasks.length);
  assert.equal((await on(o, "DELETE", `/tasks/${t.id}`)).status, 404);
});

test("an opening steps back only while nothing is done", async () => {
  const o = await opening();
  await on(o, "PUT", `/tasks/${o.tasks[0].id}`, { done: true });
  assert.equal((await on(o, "POST", "/stage", { stage: "agreement" })).status, 409);
  await on(o, "PUT", `/tasks/${o.tasks[0].id}`, { done: false });
  const b = (await on(o, "POST", "/stage", { stage: "agreement" })).body.enquiry;
  assert.deepEqual([b.stage, b.opening], ["agreement", null]);
});

test("going live needs one of its own schools, once, and fills in the register", async () => {
  const early = await add();
  assert.equal((await on(early, "POST", "/live", { schoolId: "S2" })).status, 409);
  const o = await opening(), other = await opening();
  assert.equal((await on(o, "POST", "/live", { schoolId: "S3" })).status, 403);
  assert.equal((await on(o, "POST", "/live", { schoolId: "S2" })).body.enquiry.stage, "live");
  assert.equal((await on(other, "POST", "/live", { schoolId: "S2" })).status, 409);
  assert.deepEqual((await on(other, "GET", "")).body.schools.map(s => s.schoolId), ["S1"]);
  assert.equal((await on(o, "POST", "/close", { reason: "budget" })).status, 409);
  const s2 = async () => (await call("hq", "GET", `${HQ}/franchises`)).body.unregistered.find(s => s.schoolId === "S2");
  assert.equal((await s2()).ownerName, o.name);
  assert.equal((await on(o, "POST", "/live", { schoolId: "" })).body.enquiry.stage, "opening");
  assert.equal((await s2()).ownerName, undefined);
});

test("a closed enquiry is frozen until reopened, and only a closed one can be deleted", async () => {
  const e = await add();
  await on(e, "POST", "/stage", { stage: "meeting" });
  assert.equal((await on(e, "DELETE", "")).status, 409);
  assert.equal((await on(e, "POST", "/close", { reason: "bored" })).status, 400);
  await on(e, "POST", "/close", { reason: "location", note: "Too far" });
  assert.equal((await on(e, "POST", "/stage", { stage: "agreement" })).body.code, "CLOSED");
  assert.equal((await on(e, "POST", "/reopen")).body.enquiry.stage, "meeting");
  await on(e, "POST", "/close", { reason: "location" });
  assert.equal((await on(e, "DELETE", "")).status, 200);
  assert.equal((await on(e, "GET", "")).status, 404);
});
