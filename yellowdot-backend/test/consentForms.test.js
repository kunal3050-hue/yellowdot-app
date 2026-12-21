/**
 * consentForms.test.js — Digital Forms & Consent
 *
 * The admin tier writes forms from templates, sends them to classes and closes
 * them; teachers holding the page read the tracker and remind parents; nobody
 * else reaches it. A sent form's wording never changes. A parent answers and
 * signs only for their own linked child, only a form that asks that child, and
 * only while it is open; answering again keeps the earlier answer in history.
 * Every lookup is school-scoped.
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
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha",  permissions: ["consent-forms"] },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara",  permissions: ["consent-forms"] },
  teacher2:  { userId: "t3", role: "teacher",      schoolId: "S1", name: "Uma",   permissions: ["consent-forms"] },
  noModule:  { userId: "t2", role: "teacher",      schoolId: "S1", name: "Ravi",  permissions: ["attendance"] },
  otherSchl: { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi",  permissions: ["consent-forms"] },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera", permissions: ["consent-forms"] },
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
fake.seed("students", "YD900", { studentId: "YD900", studentName: "Other School", schoolId: "S2", classId: "c-x",   class: "Elsewhere", status: "Active" });

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(require("../routes/consentFormRoutes"));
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

const { schoolToday } = require("../utils/schoolDate");
const TODAY = schoolToday();
const dayAfter = n => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const SIGNATURE = `data:image/png;base64,${"A".repeat(400)}`;

let tripId, photoId;

test("only holders of the page reach it; parents and other staff never do", async () => {
  assert.equal((await call("noModule", "GET", "/api/consent-forms")).status, 403);
  assert.equal((await call("parent", "GET", "/api/consent-forms")).status, 403, "staffOnly runs before the page check");
  const meta = await call("teacher", "GET", "/api/consent-forms/meta");
  assert.equal(meta.status, 200);
  assert.equal(meta.body.canManage, false);
  assert.deepEqual(meta.body.templates.map(t => t.id), ["trip", "photo", "medical", "general"]);
  assert.deepEqual(meta.body.classes.map(c => c.name), ["Butterfly", "Sunflower"], "only this school's classes");
});

test("teachers cannot write, send or close forms", async () => {
  assert.equal((await call("teacher", "POST", "/api/consent-forms", { templateId: "trip" })).status, 403);
});

test("a draft starts from a template and can be changed freely", async () => {
  const r = await call("admin", "POST", "/api/consent-forms", { templateId: "trip" });
  assert.equal(r.status, 201);
  tripId = r.body.form.id;
  assert.equal(r.body.form.status, "draft");
  assert.equal(r.body.form.category, "trip");
  assert.equal(r.body.form.questions.length, 3);
  assert.ok(r.body.form.questions.every(q => q.id), "questions get ids");

  const u = await call("admin", "PUT", `/api/consent-forms/${tripId}`, {
    title: "  Farm   visit ", appliesTo: "selected", classIds: ["c-but", "c-x", "nope"], dueDate: dayAfter(3),
    questions: [...r.body.form.questions, { type: "choice", label: "T-shirt size", options: ["S", "M", "M", "L"] }],
  });
  assert.equal(u.status, 200);
  assert.equal(u.body.form.title, "Farm visit");
  assert.deepEqual(u.body.form.classIds, ["c-but"], "another school's class and unknown ids are dropped");
  assert.deepEqual(u.body.form.classNames, ["Butterfly"]);
  assert.deepEqual(u.body.form.questions[3].options, ["S", "M", "L"]);
});

test("bad drafts are refused with a reason", async () => {
  const bad = async (body, code) => {
    const r = await call("admin", "PUT", `/api/consent-forms/${tripId}`, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.code, code);
  };
  await bad({ appliesTo: "selected", classIds: ["c-x"] }, "BAD_CLASSES");
  await bad({ dueDate: "2026-02-30" }, "BAD_DATE");
  await bad({ questions: [{ type: "choice", label: "Pick", options: ["only one"] }] }, "BAD_QUESTIONS");
  await bad({ questions: [{ type: "essay", label: "?" }] }, "BAD_QUESTIONS");
  await bad({ category: "fees" }, "BAD_CATEGORY");
});

test("a form needs a title and wording before it can be sent", async () => {
  const blank = await call("admin", "POST", "/api/consent-forms", { templateId: "general" });
  const r = await call("admin", "POST", `/api/consent-forms/${blank.body.form.id}/publish`);
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "NEEDS_TITLE");
  assert.equal((await call("admin", "DELETE", `/api/consent-forms/${blank.body.form.id}`)).status, 200, "a draft can be deleted");
});

test("sending asks the parents of active children in the chosen classes only", async () => {
  sent.length = 0;
  const r = await call("admin", "POST", `/api/consent-forms/${tripId}/publish`);
  assert.equal(r.status, 200);
  assert.equal(r.body.asked, 2);
  assert.deepEqual(sent.map(s => s.studentId).sort(), ["YD001", "YD002"], "not Sunflower, not the inactive child");
  assert.ok(sent.every(s => s.type === "consent_requested" && s.deepLink.startsWith("/parent-forms?form=")));
  assert.equal((await call("admin", "POST", `/api/consent-forms/${tripId}/publish`)).status, 409, "only once");
});

test("a sent form's wording is frozen; only its due date can change, and it is never deleted", async () => {
  const r = await call("admin", "PUT", `/api/consent-forms/${tripId}`, { title: "Changed" });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "FROZEN");
  const d = await call("admin", "PUT", `/api/consent-forms/${tripId}`, { dueDate: dayAfter(5) });
  assert.equal(d.status, 200);
  assert.equal(d.body.form.dueDate, dayAfter(5));
  assert.equal((await call("admin", "DELETE", `/api/consent-forms/${tripId}`)).status, 409);
});

test("a parent sees only forms that ask their child; drafts never show", async () => {
  const draft = await call("admin", "POST", `/api/consent-forms`, { templateId: "medical" });
  const mine = await call("parent", "GET", "/api/parent/consent-forms?studentId=YD001");
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.forms.map(f => f.id), [tripId]);
  assert.equal(mine.body.forms[0].response, null);
  assert.equal(mine.body.forms[0].createdByName, undefined, "no staff audit fields");
  const other = await call("parent2", "GET", "/api/parent/consent-forms?studentId=YD003");
  assert.deepEqual(other.body.forms, [], "Sunflower is not asked");
  assert.equal((await call("parent", "GET", "/api/parent/consent-forms?studentId=YD003")).status, 404, "not their child");
  const summary = await call("parent", "GET", "/api/parent/consent-forms/summary");
  assert.equal(summary.body.pending, 1);
  await call("admin", "DELETE", `/api/consent-forms/${draft.body.form.id}`);
});

test("signing needs a decision, required answers, a typed name and a drawn signature", async () => {
  const sign = body => call("parent", "POST", `/api/parent/consent-forms/${tripId}/sign`, { studentId: "YD001", ...body });
  const good = { decision: "agreed", answers: { q1: "98765 43210", q2: "no", q4: "M" }, signedName: "Meera Sharma", signature: SIGNATURE };
  assert.equal((await sign({ ...good, decision: "maybe" })).body.code, "NEEDS_DECISION");
  assert.equal((await sign({ ...good, answers: { q2: "no", q4: "M" } })).body.code, "MISSING_ANSWER");
  assert.equal((await sign({ ...good, answers: { ...good.answers, q4: "XXL" } })).body.code, "MISSING_ANSWER", "a choice must be one of the options");
  assert.equal((await sign({ ...good, signedName: " " })).body.code, "NEEDS_NAME");
  assert.equal((await sign({ ...good, signature: "" })).body.code, "NEEDS_SIGNATURE");
  assert.equal((await sign({ ...good, signature: "data:text/html;base64,AAAA" })).body.code, "BAD_SIGNATURE");
  assert.equal((await call("parent2", "POST", `/api/parent/consent-forms/${tripId}/sign`, { ...good, studentId: "YD003" })).status, 404,
    "a form that does not ask the child answers 404");
  assert.equal((await call("parent2", "POST", `/api/parent/consent-forms/${tripId}/sign`, { ...good, studentId: "YD001" })).status, 404,
    "another parent's child");

  const r = await sign(good);
  assert.equal(r.status, 200);
  assert.equal(r.body.response.decision, "agreed");
  assert.equal(r.body.response.hasSignature, true);
  assert.equal(r.body.response.answers.q1, "98765 43210");
  assert.equal(r.body.changed, false);
});

test("the tracker shows who agreed, who declined and who has not answered", async () => {
  const r = await call("teacher", "GET", `/api/consent-forms/${tripId}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.counts, { total: 2, agreed: 1, declined: 0, pending: 1 });
  const byId = Object.fromEntries(r.body.rows.map(x => [x.studentId, x]));
  assert.equal(byId.YD001.status, "agreed");
  assert.equal(byId.YD001.response.signedName, "Meera Sharma");
  assert.equal(byId.YD002.status, "pending");
  const sig = await call("teacher", "GET", `/api/consent-forms/${tripId}/signature/YD001`);
  assert.equal(sig.body.signature, SIGNATURE);
  const list = await call("teacher", "GET", "/api/consent-forms");
  assert.deepEqual(list.body.forms.find(f => f.id === tripId).counts, { total: 2, agreed: 1, declined: 0, pending: 1 });
});

test("changing an answer keeps the earlier one; declining needs no answers", async () => {
  const r = await call("parent", "POST", `/api/parent/consent-forms/${tripId}/sign`, {
    studentId: "YD001", decision: "declined", signedName: "Meera Sharma", signature: SIGNATURE,
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.changed, true);
  assert.deepEqual(r.body.response.answers, {});
  assert.equal(r.body.response.history.length, 1);
  assert.equal(r.body.response.history[0].decision, "agreed");
  const t = await call("teacher", "GET", `/api/consent-forms/${tripId}`);
  assert.deepEqual(t.body.counts, { total: 2, agreed: 0, declined: 1, pending: 1 });
});

test("reminding tells only the parents who have not answered, at most once an hour", async () => {
  sent.length = 0;
  const r = await call("teacher", "POST", `/api/consent-forms/${tripId}/remind`);
  assert.equal(r.status, 200);
  assert.equal(r.body.reminded, 1);
  assert.deepEqual(sent.map(s => [s.studentId, s.type]), [["YD002", "consent_reminder"]]);
  const again = await call("teacher", "POST", `/api/consent-forms/${tripId}/remind`);
  assert.equal(again.status, 429);
  assert.equal(again.body.code, "TOO_SOON");
});

test("a closed form takes no answers but stays visible to a parent who answered", async () => {
  assert.equal((await call("teacher", "POST", `/api/consent-forms/${tripId}/close`)).status, 403, "closing is admin-tier");
  assert.equal((await call("admin", "POST", `/api/consent-forms/${tripId}/close`)).status, 200);
  const r = await call("parent", "POST", `/api/parent/consent-forms/${tripId}/sign`, {
    studentId: "YD001", decision: "agreed", answers: { q1: "1234567", q2: "no", q4: "S" }, signedName: "Meera", signature: SIGNATURE,
  });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "CLOSED");
  const mine = await call("parent", "GET", "/api/parent/consent-forms?studentId=YD001");
  assert.equal(mine.body.forms[0].status, "closed");
  assert.equal(mine.body.forms[0].response.decision, "declined");
  assert.equal((await call("admin", "POST", `/api/consent-forms/${tripId}/reopen`, { dueDate: dayAfter(-1) })).body.code, "BAD_DATE");
  assert.equal((await call("admin", "POST", `/api/consent-forms/${tripId}/reopen`, {})).status, 200);
});

test("a whole-school form asks everyone; a duplicate copies the wording as a new draft", async () => {
  const p = await call("admin", "POST", "/api/consent-forms", { templateId: "photo", dueDate: dayAfter(2) });
  photoId = p.body.form.id;
  sent.length = 0;
  assert.equal((await call("admin", "POST", `/api/consent-forms/${photoId}/publish`)).body.asked, 3);
  const copy = await call("admin", "POST", "/api/consent-forms", { copyFrom: photoId });
  assert.equal(copy.status, 201);
  assert.equal(copy.body.form.status, "draft");
  assert.match(copy.body.form.title, /\(copy\)$/);
  assert.equal(copy.body.form.questions.length, 3);
});

test("staff record a paper slip; the parent is told and can still answer in the app", async () => {
  const paper = (who, body) => call(who, "POST", `/api/consent-forms/${photoId}/paper`, { studentId: "YD001", ...body });
  assert.equal((await paper("teacher", { decision: "agreed" })).body.code, "NEEDS_NAME");
  assert.equal((await paper("teacher", { decision: "maybe", signedName: "Meera" })).body.code, "NEEDS_DECISION");
  assert.equal((await paper("teacher", { studentId: "YD900", decision: "agreed", signedName: "Meera" })).status, 404, "a child the form does not ask");
  assert.equal((await paper("teacher", { decision: "agreed", signedName: "Meera", slipPhoto: "data:text/html;base64,AAAA" })).body.code, "BAD_PHOTO");
  assert.equal((await paper("teacher", { decision: "agreed", signedName: "Meera", slipPhoto: `data:image/jpeg;base64,${"A".repeat(200_001)}` })).status, 413);

  sent.length = 0;
  // Required questions are recorded as far as the slip answers them.
  const slip = `data:image/jpeg;base64,${"B".repeat(400)}`;
  const r = await paper("teacher", { decision: "agreed", signedName: "Meera Sharma", answers: {}, slipPhoto: slip });
  assert.equal(r.status, 200);
  assert.equal(r.body.response.signedVia, "paper");
  assert.equal(r.body.response.recordedByName, "Tara");
  assert.equal(r.body.response.hasSlipPhoto, true);
  assert.equal(r.body.corrected, false);
  assert.deepEqual(sent.map(s => [s.studentId, s.type]), [["YD001", "consent_recorded"]]);
  assert.equal((await call("teacher", "GET", `/api/consent-forms/${photoId}/signature/YD001`)).body.signature, slip, "the slip photo is kept");
  const t = await call("teacher", "GET", `/api/consent-forms/${photoId}`);
  assert.equal(t.body.counts.agreed, 1);

  // Correcting a misread slip keeps the earlier record.
  const fix = await paper("teacher2", { decision: "declined", signedName: "Meera Sharma" });
  assert.equal(fix.body.corrected, true);
  assert.equal(fix.body.response.history[0].signedVia, "paper");

  // Only whoever entered it, or the admin tier, takes it back.
  assert.equal((await call("teacher", "DELETE", `/api/consent-forms/${photoId}/paper/YD001`)).body.code, "NOT_YOURS");
  assert.equal((await call("teacher2", "DELETE", `/api/consent-forms/${photoId}/paper/YD001`)).status, 200);
  assert.equal((await call("teacher", "GET", `/api/consent-forms/${photoId}`)).body.counts.pending, 3, "back to not answered");

  // The parent answering in the app replaces a paper record — and is never overwritten by one.
  await paper("teacher", { decision: "declined", signedName: "Meera Sharma" });
  const mine = await call("parent", "GET", "/api/parent/consent-forms?studentId=YD001");
  assert.equal(mine.body.forms.find(f => f.id === photoId).response.signedVia, "paper", "the parent sees what was recorded");
  const own = await call("parent", "POST", `/api/parent/consent-forms/${photoId}/sign`, {
    studentId: "YD001", decision: "agreed", answers: { q1: "yes", q2: "yes", q3: "yes" }, signedName: "Meera Sharma", signature: SIGNATURE,
  });
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.response.signedVia, "parent_app");
  assert.equal((await paper("admin", { decision: "declined", signedName: "Meera" })).body.code, "ANSWERED_IN_APP");
  assert.equal((await call("admin", "DELETE", `/api/consent-forms/${photoId}/paper/YD001`)).body.code, "NOT_PAPER");
});

test("another school's form answers 404 to every action", async () => {
  for (const [method, url] of [
    ["GET", `/api/consent-forms/${tripId}`], ["PUT", `/api/consent-forms/${tripId}`], ["DELETE", `/api/consent-forms/${tripId}`],
    ["POST", `/api/consent-forms/${tripId}/close`], ["POST", `/api/consent-forms/${tripId}/remind`],
    ["GET", `/api/consent-forms/${tripId}/signature/YD001`],
    ["POST", `/api/consent-forms/${tripId}/paper`], ["DELETE", `/api/consent-forms/${tripId}/paper/YD001`],
  ]) {
    assert.equal((await call("otherSchl", method, url, method === "GET" ? undefined : {})).status, 404, `${method} ${url}`);
  }
  const list = await call("otherSchl", "GET", "/api/consent-forms");
  assert.deepEqual(list.body.forms, []);
  assert.equal((await call("otherSchl", "POST", "/api/consent-forms", { copyFrom: photoId })).status, 404);
});
