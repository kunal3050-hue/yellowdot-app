/**
 * assessments.test.js — Assessments & Progress Reports
 *
 * Terms split the April–March year into 2, 3 or 4. A teacher rates a child on
 * the skills of the class's age group, writes remarks, picks highlights from
 * the term's Child Journey observations, and submits; the admin tier sends it
 * back or publishes it; parents see only published reports of their own
 * child, and can download each as a PDF. Every lookup school-scoped.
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
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha",  permissions: ["assessments"] },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara",  permissions: ["assessments"] },
  noModule:  { userId: "t2", role: "teacher",      schoolId: "S1", name: "Ravi",  permissions: ["attendance"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi",  permissions: ["assessments"] },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera" },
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

const svc = require("../services/assessmentService");
const { getAcademicYear } = require("../utils/academicYear");
const { schoolToday } = require("../utils/schoolDate");
const TODAY = schoolToday();
const YEAR = getAcademicYear(TODAY);
const TERM = svc.currentTerm(2, TODAY);      // the default is two terms

fake.seed("classes", "c-but", { schoolId: "S1", name: "Butterfly", status: "Active" });
fake.seed("classes", "c-sun", { schoolId: "S1", name: "Sunflower", status: "Active" });
fake.seed("classes", "c-x",   { schoolId: "S2", name: "Elsewhere", status: "Active" });
fake.seed("students", "YD001", { studentId: "YD001", studentName: "Aarav Sharma", schoolId: "S1", classId: "c-but", class: "Butterfly", status: "Active" });
fake.seed("students", "YD002", { studentId: "YD002", studentName: "Diya Patel",   schoolId: "S1", classId: "c-but", class: "Butterfly", status: "Active" });
fake.seed("students", "YD003", { studentId: "YD003", studentName: "Kabir Iyer",   schoolId: "S1", classId: "c-sun", class: "Sunflower", status: "Active" });
fake.seed("students", "YD009", { studentId: "YD009", studentName: "Elsewhere Kid", schoolId: "S2", classId: "c-x", class: "Elsewhere", status: "Active" });
const obs = (id, studentId, date, text, visibility = "all_parents") => fake.seed("journeyEntries", id, {
  schoolId: "S1", studentId, date, kind: "observation", domain: "social", level: 4, observationText: text, visibility,
});
obs("o1", "YD001", TERM.start, "Helped a friend tidy up.");
obs("o2", "YD001", TERM.start, "Counted ten blocks.", "staff_only");
obs("o3", "YD001", "2001-01-01", "Long ago, another term.");
obs("o4", "YD002", TERM.start, "Someone else's moment.");

const app = express();
app.use(express.json());
app.use(require("../routes/assessmentRoutes"));
app.use(require("../routes/parentRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method, headers: { "content-type": "application/json", "x-test-user": who },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  if (type.includes("application/pdf")) return { status: res.status, pdf: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  return { status: res.status, body: await res.json().catch(() => null) };
}

const childUrl = (id, term = TERM.id) => `/api/assessments/children/${id}?term=${term}`;
const rateAll = (skills, rating = "achieved") => Object.fromEntries(skills.map(s => [s.id, rating]));

test("terms split April to March into equal parts", () => {
  const two = svc.termsOf("2026-27", 2);
  assert.deepEqual(two.map(t => [t.id, t.start, t.end]), [
    ["2026-27-T1", "2026-04-01", "2026-09-30"],
    ["2026-27-T2", "2026-10-01", "2027-03-31"],
  ]);
  const three = svc.termsOf("2026-27", 3);
  assert.deepEqual(three.map(t => t.end), ["2026-07-31", "2026-11-30", "2027-03-31"]);
  const four = svc.termsOf("2027-28", 4);
  assert.equal(four[3].start, "2028-01-01");
  assert.equal(four[3].end, "2028-03-31");
  assert.equal(svc.currentTerm(2, "2027-03-31").id, "2026-27-T2");
  assert.equal(svc.currentTerm(2, "2027-04-01").id, "2027-28-T1");
});

test("the academic year now turns over on 1 April", () => {
  assert.equal(getAcademicYear("2027-03-31"), "2026-27");
  assert.equal(getAcademicYear("2027-04-01"), "2027-28");
});

test("staff without the page are refused; parents cannot use the staff API", async () => {
  assert.equal((await call("noModule", "GET", "/api/assessments/meta")).status, 403);
  assert.equal((await call("parent", "GET", "/api/assessments/meta")).status, 403);
});

test("a class without an age group cannot be assessed until the admin sets one", async () => {
  const r = await call("teacher", "GET", childUrl("YD001"));
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "NEEDS_AGE_GROUP");
  assert.equal((await call("teacher", "PUT", "/api/assessments/settings", { classAgeGroups: { "c-but": "nursery" } })).status, 403);
  const s = await call("admin", "PUT", "/api/assessments/settings", { classAgeGroups: { "c-but": "nursery", "c-sun": "junior_kg", "c-x": "nursery", "bogus": "nursery" } });
  assert.equal(s.status, 200);
  assert.deepEqual(s.body.settings.classAgeGroups, { "c-but": "nursery", "c-sun": "junior_kg" }, "another school's class and unknown ids are dropped");
});

test("the checklist: built-in skills by age and area, hide some, add the school's own", async () => {
  const meta = await call("teacher", "GET", "/api/assessments/meta");
  assert.equal(meta.status, 200);
  assert.equal(meta.body.currentTermId, TERM.id);
  assert.equal(meta.body.ratings.length, 5);
  const all = (await call("teacher", "GET", "/api/assessments/skills")).body.skills;
  assert.equal(all.filter(s => s.builtIn).length, 96, "three per area per age group");
  const nursery = all.filter(s => s.ageGroup === "nursery");
  assert.equal(nursery.length, 24);

  assert.equal((await call("teacher", "POST", "/api/assessments/skills", { label: "x", area: "music", ageGroup: "nursery" })).status, 403);
  const added = await call("admin", "POST", "/api/assessments/skills", { label: "Knows our school song", area: "music", ageGroup: "nursery" });
  assert.equal(added.status, 201);
  assert.equal((await call("admin", "POST", "/api/assessments/skills", { label: "x", area: "cooking", ageGroup: "nursery" })).status, 400);
  const hide = nursery.find(s => s.area === "music").id;
  await call("admin", "PUT", "/api/assessments/settings", { hiddenSkillIds: [hide, "not-a-skill"] });

  const skills = await svc.skillsFor("S1", "nursery");
  assert.equal(skills.length, 24, "one hidden, one added");
  assert.ok(!skills.some(s => s.id === hide));
  assert.ok(skills.some(s => s.label === "Knows our school song"));
  assert.equal(skills[0].area, "language", "in learning-area order");
  assert.equal((await svc.listSkills("S2")).filter(s => !s.builtIn).length, 0, "another school sees none of S1's skills");
});

test("a blank report comes with the term's observations, newest staff view", async () => {
  const r = await call("teacher", "GET", childUrl("YD001"));
  assert.equal(r.status, 200);
  assert.equal(r.body.report.saved, false);
  assert.equal(r.body.report.status, "draft");
  assert.equal(r.body.report.skills.length, 24);
  assert.deepEqual(r.body.observations.map(o => o.id).sort(), ["o1", "o2"], "only this child, only this term");
  assert.equal((await call("teacher", "GET", childUrl("YD009"))).status, 404, "another school's child");
  assert.equal((await call("teacher", "GET", childUrl("YD001", "2026-27-T9"))).status, 400);
});

test("save keeps only known skills and ratings and real highlights; the skills are frozen at first save", async () => {
  const { report } = (await call("teacher", "GET", childUrl("YD001"))).body;
  const ratings = { ...rateAll(report.skills.slice(0, 5)), bogus: "achieved", [report.skills[5].id]: "superb" };
  const r = await call("teacher", "PUT", childUrl("YD001"), {
    ratings, areaRemarks: { language: "  Lovely   talker  ", cooking: "x" }, overallRemark: "Short",
    highlights: ["o1", "o3", "o4", "nope"],
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.report.progress.rated, 5);
  assert.deepEqual(Object.keys(r.body.report.areaRemarks), ["language"]);
  assert.deepEqual(r.body.report.highlights.map(h => h.id), ["o1"], "other terms and other children are dropped");
  assert.equal(r.body.report.teacherName, "Tara");

  // A skill added later does not appear in a report already started.
  await call("admin", "POST", "/api/assessments/skills", { label: "Late addition", area: "language", ageGroup: "nursery" });
  const again = (await call("teacher", "GET", childUrl("YD001"))).body.report;
  assert.equal(again.skills.length, 24);
  assert.ok(!again.skills.some(s => s.label === "Late addition"));

  const tooMany = await call("teacher", "PUT", childUrl("YD001"), { highlights: ["a", "b", "c", "d", "e", "f", "g"] });
  assert.equal(tooMany.status, 400);
});

test("submit needs every skill rated and a remark; then the teacher can no longer edit", async () => {
  const { report } = (await call("teacher", "GET", childUrl("YD001"))).body;
  const early = await call("teacher", "POST", `/api/assessments/reports/${report.id}/submit`);
  assert.equal(early.status, 400);
  assert.equal(early.body.code, "INCOMPLETE");

  const ratings = { ...rateAll(report.skills), [report.skills[0].id]: "not_observed" };
  await call("teacher", "PUT", childUrl("YD001"), { ratings, overallRemark: "Short", highlights: ["o1"] });
  assert.equal((await call("teacher", "POST", `/api/assessments/reports/${report.id}/submit`)).body.code, "NEEDS_REMARK");

  await call("teacher", "PUT", childUrl("YD001"), { ratings, overallRemark: "Aarav has had a wonderful term.", highlights: ["o1"] });
  const ok = await call("teacher", "POST", `/api/assessments/reports/${report.id}/submit`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.report.status, "submitted");

  const locked = await call("teacher", "PUT", childUrl("YD001"), { ratings, overallRemark: "Changed my mind entirely." });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.code, "LOCKED");
});

test("the principal's queue, sending back with a note, and resubmitting", async () => {
  const id = svc.reportId("S1", "YD001", TERM.id);
  assert.equal((await call("teacher", "GET", `/api/assessments/review?term=${TERM.id}`)).status, 403);
  const q = await call("admin", "GET", `/api/assessments/review?term=${TERM.id}`);
  assert.deepEqual(q.body.reports.map(r => r.studentId), ["YD001"]);

  assert.equal((await call("teacher", "POST", `/api/assessments/reports/${id}/return`, { note: "x" })).status, 403);
  assert.equal((await call("admin", "POST", `/api/assessments/reports/${id}/return`, {})).body.code, "NEEDS_NOTE");
  const back = await call("admin", "POST", `/api/assessments/reports/${id}/return`, { note: "Add a numeracy remark." });
  assert.equal(back.body.report.status, "returned");
  assert.equal(back.body.report.returnNote, "Add a numeracy remark.");

  const { report } = (await call("teacher", "GET", childUrl("YD001"))).body;
  const edit = await call("teacher", "PUT", childUrl("YD001"), {
    ratings: report.ratings, overallRemark: report.overallRemark, highlights: ["o1"],
    areaRemarks: { numeracy: "Counts to ten." },
  });
  assert.equal(edit.status, 200, "a returned report is editable again");
  assert.equal(edit.body.report.returnNote, "Add a numeracy remark.", "the note stays until it is published");
  assert.equal((await call("teacher", "POST", `/api/assessments/reports/${id}/submit`)).body.report.status, "submitted");
});

test("the class overview shows every child's status", async () => {
  const r = await call("teacher", "GET", `/api/assessments/classes/c-but?term=${TERM.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.ageGroup, "nursery");
  assert.deepEqual(r.body.rows.map(x => [x.studentId, x.status]), [["YD001", "submitted"], ["YD002", "not_started"]]);
  assert.equal(r.body.counts.submitted, 1);
  assert.equal((await call("otherSchl", "GET", `/api/assessments/classes/c-but?term=${TERM.id}`)).status, 404);
});

test("parents see nothing until it is published", async () => {
  const r = await call("parent", "GET", "/api/parent/progress-reports?studentId=YD001");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.reports, []);
  const id = svc.reportId("S1", "YD001", TERM.id);
  assert.equal((await call("parent", "GET", `/api/parent/progress-reports/${id}/pdf?studentId=YD001`)).status, 404);
});

test("publishing tells the parent once, freezes the report, and the parent can read and download it", async () => {
  const id = svc.reportId("S1", "YD001", TERM.id);
  sent.length = 0;
  assert.equal((await call("teacher", "POST", `/api/assessments/reports/${id}/publish`)).status, 403);
  assert.equal((await call("otherSchl", "POST", `/api/assessments/reports/${id}/publish`)).status, 404);
  const pub = await call("admin", "POST", `/api/assessments/reports/${id}/publish`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.report.status, "published");
  assert.equal(pub.body.report.publishedByName, "Asha");
  assert.equal(pub.body.report.returnNote, "");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "progress_report_published");
  assert.match(sent[0].deepLink, /^\/parent-reports\?report=/);
  assert.equal((await call("admin", "POST", `/api/assessments/reports/${id}/publish`)).body.code, "WRONG_STATUS");

  const locked = await call("admin", "PUT", childUrl("YD001"), { overallRemark: "Even the principal cannot change it now." });
  assert.equal(locked.body.code, "LOCKED");

  const list = await call("parent", "GET", "/api/parent/progress-reports?studentId=YD001");
  assert.equal(list.body.reports.length, 1);
  const seen = list.body.reports[0];
  assert.equal(seen.returnNote, undefined, "staff-only fields are not sent to parents");
  assert.equal(seen.areaRemarks.numeracy, "Counts to ten.");

  const pdf = await call("parent", "GET", `/api/parent/progress-reports/${id}/pdf?studentId=YD001`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.pdf.subarray(0, 4).toString(), "%PDF");
  assert.ok(pdf.pdf.length > 1500);
  assert.match(pdf.headers.get("content-disposition"), /Aarav Sharma - Term \d .+\.pdf/);

  assert.equal((await call("parent2", "GET", "/api/parent/progress-reports?studentId=YD001")).status, 404, "not their child");
  assert.equal((await call("parent2", "GET", `/api/parent/progress-reports/${id}/pdf?studentId=YD001`)).status, 404);
  assert.equal((await call("parent2", "GET", `/api/parent/progress-reports/${id}/pdf?studentId=YD003`)).status, 404, "their child, someone else's report");
});

test("withdrawing hides it from parents and lets the principal edit it", async () => {
  const id = svc.reportId("S1", "YD001", TERM.id);
  const w = await call("admin", "POST", `/api/assessments/reports/${id}/withdraw`);
  assert.equal(w.body.report.status, "submitted");
  assert.deepEqual((await call("parent", "GET", "/api/parent/progress-reports?studentId=YD001")).body.reports, []);
  const { report } = (await call("admin", "GET", childUrl("YD001"))).body;
  const edit = await call("admin", "PUT", childUrl("YD001"), { ratings: report.ratings, overallRemark: "Aarav has had a wonderful, busy term.", highlights: [] });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.report.teacherName, "Tara", "an admin edit does not change who wrote it");
});

test("staff can preview the PDF at any stage", async () => {
  const id = svc.reportId("S1", "YD001", TERM.id);
  const r = await call("teacher", "GET", `/api/assessments/reports/${id}/pdf`);
  assert.equal(r.status, 200);
  assert.equal(r.pdf.subarray(0, 4).toString(), "%PDF");
  assert.equal((await call("otherSchl", "GET", `/api/assessments/reports/${id}/pdf`)).status, 404);
});

test("publish a whole class at once; only submitted reports go", async () => {
  sent.length = 0;
  const r = await call("admin", "POST", "/api/assessments/classes/c-but/publish", { term: TERM.id });
  assert.equal(r.status, 200);
  assert.equal(r.body.published, 1);
  assert.equal(sent.length, 1);
  assert.equal((await call("admin", "POST", "/api/assessments/classes/c-but/publish", { term: TERM.id })).body.published, 0);
});

test("the number of terms cannot change in a year that has reports", async () => {
  const r = await call("admin", "PUT", "/api/assessments/settings", { termCount: 3 });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "TERMS_LOCKED");
  assert.equal((await call("admin", "PUT", "/api/assessments/settings", { termCount: 5 })).status, 400);
  assert.equal((await call("otherSchl", "PUT", "/api/assessments/settings", { termCount: 3 })).status, 200, "a school without reports may change");
  assert.equal((await svc.getSettings("S2")).termCount, 3);
  assert.equal(YEAR, TERM.academicYear);
});

test("PDF text is folded to what Helvetica can print", () => {
  const { ascii } = require("../services/progressReportPdf");
  assert.equal(ascii("“Orange!” – she said… 😀 ₹"), "\"Orange!\" - she said...  ");
});
