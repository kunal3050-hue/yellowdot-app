/**
 * hiring.test.js — Staff Hiring
 *
 * Openings with a public apply link, applicants through the stages to hired
 * or not selected, interviews and CVs. Only the advert is public; applicants
 * are seen by the school's hiring managers and nobody else.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { setup, PDF } = require("./helpers/staffDevelopmentApp");
const t = setup();
const { call } = t;
test.before(t.start);
test.after(t.stop);

const JOB = { title: "Nursery Teacher", description: "Lead a class", pay: "20,000", status: "open" };
const PERSON = { name: "Neha K", phone: "98000 00101", consent: true };
const newJob = async (extra = {}) => (await call("owner", "POST", "/api/hiring/openings", { ...JOB, ...extra })).body.opening;
const newApplicant = async (openingId, extra = {}) =>
  (await call("owner", "POST", "/api/hiring/applicants", { openingId, name: "Sana S", phone: "9800000102", source: "referral", ...extra })).body.applicant;

test("hiring is closed to staff without the page, and to parents", async () => {
  for (const who of ["teacher", "noModule", "parent"]) {
    assert.strictEqual((await call(who, "GET", "/api/hiring/applicants")).status, 403, who);
  }
});

test("a role with view only cannot change anything", async () => {
  const job = await newJob();
  const a = await newApplicant(job.id);
  assert.strictEqual((await call("viewer", "GET", "/api/hiring/openings")).status, 200);
  const tries = [
    ["POST", "/api/hiring/openings", JOB], ["PUT", `/api/hiring/openings/${job.id}`, JOB], ["DELETE", `/api/hiring/openings/${job.id}`],
    ["POST", "/api/hiring/applicants", {}], ["PUT", `/api/hiring/applicants/${a.id}`, {}], ["DELETE", `/api/hiring/applicants/${a.id}`],
    ["POST", `/api/hiring/applicants/${a.id}/stage`, { stage: "rejected", reason: "pay" }], ["POST", `/api/hiring/applicants/${a.id}/hire`, { staffId: "st1" }],
    ["PUT", `/api/hiring/applicants/${a.id}/cv`, PDF], ["POST", `/api/hiring/applicants/${a.id}/interviews`, {}],
  ];
  for (const [m, url, body] of tries) assert.strictEqual((await call("viewer", m, url, body)).status, 403, `${m} ${url}`);
});

test("the public page shows the advert and nothing internal", async () => {
  const job = await newJob({ designationId: "d-help" });
  const r = await call("", "GET", `/api/public/jobs/${job.id}`);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(Object.keys(r.body.job).sort(),
    ["description", "employmentType", "id", "lastDate", "pay", "place", "positions", "requirements", "schoolName", "title"]);
});

test("a draft, closed, offline-only, past or unknown job is not public", async () => {
  for (const extra of [{ status: "draft" }, { status: "closed" }, { acceptOnline: false }, { lastDate: "2020-01-01" }]) {
    const job = await newJob(extra);
    assert.strictEqual((await call("", "GET", `/api/public/jobs/${job.id}`)).status, 404, JSON.stringify(extra));
    assert.strictEqual((await call("", "POST", `/api/public/jobs/${job.id}/apply`, PERSON)).status, 404);
  }
  assert.strictEqual((await call("", "GET", "/api/public/jobs/nope-nope")).status, 404);
});

test("applying online: consent, a real CV, the alert, and no bots", async () => {
  const job = await newJob({ title: "Music Teacher" });
  const url = `/api/public/jobs/${job.id}/apply`;
  assert.strictEqual((await call("", "POST", url, { ...PERSON, consent: false })).body.code, "NO_CONSENT");
  assert.strictEqual((await call("", "POST", url, { ...PERSON, phone: "12" })).body.code, "BAD_PHONE");
  assert.strictEqual((await call("", "POST", url, { ...PERSON, cv: { data: Buffer.from("<html>").toString("base64") } })).body.code, "BAD_FILE");
  assert.deepStrictEqual((await call("", "POST", url, { ...PERSON, website: "spam" })).body, { ok: true });

  const ok = await call("", "POST", url, { ...PERSON, stage: "hired", cv: { data: PDF.toString("base64") } });
  assert.deepStrictEqual(ok.body, { ok: true });
  const list = (await call("owner", "GET", `/api/hiring/applicants?openingId=${job.id}`)).body.applicants;
  assert.strictEqual(list.length, 1, "the bot's was not saved");
  assert.strictEqual(list[0].stage, "new");
  assert.strictEqual(list[0].source, "online");
  assert.strictEqual(list[0].cv.path, undefined);

  const alert = await t.alertFor("o1", x => x.title.includes("Music Teacher"));
  assert.ok(alert, "the owner is told");
  assert.strictEqual(alert.deepLink, `/staff/hiring?applicant=${list[0].id}`);

  const cv = await call("owner", "GET", `/api/hiring/applicants/${list[0].id}/cv`);
  assert.deepStrictEqual(cv.body, PDF);
  assert.match(cv.headers.get("content-disposition"), /^attachment/);
  assert.strictEqual(cv.headers.get("x-content-type-options"), "nosniff");
});

test("one connection cannot keep applying", async () => {
  const job = await newJob();
  let last;
  for (let i = 0; i < 10; i += 1) last = await call("", "POST", `/api/public/jobs/${job.id}/apply`, PERSON);
  assert.strictEqual(last.status, 429);
});

test("stages: free moves, a reason to turn down, reopening, and no jump to hired", async () => {
  const a = await newApplicant((await newJob()).id);
  const stage = body => call("owner", "POST", `/api/hiring/applicants/${a.id}/stage`, body);
  assert.strictEqual((await stage({ stage: "offered" })).body.applicant.stage, "offered");
  assert.strictEqual((await stage({ stage: "hired" })).status, 400);
  assert.strictEqual((await stage({ stage: "rejected" })).status, 400);
  assert.strictEqual((await stage({ stage: "rejected", reason: "pay", note: "Too low" })).body.applicant.rejectReason, "pay");
  const back = (await stage({ stage: "shortlisted" })).body.applicant;
  assert.strictEqual(back.rejectReason, "");
  const full = (await call("owner", "GET", `/api/hiring/applicants/${a.id}`)).body;
  assert.strictEqual(full.activity.filter(x => x.type === "stage").length, 3);
});

test("hiring links the new employee, once, and only from this school", async () => {
  const job = await newJob();
  const a = await newApplicant(job.id);
  const hire = staffId => call("owner", "POST", `/api/hiring/applicants/${a.id}/hire`, { staffId });
  assert.strictEqual((await hire("st9")).status, 404);
  const done = await hire("st1");
  assert.strictEqual(done.body.applicant.stage, "hired");
  assert.strictEqual(done.body.applicant.staffId, "st1");
  assert.strictEqual((await hire("st1")).status, 409);
  assert.strictEqual((await call("owner", "POST", `/api/hiring/applicants/${a.id}/stage`, { stage: "new" })).status, 409);
  const o = (await call("owner", "GET", "/api/hiring/openings")).body.openings.find(x => x.id === job.id);
  assert.deepStrictEqual(o.counts, { total: 1, fresh: 0, active: 0, hired: 1 });
});

test("an interview moves the applicant on, tells the interviewer, and keeps its result", async () => {
  const a = await newApplicant((await newJob()).id, { name: "Ivy Interview" });
  const url = `/api/hiring/applicants/${a.id}/interviews`;
  assert.strictEqual((await call("owner", "POST", url, { date: "2030-01-05", time: "11:00", interviewerId: "x1" })).body.code, "BAD_INTERVIEWER");
  const set = (await call("owner", "POST", url, { date: "2030-01-05", time: "11:00", place: "Hall", interviewerId: "t1" })).body.applicant;
  assert.strictEqual(set.stage, "interview");
  const alert = await t.alertFor("t1", x => x.message.includes("Ivy Interview"));
  assert.match(alert.message, /Hall/);
  assert.ok((await call("owner", "GET", "/api/hiring/interviews")).body.interviews.some(i => i.applicantId === a.id));
  const after = (await call("owner", "PUT", `${url}/${set.interviews[0].id}`, { result: "yes", feedback: "Warm" })).body.applicant;
  assert.strictEqual(after.interviews[0].place, "Hall");
  assert.strictEqual(after.interviews[0].result, "yes");
  assert.ok(!(await call("owner", "GET", "/api/hiring/interviews")).body.interviews.some(i => i.applicantId === a.id));
});

test("the same phone on another application is shown to staff", async () => {
  const job = await newJob();
  const one = await newApplicant(job.id, { phone: "+91 97000 11111" });
  const two = await newApplicant(job.id, { phone: "9700011111" });
  assert.deepStrictEqual((await call("owner", "GET", `/api/hiring/applicants/${two.id}`)).body.others.map(o => o.id), [one.id]);
});

test("deleting an applicant erases the CV and history; a job with applicants stays", async () => {
  const job = await newJob();
  const a = await newApplicant(job.id);
  await call("owner", "PUT", `/api/hiring/applicants/${a.id}/cv`, PDF);
  assert.ok([...t.files.keys()].some(k => k.includes(a.id)));
  assert.strictEqual((await call("owner", "DELETE", `/api/hiring/openings/${job.id}`)).status, 409);
  assert.strictEqual((await call("owner", "DELETE", `/api/hiring/applicants/${a.id}`)).status, 200);
  assert.ok(![...t.files.keys()].some(k => k.includes(a.id)));
  assert.strictEqual((await t.db.collection("jobApplicantActivity").where("applicantId", "==", a.id).get()).docs.length, 0);
  assert.strictEqual((await call("owner", "DELETE", `/api/hiring/openings/${job.id}`)).status, 200);
});

test("another school cannot see or touch anything", async () => {
  const job = await newJob();
  const a = await newApplicant(job.id);
  assert.deepStrictEqual((await call("otherSchl", "GET", "/api/hiring/applicants")).body.applicants, []);
  assert.deepStrictEqual((await call("otherSchl", "GET", "/api/hiring/openings")).body.openings, []);
  for (const [m, url, body] of [
    ["GET", `/api/hiring/applicants/${a.id}`], ["DELETE", `/api/hiring/applicants/${a.id}`], ["PUT", `/api/hiring/openings/${job.id}`, JOB],
    ["GET", `/api/hiring/applicants/${a.id}/cv`], ["POST", "/api/hiring/applicants", { openingId: job.id, name: "Z", phone: "9800000000" }],
    ["POST", `/api/hiring/applicants/${a.id}/stage`, { stage: "offered" }],
  ]) assert.strictEqual((await call("otherSchl", m, url, body)).status, 404, `${m} ${url}`);
});
