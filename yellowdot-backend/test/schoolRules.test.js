/**
 * schoolRules.test.js — the Attendance Rules and Parent App settings do something
 *
 * These controls saved values nothing read, so a school could switch off the
 * nap log and parents went on seeing it. Each one is tested here through the
 * real routes in server.js: save it as an admin, then look at what the gate,
 * the report or the parent receives. Only `authenticate` is replaced, and
 * Firestore is the in-memory fake.
 */
process.env.SCHOOL_ID = "legacy-school";

const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection     = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch          = fake.batch;

const CALLERS = {
  adminA:   { userId: "a1", role: "admin",   schoolId: "A", permissions: ["settings"] },
  adminB:   { userId: "b1", role: "admin",   schoolId: "B", permissions: ["settings"] },
  teacherA: { userId: "t1", role: "teacher", schoolId: "A", permissions: ["attendance"] },
  parentA:  { userId: "p1", uid: "p1", role: "parent", schoolId: "A", email: "p@a.test", permissions: [], student: { studentId: "KID" } },
};
const authMiddleware = require("../middleware/authMiddleware");
authMiddleware.authenticate = (req, res, next) => {
  req.user = CALLERS[req.headers["x-as"]];
  return req.user ? next() : res.status(401).json({ error: "Authentication required." });
};

const parentSvc = require("../services/parentProfileService");
parentSvc.getOrCreateParent = async user => ({ uid: user.uid, schoolId: user.schoolId, studentIds: ["KID"] });
parentSvc.getChildren = async () => [{ studentId: "KID", studentName: "Kid" }];

const notif = require("../services/notificationService");
const sent = [];
notif.fireForStudent = async (studentId, schoolId, payload) => { sent.push(payload.type); return []; };

const app     = require("../server.js");
const rules   = require("../services/schoolRulesService");
const gate    = require("../services/parentAttendanceService");
const reports = require("../services/reportCenterService");
const attendance = require("../services/attendanceService");
require("../services/napService").undoWindow.ms = 0; // the parent is told once undo has passed
const { schoolToday } = require("../utils/schoolDate");

const today = schoolToday();
const put = (col, id, data) => db.collection(col).doc(id).set(data);
const ist = hhmm => new Date(`${today}T${hhmm}:00+05:30`);

let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const id of ["KID", "NOON", "MORN"]) {
    await put("students", id, { studentId: id, studentName: id, class: "Nursery", schoolId: "A", status: "Active",
      batchId: { NOON: "noon", MORN: "morning" }[id] || "" });
  }
  await put("batches", "noon",    { schoolId: "A", startTime: "12:00", endTime: "15:00" });
  await put("batches", "morning", { schoolId: "A", startTime: "09:00", endTime: "12:00" });
  await put("napLogs", "N1", { napId: "N1", studentId: "KID", studentName: "Kid", schoolId: "A", date: today, status: "completed", startTime: "13:00", endTime: "14:00", duration: 60 });
  await put("foodMenus", "M1", { schoolId: "A", date: today, mealType: "Lunch", itemName: "Dal rice" });
  await put("attendance", `ATT-${today}-KID`, { entryId: `ATT-${today}-KID`, studentId: "KID", studentName: "Kid", schoolId: "A", date: today, status: "Present", checkIn: "03:30:00" });
});
test.after(() => { server.closeAllConnections?.(); server.close(); });

