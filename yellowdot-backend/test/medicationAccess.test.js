/**
 * medicationAccess.test.js — Medication Log · who may do what
 *
 * Staff side: only staff holding the "medication" module get in; teachers
 * record doses; only the admin tier stops a parent's request. A record made
 * by mistake is withdrawn by whoever made it, or by the admin tier.
 * Parent side: a parent can ask for, see and stop medicine for their own
 * child only, never another family's.
 *
 * The real guards (blockUnknown, staffOnly, authorize, authorizeRoute) run;
 * only `authenticate` is replaced, so a test header picks the caller. The
 * real medication service runs against the in-memory Firestore fake.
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

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const USERS = {
  admin:     { userId: "a1", role: "admin",   schoolId: "school-A", name: "Principal", permissions: ["medication"] },
  teacher:   { userId: "t1", role: "teacher", schoolId: "school-A", name: "Priya",     permissions: ["medication"] },
  teacher2:  { userId: "t4", role: "teacher", schoolId: "school-A", name: "Asha",      permissions: ["medication"] },
  noModule:  { userId: "t2", role: "teacher", schoolId: "school-A", name: "Ravi",      permissions: ["care-hygiene"] },
  otherSchl: { userId: "t3", role: "teacher", schoolId: "school-B", name: "Other",     permissions: ["medication"] },
  parent:    { userId: "p1", role: "parent",  schoolId: "school-A", name: "Meera" },
  stranger:  { userId: "p2", role: "parent",  schoolId: "school-A", name: "Someone" },
};
const PARENTS = {
  p1: { uid: "p1", parentId: "p1", name: "Meera", schoolId: "school-A", studentIds: ["YD001"] },
  p2: { uid: "p2", parentId: "p2", name: "Someone", schoolId: "school-A", studentIds: ["YD002"] },
};
const STUDENTS = {
  YD001: { studentId: "YD001", studentName: "Aarav", class: "Playgroup", schoolId: "school-A", centerId: "c1" },
  YD002: { studentId: "YD002", studentName: "Mira",  class: "Nursery",   schoolId: "school-A", centerId: "c1" },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...USERS[req.headers["x-test-user"]] }; next(); },
});
stub("services/parentProfileService.js", { getOrCreateParent: async user => PARENTS[user.userId] || null });
stub("services/studentMedicalService.js", { allergiesFor: async ids => (ids.includes("YD001") ? { YD001: "penicillin" } : {}) });
stub("services/studentService.js", { getOne: async id => STUDENTS[id] || null });
const sent = [];
stub("services/notificationService.js", {
  notifyAsync: fn => fn(), fireForStudent: async (studentId, schoolId, p) => { sent.push({ studentId, ...p }); },
  TYPES: { MEDICATION_GIVEN: "medication_given", MEDICATION_SKIPPED: "medication_skipped", MEDICATION_CANCELLED: "medication_cancelled",
    MEDICATION_CORRECTED: "medication_corrected" },
});
const bell = [];
stub("services/staffNotificationService.js", {
  medicationRequested: async r => { bell.push(["requested", r.id]); },
  medicationStopped:   async r => { bell.push(["stopped", r.id]); },
});

const { schoolToday } = require("../utils/schoolDate");
const TODAY = schoolToday();
const { undoWindow } = require("../services/medicationService");
undoWindow.ms = 40;
const settle = () => new Promise(r => setTimeout(r, 120));

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use(require("../routes/medicationRoutes"));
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

const ASK = { studentId: "YD001", medicineName: "Paracetamol", dosage: "5 ml", times: ["23:59"], consent: true };
let requestId;

test("a parent asks for their own child; the staff bell rings", async () => {
  const r = await call("parent", "POST", "/api/parent/medication", ASK);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  requestId = r.body.request.id;
  assert.equal(r.body.request.studentName, "Aarav");
  assert.deepEqual(bell.at(-1), ["requested", requestId]);
});

test("a parent cannot ask for, see or stop another family's child", async () => {
  assert.equal((await call("stranger", "POST", "/api/parent/medication", ASK)).status, 404);
  assert.equal((await call("stranger", "GET", "/api/parent/medication?studentId=YD001")).status, 404);
  assert.equal((await call("stranger", "POST", `/api/parent/medication/${requestId}/cancel`)).status, 404);
  assert.equal((await call("stranger", "GET", `/api/parent/medication/${requestId}/prescription`)).status, 404);
});

test("a request without consent is refused", async () => {
  const r = await call("parent", "POST", "/api/parent/medication", { ...ASK, consent: false });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "CONSENT_REQUIRED");
});

test("parents and staff without the module are kept out of the staff routes", async () => {
  assert.equal((await call("parent", "GET", "/api/medication/today")).status, 403);
  assert.equal((await call("noModule", "GET", "/api/medication/today")).status, 403);
  assert.equal((await call("noModule", "POST", "/api/medication/doses", {})).status, 403);
});

test("a teacher sees today's dose and records it once; the parent is told", async () => {
  const today = await call("teacher", "GET", "/api/medication/today");
  assert.equal(today.status, 200);
  assert.deepEqual(today.body.rows.map(r => [r.request.id, r.time, r.dose]), [[requestId, "23:59", null]]);

  const dose = { requestId, date: TODAY, time: "23:59", status: "given" };
  const first = await call("teacher", "POST", "/api/medication/doses", dose);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(sent.length, 0, "the parent waits until it can no longer be taken back");
  await settle();
  assert.equal(sent.at(-1).type, "medication_given");
  assert.equal(sent.at(-1).studentId, "YD001");

  const again = await call("admin", "POST", "/api/medication/doses", dose);
  assert.equal(again.status, 409);
  assert.equal(again.body.dose.recordedByName, "Priya");

  const seen = await call("parent", "GET", "/api/parent/medication?studentId=YD001");
  assert.deepEqual(seen.body.doses.map(d => d.status), ["given"]);
});

test("another school's staff cannot see or record it", async () => {
  assert.equal((await call("otherSchl", "GET", "/api/medication/today")).body.rows.length, 0);
  assert.equal((await call("otherSchl", "POST", "/api/medication/doses",
    { requestId, date: TODAY, time: "23:59", status: "given" })).status, 404);
});

test("a record is withdrawn by its recorder or the admin tier only; staff see it, the parent is told", async () => {
  const doseId = `${requestId}__${TODAY}__2359`;
  const rowFor = async who => (await call(who, "GET", "/api/medication/today")).body.rows.find(r => r.doseId === doseId);

  // The recorder's account id never reaches the browser; canUndo says who may.
  const mine = await rowFor("teacher");
  assert.equal(mine.dose.recordedBy, undefined);
  assert.equal(mine.canUndo, true);
  assert.equal((await rowFor("teacher2")).canUndo, false);
  assert.equal((await rowFor("admin")).canUndo, true);

  const reason = { reason: "Recorded for the wrong child" };
  assert.equal((await call("teacher2", "POST", `/api/medication/doses/${doseId}/undo`, reason)).status, 403);
  assert.equal((await call("otherSchl", "POST", `/api/medication/doses/${doseId}/undo`, reason)).status, 404);
  assert.equal((await call("parent", "POST", `/api/medication/doses/${doseId}/undo`, reason)).status, 403);
  assert.equal((await call("teacher", "POST", `/api/medication/doses/${doseId}/undo`, {})).body.code, "REASON_REQUIRED");

  const ok = await call("teacher", "POST", `/api/medication/doses/${doseId}/undo`, reason);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(sent.at(-1).type, "medication_corrected");
  assert.equal(sent.at(-1).studentId, "YD001");

  const after = await rowFor("teacher2");
  assert.equal(after.dose, null);
  assert.equal(after.undos[0].previousStatus, "given");
  assert.equal(after.undos[0].reason, "Recorded for the wrong child");

  const seen = await call("parent", "GET", "/api/parent/medication?studentId=YD001");
  assert.deepEqual(seen.body.doses, []);
  assert.equal(seen.body.corrections[0].undoneByName, "Priya");

  // Recorded again by Asha: Priya can no longer withdraw it, the principal can.
  const dose = { requestId, date: TODAY, time: "23:59", status: "given" };
  assert.equal((await call("teacher2", "POST", "/api/medication/doses", dose)).status, 201);
  assert.equal((await call("teacher", "POST", `/api/medication/doses/${doseId}/undo`, reason)).status, 403);
  assert.equal((await call("admin", "POST", `/api/medication/doses/${doseId}/undo`, reason)).status, 200);
  assert.equal((await call("teacher", "POST", "/api/medication/doses", dose)).status, 201);
  await settle();
});

test("a dose just recorded is taken back without a reason, by its recorder only, and the parent never hears", async () => {
  const made = await call("parent", "POST", "/api/parent/medication", { ...ASK, times: ["10:00"] });
  const dose = { requestId: made.body.request.id, date: TODAY, time: "10:00", status: "skipped", note: "asleep" };
  const doseId = `${dose.requestId}__${TODAY}__1000`;
  undoWindow.ms = 300;
  try {
    sent.length = 0;
    assert.equal((await call("teacher", "POST", "/api/medication/doses", dose)).status, 201);
    assert.equal((await call("admin", "POST", `/api/medication/doses/${doseId}/undo-now`)).status, 409);
    assert.equal((await call("otherSchl", "POST", `/api/medication/doses/${doseId}/undo-now`)).status, 409);
    assert.equal((await call("teacher", "POST", `/api/medication/doses/${doseId}/undo-now`)).status, 200);
    const row = (await call("teacher", "GET", "/api/medication/today")).body.rows.find(r => r.doseId === doseId);
    assert.deepEqual([row.dose, row.undos], [null, []]);

    // Recorded again at once: only the record that stands is told, and once.
    assert.equal((await call("teacher", "POST", "/api/medication/doses", { ...dose, note: "still asleep" })).status, 201);
    await new Promise(r => setTimeout(r, 500));
    assert.deepEqual(sent.map(s => s.type), ["medication_skipped"]);
    assert.equal((await call("teacher", "POST", `/api/medication/doses/${doseId}/undo-now`)).body.code, "TOO_LATE");

    // Withdrawn with a reason inside the window: neither the dose nor a correction is sent.
    await call("admin", "POST", `/api/medication/doses/${doseId}/undo`, { reason: "wrong child" });
    sent.length = 0;
    await call("teacher", "POST", "/api/medication/doses", dose);
    assert.equal((await call("teacher", "POST", `/api/medication/doses/${doseId}/undo`, { reason: "wrong child" })).status, 200);
    await new Promise(r => setTimeout(r, 500));
    assert.deepEqual(sent, []);
  } finally { undoWindow.ms = 40; }
  await call("parent", "POST", `/api/parent/medication/${dose.requestId}/cancel`);
});

test("staff see a child's allergies with the day and with the current medicines", async () => {
  assert.deepEqual((await call("teacher", "GET", "/api/medication/today")).body.allergies, { YD001: "penicillin" });
  assert.deepEqual((await call("teacher", "GET", "/api/medication/requests")).body.allergies, { YD001: "penicillin" });
  assert.deepEqual((await call("otherSchl", "GET", "/api/medication/requests")).body.allergies, {});
});

test("only the admin tier stops a request from the staff side", async () => {
  assert.equal((await call("teacher", "POST", `/api/medication/requests/${requestId}/cancel`)).status, 403);
  const r = await call("admin", "POST", `/api/medication/requests/${requestId}/cancel`, { reason: "Doctor advised" });
  assert.equal(r.status, 200);
  assert.equal(r.body.request.status, "cancelled");
  assert.equal(r.body.request.cancelledBySide, "school");
  assert.equal(sent.at(-1).type, "medication_cancelled");
  assert.equal(sent.at(-1).title, "💊 Paracetamol stopped for Aarav");
  assert.equal(sent.at(-1).message, "The school will give no more doses from this request. Reason: Doctor advised");
});

test("a parent stops their own request and staff are told", async () => {
  const made = await call("parent", "POST", "/api/parent/medication", ASK);
  const r = await call("parent", "POST", `/api/parent/medication/${made.body.request.id}/cancel`);
  assert.equal(r.status, 200);
  assert.equal(r.body.request.status, "cancelled");
  assert.equal(r.body.request.cancelledBySide, "parent");
  assert.deepEqual(bell.at(-1), ["stopped", made.body.request.id]);
});
