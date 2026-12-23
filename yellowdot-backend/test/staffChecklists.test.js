/**
 * staffChecklists.test.js — Staff Checklists
 *
 * Managers build checklists (daily, audit, onboarding, one-off) assigned to
 * roles or named staff; runs are made per period and per person (or one
 * shared run); staff tick items, with photos where required; managers see
 * today's runs and completion; the scheduler chases late runs once per stage.
 * Every lookup is school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header picks
 * the caller. Storage is an in-memory stand-in.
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

const files = new Map();
stub("services/privateFileStore.js", {
  save: async (p, buffer) => { files.set(p, buffer); },
  read: async p => { if (!files.has(p)) throw new Error("missing"); return files.get(p); },
  remove: async p => { files.delete(p); },
});

const MANAGE = { staff_checklists: { view: true }, staff_checklists_manage: { view: true, create: true, edit: true, delete: true } };
const SELF = { staff_checklists: { view: true } };
const CALLERS = {
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha",  permissions: ["staff-checklists", "staff-checklists-manage"], roleMatrix: MANAGE },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara",  permissions: ["staff-checklists"], roleMatrix: SELF },
  teacher2:  { userId: "t2", role: "teacher",      schoolId: "S1", name: "Uma",   permissions: ["staff-checklists"], roleMatrix: SELF },
  desk:      { userId: "r1", role: "reception",    schoolId: "S1", name: "Rina",  permissions: ["staff-checklists"], roleMatrix: SELF },
  noModule:  { userId: "t3", role: "teacher",      schoolId: "S1", name: "Ravi",  permissions: ["attendance"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi",  permissions: ["staff-checklists", "staff-checklists-manage"], roleMatrix: MANAGE },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

fake.seed("users", "a1", { schoolId: "S1", role: "center_admin", name: "Asha", status: "active" });
fake.seed("users", "t1", { schoolId: "S1", role: "teacher", name: "Tara", status: "active" });
fake.seed("users", "t2", { schoolId: "S1", role: "teacher", name: "Uma", status: "active" });
fake.seed("users", "r1", { schoolId: "S1", role: "reception", name: "Rina", status: "active" });
fake.seed("users", "t9", { schoolId: "S1", role: "teacher", name: "Gone", status: "inactive" });
fake.seed("users", "g1", { schoolId: "S1", role: "teacher", name: "Tara (Google)", aliasOf: "t1" });
fake.seed("users", "p1", { schoolId: "S1", role: "parent", name: "Meera" });
fake.seed("users", "x1", { schoolId: "S2", role: "center_admin", name: "Xavi", status: "active" });
fake.seed("classes", "c-but", { schoolId: "S1", name: "Butterfly", status: "Active" });

const app = express();
app.use(express.json());
app.use(require("../routes/staffChecklistRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(base + url, {
    method, headers: { "content-type": raw ? "image/jpeg" : "application/json", "x-test-user": who, ...headers },
    body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)),
  });
  const ct = res.headers.get("content-type") || "";
  return { status: res.status, body: ct.includes("json") ? await res.json().catch(() => null) : Buffer.from(await res.arrayBuffer()) };
}

const svc = require("../services/staffChecklistService");
const scheduler = require("../services/staffChecklistScheduler");
const MON = "2027-01-04";   // a Monday, after every checklist below is created
const SUN = "2027-01-10";
const atIST = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`);

const opening = {
  kind: "daily", title: "Opening checks",
  items: [{ text: "Classroom ready" }, { text: "Gate unlocked" }, { text: "Toilets clean", photoRequired: true }],
  schedule: { days: ["mon", "tue", "wed", "thu", "fri"], dueTime: "09:00" },
  assign: { roles: ["teacher"], classId: "c-but" },
};

let openingId;

test("periods: daily weekdays, weekly audit week, monthly audit clamps to month end", () => {
  const daily = { kind: "daily", schedule: { days: ["mon"] } };
  assert.deepStrictEqual(svc.periodFor(daily, MON), { period: MON, dueDate: MON });
  assert.strictEqual(svc.periodFor(daily, "2027-01-05"), null);
  const weekly = { kind: "audit", schedule: { frequency: "weekly", weekday: "fri" } };
  assert.deepStrictEqual(svc.periodFor(weekly, SUN), { period: `w${MON}`, dueDate: "2027-01-08" });
  const monthly = { kind: "audit", schedule: { frequency: "monthly", dayOfMonth: 31 } };
  assert.deepStrictEqual(svc.periodFor(monthly, "2027-02-10"), { period: "m2027-02", dueDate: "2027-02-28" });
  assert.strictEqual(svc.periodFor({ kind: "onboarding", schedule: {} }, MON), null);
});

test("access: no module is refused; staff cannot manage; managers can", async () => {
  assert.strictEqual((await call("noModule", "GET", "/api/staff-checklists/mine")).status, 403);
  assert.strictEqual((await call("teacher", "GET", "/api/staff-checklists/manage/checklists")).status, 403);
  assert.strictEqual((await call("teacher", "POST", "/api/staff-checklists/manage/checklists", opening)).status, 403);
  const meta = await call("teacher", "GET", "/api/staff-checklists/meta");
  assert.strictEqual(meta.status, 200);
  assert.strictEqual(meta.body.can.manage, false);
  const adminMeta = await call("admin", "GET", "/api/staff-checklists/meta");
  assert.deepStrictEqual(adminMeta.body.can, { manage: true, create: true, edit: true, delete: true });
});

test("create: validation messages", async () => {
  const bad = async (patch, code) => {
    const r = await call("admin", "POST", "/api/staff-checklists/manage/checklists", { ...opening, ...patch });
    assert.strictEqual(r.status, code === "NOT_FOUND" ? 404 : 400, JSON.stringify(r.body));
    assert.strictEqual(r.body.code, code);
  };
  await bad({ title: "" }, "NO_TITLE");
  await bad({ items: [] }, "NO_ITEMS");
  await bad({ items: [{ text: "  " }] }, "EMPTY_ITEM");
  await bad({ schedule: { days: [], dueTime: "09:00" } }, "NO_DAYS");
  await bad({ schedule: { days: ["mon"], dueTime: "9am" } }, "BAD_TIME");
  await bad({ assign: { roles: [] } }, "NO_ASSIGNEE");
  await bad({ assign: { userIds: ["x1"] } }, "BAD_ASSIGNEE");
  await bad({ assign: { userIds: ["t9"] } }, "BAD_ASSIGNEE");
  await bad({ assign: { roles: ["teacher"], classId: "nope" } }, "NOT_FOUND");
  await bad({ kind: "nonsense" }, "BAD_KIND");
});

test("create a daily checklist; each teacher gets their own run, inactive and Google mirrors do not", async () => {
  const r = await call("admin", "POST", "/api/staff-checklists/manage/checklists", opening);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  openingId = r.body.checklist.id;
  assert.strictEqual(r.body.checklist.assign.className, "Butterfly");
  assert.strictEqual(r.body.checklist.completion, "each");

  const made = await svc.ensureRuns("S1", MON, { force: true });
  assert.strictEqual(made, 2);
  assert.strictEqual(await svc.ensureRuns("S1", MON, { force: true }), 0, "a second pass makes nothing");
  const run = fake.peek("staffChecklistRuns", `${openingId}__${MON}__t1`);
  assert.ok(run);
  assert.deepStrictEqual(run.assigneeIds, ["t1"]);
  assert.strictEqual(run.dueAt, atIST(MON, "09:00").toISOString());
  assert.ok(fake.peek("staffChecklistRuns", `${openingId}__${MON}__t2`));
  assert.strictEqual(fake.peek("staffChecklistRuns", `${openingId}__${MON}__t9`), null);
  assert.strictEqual(await svc.ensureRuns("S1", "2027-01-09", { force: true }), 0, "not on Saturday");
});

test("my list shows only my runs; another person's run is a 404", async () => {
  const mine = await svc.myRuns("S1", "t1", atIST(MON, "08:00"));
  assert.deepStrictEqual(mine.map(r => r.id), [`${openingId}__${MON}__t1`]);
  assert.strictEqual(mine[0].state, "open");
  assert.strictEqual((await svc.myRuns("S1", "r1", atIST(MON, "08:00"))).length, 0, "reception is not assigned");
  const other = await call("teacher2", "GET", `/api/staff-checklists/runs/${openingId}__${MON}__t1`);
  assert.strictEqual(other.status, 404);
  const asAdmin = await call("admin", "GET", `/api/staff-checklists/runs/${openingId}__${MON}__t1`);
  assert.strictEqual(asAdmin.status, 200);
  const otherSchool = await call("otherSchl", "GET", `/api/staff-checklists/runs/${openingId}__${MON}__t1`);
  assert.strictEqual(otherSchool.status, 404);
});

test("ticking: note, photo required, untick rules, done and late", async () => {
  const id = `${openingId}__${MON}__t1`;
  const run = fake.peek("staffChecklistRuns", id);
  const [i1, i2, i3] = run.items.map(i => i.id);
  const url = item => `/api/staff-checklists/runs/${id}/items/${item}`;

  const t1 = await call("teacher", "PATCH", url(i1), { done: true, note: "  All set  " });
  assert.strictEqual(t1.status, 200, JSON.stringify(t1.body));
  const ticked = t1.body.run.items.find(i => i.id === i1);
  assert.strictEqual(ticked.done, true);
  assert.strictEqual(ticked.doneByName, "Tara");
  assert.strictEqual(ticked.note, "All set");
  assert.strictEqual(t1.body.run.doneCount, 1);

  assert.strictEqual((await call("teacher2", "PATCH", url(i2), { done: true })).status, 403, "not assigned");

  const noPhoto = await call("teacher", "PATCH", url(i3), { done: true });
  assert.strictEqual(noPhoto.status, 400);
  assert.strictEqual(noPhoto.body.code, "PHOTO_REQUIRED");

  const badType = await call("teacher", "PUT", `${url(i3)}/photo`, Buffer.from("x"), { "content-type": "application/pdf" });
  assert.strictEqual(badType.status, 400);
  const photo = await call("teacher", "PUT", `${url(i3)}/photo`, Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]));
  assert.strictEqual(photo.status, 200, JSON.stringify(photo.body));
  assert.deepStrictEqual(photo.body.run.items.find(i => i.id === i3).photo, { contentType: "image/jpeg", size: 6 });
  assert.ok(!JSON.stringify(photo.body).includes("checklist-photos/"), "the storage path never leaves the API");
  const seen = await call("admin", "GET", `${url(i3)}/photo`);
  assert.strictEqual(seen.status, 200);
  assert.strictEqual(seen.body.length, 6);
  assert.strictEqual((await call("teacher2", "GET", `${url(i3)}/photo`)).status, 404);

  assert.strictEqual((await call("teacher", "PATCH", url(i3), { done: true })).status, 200);
  // The admin ticks the last one: managers may tick any run.
  const last = await call("admin", "PATCH", url(i2), { done: true });
  assert.strictEqual(last.body.run.status, "done");
  assert.ok(["done", "late"].includes(last.body.run.state));

  // Only the ticker or a manager may untick.
  const untickOther = await call("teacher", "PATCH", url(i2), { done: false });
  assert.strictEqual(untickOther.status, 403);
  const untickOwn = await call("teacher", "PATCH", url(i1), { done: false });
  assert.strictEqual(untickOwn.status, 200);
  assert.strictEqual(untickOwn.body.run.status, "open");
  assert.strictEqual(untickOwn.body.run.completedAt, "");
  await call("teacher", "PATCH", url(i1), { done: true });
});

test("late: done after the due time is late; open past due is overdue", () => {
  const d = { status: "done", late: true, dueDate: MON, dueAt: atIST(MON, "09:00").toISOString() };
  assert.strictEqual(svc.stateOf(d, atIST(MON, "10:00")), "late");
  const open = { status: "open", dueDate: MON, dueAt: atIST(MON, "09:00").toISOString() };
  assert.strictEqual(svc.stateOf(open, atIST(MON, "08:59")), "open");
  assert.strictEqual(svc.stateOf(open, atIST(MON, "09:30")), "overdue");
  assert.strictEqual(svc.stateOf(open, atIST("2027-01-12", "09:30")), "missed", "locked after 7 days");
});

test("shared run: one run for the group; anyone assigned ticks", async () => {
  const r = await call("admin", "POST", "/api/staff-checklists/manage/checklists", {
    kind: "audit", title: "First-aid box", items: ["Plasters stocked", "Antiseptic in date"],
    schedule: { frequency: "weekly", weekday: "wed", dueTime: "12:00" },
    assign: { roles: ["reception"], userIds: ["t2"] }, completion: "anyone",
  });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const cid = r.body.checklist.id;
  await svc.ensureRuns("S1", MON, { force: true });
  const id = `${cid}__w${MON}__all`;
  const run = fake.peek("staffChecklistRuns", id);
  assert.deepStrictEqual(run.assigneeIds.sort(), ["r1", "t2"]);
  assert.strictEqual(run.dueDate, "2027-01-06");
  const tick = await call("desk", "PATCH", `/api/staff-checklists/runs/${id}/items/${run.items[0].id}`, { done: true });
  assert.strictEqual(tick.status, 200);
  assert.strictEqual((await call("teacher", "PATCH", `/api/staff-checklists/runs/${id}/items/${run.items[1].id}`, { done: true })).status, 403);
  // The weekly audit stays on Uma's list until done, even on Monday.
  const mine = await svc.myRuns("S1", "t2", atIST(MON, "08:00"));
  assert.ok(mine.some(m => m.id === id));
});

test("onboarding: started per new hire, by name or login", async () => {
  const r = await call("admin", "POST", "/api/staff-checklists/manage/checklists", {
    kind: "onboarding", title: "New staff onboarding", items: ["Documents collected", "ID card issued"],
    schedule: {}, assign: { userIds: ["a1"] },
  });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.checklist.completion, "anyone");
  const cid = r.body.checklist.id;
  assert.strictEqual((await call("teacher", "POST", `/api/staff-checklists/manage/checklists/${cid}/onboarding`, { subjectName: "Neha", dueDate: "2027-01-15" })).status, 403);
  assert.strictEqual((await call("admin", "POST", `/api/staff-checklists/manage/checklists/${cid}/onboarding`, { dueDate: "2027-01-15" })).body.code, "NO_SUBJECT");
  assert.strictEqual((await call("admin", "POST", `/api/staff-checklists/manage/checklists/${openingId}/onboarding`, { subjectName: "Neha", dueDate: "2027-01-15" })).body.code, "BAD_KIND");
  const s = await call("admin", "POST", `/api/staff-checklists/manage/checklists/${cid}/onboarding`, { subjectName: "Neha Joshi", dueDate: "2027-01-15" });
  assert.strictEqual(s.status, 200, JSON.stringify(s.body));
  const run = fake.peek("staffChecklistRuns", s.body.runIds[0]);
  assert.deepStrictEqual(run.subject, { userId: "", name: "Neha Joshi" });
  assert.deepStrictEqual(run.assigneeIds, ["a1"]);
  const byLogin = await call("admin", "POST", `/api/staff-checklists/manage/checklists/${cid}/onboarding`, { subjectUserId: "t2", dueDate: "2027-01-15" });
  assert.strictEqual(fake.peek("staffChecklistRuns", byLogin.body.runIds[0]).subject.name, "Uma");
});

test("edit keeps the kind; archive hides it and stops new runs; other school is 404", async () => {
  const e = await call("admin", "PUT", `/api/staff-checklists/manage/checklists/${openingId}`, { ...opening, kind: "oneoff", title: "Opening checks v2" });
  assert.strictEqual(e.status, 200, JSON.stringify(e.body));
  assert.strictEqual(e.body.checklist.kind, "daily");
  assert.strictEqual(e.body.checklist.title, "Opening checks v2");
  assert.strictEqual((await call("otherSchl", "PUT", `/api/staff-checklists/manage/checklists/${openingId}`, opening)).status, 404);
  assert.strictEqual((await call("otherSchl", "DELETE", `/api/staff-checklists/manage/checklists/${openingId}`)).status, 404);
  const list = await call("otherSchl", "GET", "/api/staff-checklists/manage/checklists");
  assert.strictEqual(list.body.checklists.length, 0);
});

test("today and compliance count runs by state, checklist and person", async () => {
  const t = await svc.today("S1", atIST(MON, "10:00"));
  assert.strictEqual(t.date, MON);
  const openingRuns = t.runs.filter(r => r.checklistId === openingId);
  assert.strictEqual(openingRuns.length, 2);
  // Tara finished before the due time (ticked "now", before 2027); Uma has not started.
  assert.deepStrictEqual(openingRuns.map(r => r.state).sort(), ["done", "overdue"]);
  const c = await svc.compliance("S1", { from: MON, to: MON }, atIST(MON, "10:00"));
  const row = c.byChecklist.find(x => x.checklistId === openingId);
  assert.strictEqual(row.total, 2);
  assert.strictEqual(row.done + row.late, 1);
  assert.strictEqual(row.overdue, 1);
  const uma = c.byPerson.find(p => p.userId === "t2");
  assert.ok(uma.total >= 1);
  const tooLong = await call("admin", "GET", "/api/staff-checklists/manage/compliance?from=2027-01-01&to=2027-06-01");
  assert.strictEqual(tooLong.status, 400);
  assert.strictEqual(tooLong.body.code, "RANGE_TOO_LONG");
});

test("scheduler: overdue to assignees at +15 min, escalation to managers at +60, once each", async () => {
  const sent = { overdue: [], escalated: [] };
  const notify = {
    checklistOverdue: async run => { sent.overdue.push(run.id); },
    checklistEscalated: async ({ runs }) => { sent.escalated.push(...runs.map(r => r.id)); },
  };
  const uma = `${openingId}__${MON}__t2`;
  await scheduler.runOnce({ now: atIST(MON, "09:10"), notify });
  assert.ok(!sent.overdue.includes(uma), "not yet");
  await scheduler.runOnce({ now: atIST(MON, "09:20"), notify });
  assert.ok(sent.overdue.includes(uma));
  assert.ok(!sent.escalated.includes(uma));
  await scheduler.runOnce({ now: atIST(MON, "09:25"), notify });
  assert.strictEqual(sent.overdue.filter(x => x === uma).length, 1, "once per stage");
  await scheduler.runOnce({ now: atIST(MON, "10:05"), notify });
  assert.ok(sent.escalated.includes(uma));
  const tara = `${openingId}__${MON}__t1`;
  assert.ok(!sent.overdue.includes(tara), "a done run is never chased");
  assert.deepStrictEqual(scheduler.stagesFor(atIST(MON, "09:00").toISOString(), atIST("2027-01-05", "09:30")), [], "stale after a day");
});

test("archive: hidden from the list, no new runs", async () => {
  assert.strictEqual((await call("teacher", "DELETE", `/api/staff-checklists/manage/checklists/${openingId}`)).status, 403);
  const a = await call("admin", "DELETE", `/api/staff-checklists/manage/checklists/${openingId}`);
  assert.strictEqual(a.status, 200);
  const list = await call("admin", "GET", "/api/staff-checklists/manage/checklists");
  assert.ok(!list.body.checklists.some(c => c.id === openingId));
  const all = await call("admin", "GET", "/api/staff-checklists/manage/checklists?archived=1");
  assert.ok(all.body.checklists.some(c => c.id === openingId && c.status === "archived"));
  await svc.ensureRuns("S1", "2027-01-05", { force: true });
  assert.strictEqual(fake.peek("staffChecklistRuns", `${openingId}__2027-01-05__t1`), null);
});

test("created after the due time: nothing owed today, runs from the next day", async () => {
  const c = await svc.createChecklist("S1", {
    kind: "daily", title: "Afternoon-made list", items: [{ text: "Door checked" }],
    schedule: { days: ["mon", "tue", "wed", "thu", "fri"], dueTime: "09:00" },
    assign: { userIds: ["t1"] },
  }, { id: "a1", name: "Asha" });
  const setCreated = at => db.collection("staffChecklists").doc(c.id).set({ createdAt: at.toISOString() }, { merge: true });

  await setCreated(atIST(MON, "16:00"));            // made at 4 PM, due 9 AM
  svc._forget("S1");
  await svc.ensureRuns("S1", MON, { force: true });
  assert.strictEqual(fake.peek("staffChecklistRuns", `${c.id}__${MON}__t1`), null, "today was already past due");
  await svc.ensureRuns("S1", "2027-01-05", { force: true });
  assert.ok(fake.peek("staffChecklistRuns", `${c.id}__2027-01-05__t1`), "tomorrow's run is made");

  await setCreated(atIST("2027-01-06", "08:00"));   // made at 8 AM, due 9 AM: today counts
  svc._forget("S1");
  await svc.ensureRuns("S1", "2027-01-06", { force: true });
  assert.ok(fake.peek("staffChecklistRuns", `${c.id}__2027-01-06__t1`), "still ahead of the due time");
});