async function call(as, method, path, body) {
  const res = await fetch(base + path, {
    method, headers: { "x-as": as, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
async function save(as, section, data) {
  assert.equal((await call(as, "PUT", `/api/settings/${section}`, { data })).status, 200);
}
const settle = () => new Promise(r => setTimeout(r, 30));

// ── Late arrivals ───────────────────────────────────────────────────────────

const arrive = (studentId, hhmm, schoolId = "A") => rules.arrivalStatus({ schoolId, studentId, at: ist(hhmm) });

test("nobody is marked late until the school switches it on", async () => {
  assert.equal(await arrive("KID", "11:00"), "Present");
  await save("adminA", "attendance", { lateMarking: "false", lateAfter: "09:30" });
  assert.equal(await arrive("KID", "11:00"), "Present");
});

test("after the late time is Late; at it is not; another school is unaffected", async () => {
  await save("adminA", "attendance", { lateMarking: "true", lateAfter: "09:30" });
  assert.equal(await arrive("KID", "09:30"), "Present");
  assert.equal(await arrive("KID", "09:31"), "Late");
  assert.equal(await arrive("KID", "11:00", "B"), "Present");
});

test("a child whose batch starts after the late time is not late", async () => {
  assert.equal(await arrive("NOON", "12:10"), "Present");
  assert.equal(await arrive("MORN", "10:00"), "Late");
});

test("a rule that cannot be read never stops a check-in", async () => {
  const real = db.collection;
  db.collection = () => { throw new Error("firestore is down"); };
  try { assert.equal(await arrive("KID", "11:00"), "Present"); } finally { db.collection = real; }
});

test("a gate check-in writes Late on the register, and coming back later keeps the first mark", async () => {
  const at = (id, action) => gate.record({ studentId: id, studentName: id, action, parentName: "Amma" }, { schoolId: "A", actorUserId: "t1" });
  const status = async id => (await attendance.getEntry(`ATT-${today}-${id}`)).status;
  const real = rules.arrivalStatus;
  const asked = [];
  rules.arrivalStatus = async q => { asked.push(q); return "Late"; };
  try {
    await at("MORN", "Check_In");
    assert.equal(await status("MORN"), "Late");
    assert.equal(asked[0].schoolId, "A");
    assert.ok(asked[0].at instanceof Date);

    await at("KID", "Check_In");   // already Present from this morning
    assert.equal(await status("KID"), "Present");
    assert.equal(asked.length, 1);
  } finally { rules.arrivalStatus = real; }
});

// ── Minimum attendance ──────────────────────────────────────────────────────

test("the attendance report counts children below the school's own minimum", async () => {
  // 4 of 5 days: 80%.
  for (const [day, status] of [["01", "Present"], ["02", "Present"], ["03", "Late"], ["04", "Present"], ["05", "Absent"]]) {
    await put("attendance", `R${day}`, { studentId: "KID", studentName: "Kid", class: "Nursery", schoolId: "A", date: `2026-11-${day}`, status });
  }
  const totals = async () => (await reports.studentAttendance("A", { from: "2026-11-01", to: "2026-11-05" })).totals;
  await save("adminA", "attendance", { minAttendancePercent: "80" });
  assert.deepEqual([(await totals()).minAttendance, (await totals()).belowMinimum], [80, 0]);
  await save("adminA", "attendance", { minAttendancePercent: "90" });
  assert.deepEqual([(await totals()).minAttendance, (await totals()).belowMinimum], [90, 1]);
  assert.equal((await rules.getAttendanceRules("B")).minAttendance, 75);
});

// ── What parents see ────────────────────────────────────────────────────────

const PAGES = {
  attendance: "/api/parent/child/KID/attendance",
  foodMenu:   "/api/parent/food-menu",
  naps:       "/api/parent/naps",
};
const KINDS  = { attendance: ["checkin", "checkout", "absent"], foodMenu: ["foodMenu"], naps: ["nap"] };
const SWITCH = { attendance: "showAttendance", foodMenu: "showFoodMenu", naps: "showNapLog" };
const homeKinds = async () => (await call("parentA", "GET", "/api/parent/activity?studentId=KID")).body.items.map(i => i.kind);

test("parents see all three until the school switches one off", async () => {
  assert.deepEqual((await call("parentA", "GET", "/api/parent/me")).body.views, { attendance: true, foodMenu: true, naps: true });
  for (const path of Object.values(PAGES)) assert.equal((await call("parentA", "GET", path)).status, 200, path);
  const kinds = await homeKinds();
  for (const k of ["checkin", "foodMenu", "nap"]) assert.ok(kinds.includes(k), k);
});

for (const view of Object.keys(PAGES)) {
  test(`switching off ${view} hides its page and Home entries, and only those`, async () => {
    await save("adminA", "parent", { [SWITCH[view]]: "false" });
    try {
      for (const [other, path] of Object.entries(PAGES)) {
        const res = await call("parentA", "GET", path);
        assert.equal(res.status, other === view ? 403 : 200, path);
        if (other === view) assert.equal(res.body.code, "VIEW_OFF");
      }
      assert.equal((await call("parentA", "GET", "/api/parent/me")).body.views[view], false);
      const kinds = await homeKinds();
      for (const [other, list] of Object.entries(KINDS)) {
        assert.equal(kinds.some(k => list.includes(k)), other !== view, other);
      }
    } finally {
      await save("adminA", "parent", { [SWITCH[view]]: "true" });
    }
    assert.equal((await call("parentA", "GET", PAGES[view])).status, 200, "back on again");
  });
}

test("one school's switches do not reach another", async () => {
  await save("adminB", "parent", { showAttendance: "false", showFoodMenu: "false", showNapLog: "false" });
  assert.deepEqual(await rules.getParentViews("A"), { attendance: true, foodMenu: true, naps: true });
  assert.deepEqual(await rules.getParentViews("B"), { attendance: false, foodMenu: false, naps: false });
});

test("hiding attendance also closes the gate log to parents, not to staff", async () => {
  await put("parentAttendance", "G1", { entryId: "G1", studentId: "KID", schoolId: "A", date: today, action: "Check_In", createdAt: `${today}T03:00:00.000Z` });
  const count = async as => (await call(as, "GET", "/api/parent-attendance?studentId=KID")).body.count;
  assert.ok(await count("parentA") > 0);
  await save("adminA", "parent", { showAttendance: "false" });
  assert.equal(await count("parentA"), 0);
  assert.ok(await count("teacherA") > 0);
  await save("adminA", "parent", { showAttendance: "true" });
});

test("nap alerts follow the nap switch; check-in alerts are always sent", async () => {
  const nap = () => call("teacherA", "POST", "/naps/start", { studentId: "KID", studentName: "Kid", class: "Nursery", date: today });
  const endNap = id => call("teacherA", "POST", "/naps/wakeup", { napId: id });

  await save("adminA", "parent", { showNapLog: "false", showAttendance: "false" });
  sent.length = 0;
  const quiet = await nap();
  assert.equal(quiet.status, 200);
  await endNap(quiet.body.napId); await settle();
  assert.deepEqual(sent, []);

  await call("teacherA", "POST", "/api/attendance/mark", { studentId: "KID", studentName: "Kid", status: "Absent" }); await settle();
  assert.deepEqual(sent, [notif.TYPES.ATTENDANCE_MARKED]);

  await save("adminA", "parent", { showNapLog: "true", showAttendance: "true" });
  sent.length = 0;
  const told = await nap(); await settle();
  await endNap(told.body.napId); await settle();
  assert.deepEqual(sent, [notif.TYPES.NAP_STARTED, notif.TYPES.NAP_ENDED]);
});

// ── The form ────────────────────────────────────────────────────────────────

test("late marking cannot be saved without a time", async () => {
  const { validateSection } = await import("../../yellowdot-frontend/src/pages/settingsForm.js");
  assert.ok(validateSection("attendance", { lateMarking: "true", lateAfter: "" }).lateAfter);
  assert.deepEqual(validateSection("attendance", { lateMarking: "true", lateAfter: "09:30" }), {});
  assert.deepEqual(validateSection("attendance", { lateMarking: "false", lateAfter: "" }), {});
});
