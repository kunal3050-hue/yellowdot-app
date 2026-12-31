/**
 * training.test.js — Staff Training
 *
 * Trainings say who must have them and how long they last; records come from
 * the office, the employee, a session or a course; who is missing what is
 * worked out on read; reminders go out once per stage. Employees see their
 * own records only, and never a course's right answers.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { setup, PDF } = require("./helpers/staffDevelopmentApp");
const { schoolToday } = require("../utils/schoolDate");
const t = setup();
const { call } = t;
const svc = require("../services/trainingService");
const reminders = require("../services/staffDevelopmentReminders");
test.before(t.start);
test.after(t.stop);

const M = "/api/training/manage";
const TODAY = schoolToday();
const day = n => svc.addDays(TODAY, n);
const newTraining = async (extra = {}) => (await call("owner", "POST", `${M}/trainings`, { name: "First aid", validityMonths: 12, ...extra })).body.training;
const newRecord = async (trainingId, staffId, completedOn, expiresOn) =>
  (await call("owner", "POST", `${M}/records`, { trainingId, staffId, completedOn, expiresOn })).body.record;
const rowsFor = async id => (await call("owner", "GET", `${M}/compliance`)).body.rows.filter(r => r.trainingId === id);
const archive = id => call("owner", "POST", `${M}/trainings/${id}/archive`, { archived: true });

test("dates: month ends and expiry", () => {
  assert.strictEqual(svc.addMonths("2026-01-31", 1), "2026-02-28");
  assert.strictEqual(svc.addMonths("2024-02-29", 12), "2025-02-28");
  assert.strictEqual(svc.addMonths("2026-11-15", 3), "2027-02-15");
});

test("the best confirmed record decides the state", () => {
  const rec = (status, expiresOn, completedOn = "2026-01-01") => ({ id: "r", status, expiresOn, completedOn });
  const on = "2026-06-01";
  assert.strictEqual(svc.stateOf([], on).state, "missing");
  assert.strictEqual(svc.stateOf([rec("pending", "2027-01-01")], on).state, "waiting");
  assert.strictEqual(svc.stateOf([rec("rejected", "2027-01-01")], on).state, "missing");
  assert.strictEqual(svc.stateOf([rec("verified", "2026-05-31")], on).state, "expired");
  assert.strictEqual(svc.stateOf([rec("verified", on)], on).state, "expiring");
  assert.strictEqual(svc.stateOf([rec("verified", "2026-07-02")], on).state, "valid");
  assert.strictEqual(svc.stateOf([rec("verified", "2026-05-01"), rec("verified", "")], on).state, "valid");
});

test("who may do what", async () => {
  assert.strictEqual((await call("teacher", "GET", "/api/training/mine")).status, 200);
  assert.strictEqual((await call("teacher", "GET", `${M}/records`)).status, 403);
  assert.strictEqual((await call("noModule", "GET", "/api/training/mine")).status, 403);
  assert.strictEqual((await call("parent", "GET", "/api/training/mine")).status, 403);
  assert.strictEqual((await call("viewer", "GET", `${M}/records`)).status, 200);
  assert.strictEqual((await call("viewer", "POST", `${M}/trainings`, { name: "X" })).status, 403);
  assert.strictEqual((await call("viewer", "POST", `${M}/records`, {})).status, 403);
});

test("required for everyone, a role or a designation; people who left are out", async () => {
  const all = await newTraining({ requiredFor: { everyone: true } });
  const helpers = await newTraining({ name: "Hygiene", requiredFor: { designationIds: ["d-help"] } });
  const teachers = await newTraining({ name: "Phonics", requiredFor: { roles: ["teacher"] } });
  assert.deepStrictEqual((await rowsFor(all.id)).map(r => r.staffId).sort(), ["st1", "st2", "st3"]);
  assert.deepStrictEqual((await rowsFor(helpers.id)).map(r => r.staffId), ["st3"]);
  assert.deepStrictEqual((await rowsFor(teachers.id)).map(r => r.staffId).sort(), ["st1", "st2"]);
  assert.ok(!("userId" in (await rowsFor(all.id))[0]));
  assert.strictEqual((await call("owner", "POST", `${M}/trainings`, { name: "Y", requiredFor: { designationIds: ["d-other"] } })).status, 404);
  for (const x of [all, helpers, teachers]) await archive(x.id);
});

test("an office record counts at once, its expiry worked out or given", async () => {
  const x = await newTraining({ requiredFor: { everyone: true } });
  const r = await newRecord(x.id, "st1", day(-10));
  assert.strictEqual(r.expiresOn, svc.addMonths(day(-10), 12));
  assert.strictEqual((await rowsFor(x.id)).find(q => q.staffId === "st1").state, "valid");
  assert.strictEqual((await call("owner", "POST", `${M}/records`, { trainingId: x.id, staffId: "st1", completedOn: day(1) })).body.code, "BAD_DATE");
  assert.strictEqual((await call("owner", "POST", `${M}/records`, { trainingId: x.id, staffId: "st4", completedOn: day(-1) })).body.code, "BAD_STAFF");
  const moved = (await call("owner", "PUT", `${M}/records/${r.id}`, { completedOn: day(-20) })).body.record;
  assert.strictEqual(moved.expiresOn, svc.addMonths(day(-20), 12));
  await archive(x.id);
});

test("an employee's own record waits for the office, and is theirs alone", async () => {
  const x = await newTraining({ name: "Fire safety", requiredFor: { everyone: true } });
  const sent = (await call("teacher", "POST", "/api/training/mine/records", { trainingId: x.id, completedOn: day(-2), status: "verified" })).body.record;
  assert.strictEqual(sent.status, "pending");
  assert.ok(await t.alertFor("o1", a => a.message.includes("Fire safety")));
  const cert = `/api/training/mine/records/${sent.id}/certificate`;
  assert.strictEqual((await call("teacher", "PUT", cert, Buffer.from("<svg>"))).body.code, "BAD_FILE");
  assert.strictEqual((await call("teacher", "PUT", cert, PDF)).status, 200);
  assert.deepStrictEqual((await call("teacher", "GET", cert)).body, PDF);
  assert.strictEqual((await call("teacher2", "GET", cert)).status, 404);
  assert.strictEqual((await call("teacher2", "DELETE", `/api/training/mine/records/${sent.id}`)).status, 404);
  assert.ok(!(await call("teacher2", "GET", "/api/training/mine")).body.records.length);

  assert.strictEqual((await call("owner", "POST", `${M}/records/${sent.id}/check`, { ok: false })).body.code, "NO_REASON");
  assert.strictEqual((await call("owner", "POST", `${M}/records/${sent.id}/check`, { ok: true })).body.record.status, "verified");
  assert.ok(await t.alertFor("t1", a => a.message.includes("Fire safety")));
  assert.strictEqual((await call("teacher", "DELETE", `/api/training/mine/records/${sent.id}`)).status, 409);
  assert.strictEqual((await call("teacher", "PUT", cert, PDF)).status, 409);
  await archive(x.id);
});

test("a login with no employee record sees courses but cannot send records", async () => {
  const m = (await call("unlinked", "GET", "/api/training/mine")).body;
  assert.strictEqual(m.linked, false);
  assert.strictEqual((await call("unlinked", "POST", "/api/training/mine/records", {})).body.code, "NOT_LINKED");
});

test("a course: hidden until published, answers never sent, a pass writes the record", async () => {
  const x = await newTraining({ name: "Child safety", requiredFor: { everyone: true } });
  const course = {
    passMark: 80, lessons: [{ title: "One", text: "Read", videoUrl: "https://youtu.be/abc" }],
    questions: [{ text: "Q1", options: ["a", "b"], answer: 1 }, { text: "Q2", options: ["a", "b"], answer: 0 }],
  };
  assert.strictEqual((await call("owner", "PUT", `${M}/trainings/${x.id}/course`, { ...course, lessons: [], published: true })).body.code, "NOT_READY");
  assert.strictEqual((await call("owner", "PUT", `${M}/trainings/${x.id}/course`, { ...course, lessons: [{ title: "x", videoUrl: "javascript:alert(1)" }] })).body.code, "BAD_LINK");
  let saved = (await call("owner", "PUT", `${M}/trainings/${x.id}/course`, course)).body.training;
  assert.strictEqual((await call("teacher", "GET", `/api/training/courses/${x.id}`)).status, 404);
  const lessonId = saved.course.lessons[0].id;
  saved = (await call("owner", "PUT", `${M}/trainings/${x.id}/course/lessons/${lessonId}/file?name=Guide.pdf`, PDF)).body.training;
  assert.strictEqual(saved.course.lessons[0].file.name, "Guide.pdf");
  assert.strictEqual(saved.course.lessons[0].file.path, undefined);
  await call("owner", "PUT", `${M}/trainings/${x.id}/course`, { ...saved.course, published: true });

  const got = await call("teacher", "GET", `/api/training/courses/${x.id}`);
  assert.ok(!JSON.stringify(got.body).includes("\"answer\""));
  assert.deepStrictEqual((await call("teacher", "GET", `/api/training/courses/${x.id}/lessons/${lessonId}/file`)).body, PDF, "saving the course keeps the file");
  const [q1, q2] = got.body.course.questions;
  const submit = answers => call("teacher", "POST", `/api/training/courses/${x.id}/submit`, { answers });
  assert.strictEqual((await submit({ [q1.id]: 1 })).body.code, "INCOMPLETE");
  const failed = (await submit({ [q1.id]: 1, [q2.id]: 1 })).body.result;
  assert.deepStrictEqual([failed.passed, failed.score, failed.wrong], [false, 50, [q2.id]]);
  assert.strictEqual((await rowsFor(x.id)).find(r => r.staffId === "st1").state, "missing");
  await submit({ [q1.id]: 1, [q2.id]: 0 });
  await submit({ [q1.id]: 1, [q2.id]: 0 });
  const own = (await call("teacher", "GET", "/api/training/mine")).body.records.filter(r => r.trainingId === x.id);
  assert.strictEqual(own.length, 1, "passing twice in a day is one record");
  assert.strictEqual(own[0].score, 100);
  await archive(x.id);
  assert.strictEqual((await call("teacher", "GET", `/api/training/courses/${x.id}`)).status, 404);
});

test("a session: invites, attendance that can be corrected, and no early marking", async () => {
  const x = await newTraining({ name: "Evacuation" });
  const save = (id, body) => call("owner", id ? "PUT" : "POST", `${M}/sessions${id ? `/${id}` : ""}`, { trainingId: x.id, startTime: "15:00", ...body });
  assert.strictEqual((await save("", { date: TODAY, staffIds: ["st9"] })).body.code, "BAD_STAFF");
  const later = (await save("", { date: day(3), staffIds: ["st1"], place: "Hall" })).body.session;
  assert.ok(await t.alertFor("t1", a => a.title.includes("Evacuation")));
  assert.strictEqual((await call("teacher", "GET", "/api/training/mine")).body.sessions[0].id, later.id);
  assert.strictEqual((await call("owner", "POST", `${M}/sessions/${later.id}/attendance`, { attendedIds: ["st1"] })).body.code, "TOO_EARLY");

  const s = (await save("", { date: TODAY, staffIds: ["st1", "st3"] })).body.session;
  const mark = ids => call("owner", "POST", `${M}/sessions/${s.id}/attendance`, { attendedIds: ids });
  await mark(["st1", "st2"]);
  const held = async () => (await call("owner", "GET", `${M}/records`)).body.records.filter(r => r.sessionId === s.id).map(r => r.staffId);
  assert.deepStrictEqual(await held(), ["st1"], "only those invited");
  await mark(["st3"]);
  assert.deepStrictEqual(await held(), ["st3"]);
  assert.strictEqual((await save(s.id, { date: TODAY, staffIds: ["st1"] })).status, 409);
  assert.strictEqual((await call("owner", "POST", `${M}/sessions/${later.id}/cancel`)).body.session.status, "cancelled");
  await archive(x.id);
});

test("another school cannot see or touch anything", async () => {
  const x = await newTraining();
  const r = await newRecord(x.id, "st1", day(-1));
  assert.deepStrictEqual((await call("otherSchl", "GET", `${M}/records`)).body.records, []);
  assert.deepStrictEqual((await call("otherSchl", "GET", `${M}/trainings`)).body.trainings, []);
  for (const [m, url, body] of [
    ["PUT", `${M}/trainings/${x.id}`, { name: "Z" }], ["PUT", `${M}/trainings/${x.id}/course`, {}], ["DELETE", `${M}/records/${r.id}`],
    ["PUT", `${M}/records/${r.id}/certificate`, PDF], ["POST", `${M}/records`, { trainingId: x.id, staffId: "st9", completedOn: day(-1) }],
  ]) assert.strictEqual((await call("otherSchl", m, url, body)).status, 404, `${m} ${url}`);
  await archive(x.id);
});

test("reminders: the stage a record is in now, once each, in school hours", async () => {
  const x = await newTraining({ name: "Reminded", requiredFor: { everyone: true } });
  const soon = await newRecord(x.id, "st1", day(-300), day(5));
  const gone = await newRecord(x.id, "st2", day(-400), day(-3));
  await newRecord(x.id, "st3", day(-300), day(5));                       // no login: nobody to tell
  const got = [];
  const notify = {
    trainingExpiry: async a => got.push([a.row.staffId, a.stage]),
    trainingSession: async () => {}, interviewToday: async a => got.push(["interview", a.interview.applicantName]), trainingWeekly: async a => got.push(["week", a.lacking]),
  };
  const at = (d, hhmm) => new Date(`${d}T${hhmm}:00+05:30`);
  assert.deepStrictEqual(await reminders.runOnce({ now: at(TODAY, "07:00"), notify }), []);
  await reminders.runOnce({ now: at(TODAY, "10:00"), notify });
  const mine = got.filter(g => ["st1", "st2", "st3"].includes(g[0])).sort();
  assert.deepStrictEqual(mine, [["st1", "7"], ["st2", "expired"]]);
  const before = got.length;
  await reminders.runOnce({ now: at(TODAY, "10:30"), notify });
  assert.strictEqual(got.length, before, "never twice");
  assert.ok(soon.id && gone.id);
  assert.strictEqual(reminders.stageFor(day(-31), TODAY), null, "long expired is left to the Monday count");
  assert.strictEqual(reminders.stageFor(day(20), TODAY), "30");
  assert.strictEqual(reminders.stageFor("", TODAY), null);
  await archive(x.id);
});
