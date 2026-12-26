/**
 * multiBranch.test.js — Multi-branch dashboard (owners, desktop only)
 *
 * Each centre is its own school. An owner sees another school's figures only
 * through a centre group the platform made that lists both their email and
 * the school they are signed in to. With no group they see their own centre
 * alone. One section failing for one centre never blanks the rest. Only the
 * platform manages groups.
 *
 * The real guards and the real centreGroupService run (on the fake
 * Firestore); only `authenticate` is replaced, so a test header picks the
 * caller. The figure services have their own tests and are stubbed per school.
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

const PAGE = ["multi-branch"];
const OWNER_M = { multi_branch: { view: true, export: true } };
const CALLERS = {
  owner:    { userId: "o1", email: "Omar@Example.com", name: "Omar", role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: OWNER_M },
  viewOnly: { userId: "o2", email: "omar@example.com", name: "Omar", role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: { multi_branch: { view: true } } },
  ownerS3:  { userId: "o3", email: "omar@example.com", name: "Omar", role: "center_owner", schoolId: "S3", permissions: PAGE, roleMatrix: OWNER_M },
  stranger: { userId: "x1", email: "xav@example.com",  name: "Xav",  role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: OWNER_M },
  cadmin:   { userId: "c1", email: "c@example.com",    name: "Chandra", role: "center_admin", schoolId: "S1", permissions: ["report-center"], roleMatrix: {} },
  teacher:  { userId: "t1", email: "t@example.com",    name: "Tara", role: "teacher", schoolId: "S1", permissions: ["attendance"], roleMatrix: {} },
  super:    { userId: "s1", email: "s@example.com",    name: "Sana", role: "super_admin", schoolId: "S1", permissions: ["*"] },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

// ── Per-school figures ──────────────────────────────────────────────────────
const FIG = {
  S1: { enrolled: 40, joined: 3, cap: 50, marked: 38, present: 30, late: 4, billed: 100000.1, collected: 80000.2, income: 0.1, profit: 0.2, enquiries: 10, admitted: 4 },
  S2: { enrolled: 20, joined: 1, cap: 25, marked: 18, present: 15, late: 0, billed: 50000.2, collected: 50000.1, income: 0.2, profit: 0.1, enquiries: 5, admitted: 1 },
  S3: { enrolled: 5,  joined: 0, cap: 0,  marked: 0,  present: 0,  late: 0, billed: 0, collected: 0, income: 0, profit: 0, enquiries: 0, admitted: 0 },
};
const failing = new Set();   // "S2:fees" makes that section throw for that school
const maybeFail = (schoolId, name) => { if (failing.has(`${schoolId}:${name}`)) throw new Error("boom"); };

const realReports = require("../services/reportCenterService");
stub("services/reportCenterService.js", {
  ...realReports,
  admissions: async (schoolId, { from, to }) => {
    maybeFail(schoolId, "enrolment");
    const f = FIG[schoolId];
    return {
      from, to, totals: { enrolled: f.enrolled, joined: f.joined, left: 0 },
      funnel: { received: f.enquiries, admitted: f.admitted, admittedInPeriod: f.admitted, open: 2, lost: 1, conversion: 40, followUpsDue: 1 },
    };
  },
  studentAttendance: async (schoolId) => {
    const f = FIG[schoolId];
    return { totals: { marked: f.marked, present: f.present, late: f.late, rate: f.marked ? Math.round(((f.present + f.late) / f.marked) * 1000) / 10 : 0, schoolDays: 5, belowMinimum: 1, minAttendance: 75 } };
  },
  fees: async (schoolId) => {
    maybeFail(schoolId, "fees");
    const f = FIG[schoolId];
    return { month: { billed: f.billed, collected: f.collected, collectionRate: 80 }, totals: { outstanding: 100, overdueAmount: 50, overdueCount: 2 } };
  },
});
stub("services/profitService.js", {
  month: async (schoolId) => ({ income: FIG[schoolId].income, expenses: 0, payroll: 0, profit: FIG[schoolId].profit, margin: null }),
});
stub("services/batchService.js", {
  list: async schoolId => (FIG[schoolId].cap ? [{ capacity: FIG[schoolId].cap, status: "Active" }, { capacity: 999, status: "Inactive" }] : []),
});
stub("services/staffAttendanceService.js", {
  todaySnapshot: async () => ({ total: 6, present: 4, halfDay: 1, leave: 1 }),
});
stub("services/staffChecklistService.js", {
  compliance: async () => ({ totals: { total: 10, done: 7, late: 1, open: 0, overdue: 1, missed: 1, rate: 80 } }),
});
stub("services/incidentService.js", {
  getIncidents: async () => [{ status: "open" }, { status: "under_review" }, { status: "resolved" }],
});
stub("services/tenantService.js", {
  getById: async id => ({ S1: { schoolName: "Seawoods" }, S2: { schoolName: "=Nerul" }, S3: { schoolName: "Vashi" } }[id] || null),
});

fake.seed("tenants", "S1", { schoolName: "Seawoods" });
fake.seed("tenants", "S2", { schoolName: "=Nerul" });
fake.seed("tenants", "S3", { schoolName: "Vashi" });

const app = express();
app.use(express.json());
app.use(require("../routes/multiBranchRoutes"));
const svc = require("../services/multiBranchService");

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { "x-test-user": who, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, body: type.includes("json") ? await res.json() : await res.text() };
}

const ids = r => r.body.centres.map(c => c.schoolId);

test("teachers and roles without the page are refused", async () => {
  assert.equal((await call("teacher", "GET", "/api/multi-branch")).status, 403);
  assert.equal((await call("cadmin", "GET", "/api/multi-branch")).status, 403);
});

test("with no group an owner sees only their own centre", async () => {
  const r = await call("owner", "GET", "/api/multi-branch");
  assert.equal(r.status, 200);
  assert.deepEqual(ids(r), ["S1"]);
  assert.deepEqual(r.body.groups, []);
  const c = r.body.centres[0];
  assert.equal(c.name, "Seawoods");
  assert.equal(c.enrolment.active, 40);
  assert.equal(c.enrolment.capacity, 50, "inactive batches do not count");
  assert.equal(c.enrolment.occupancy, 80);
  assert.equal(c.staff.openIncidents, 2, "open and under review");
  assert.equal(c.staff.presentToday, 5, "present plus half day");
  assert.equal(c.admissions.received, 10);
});

test("only the platform manages groups, and a group is validated", async () => {
  assert.equal((await call("owner", "GET", "/api/centre-groups")).status, 403);
  assert.equal((await call("owner", "POST", "/api/centre-groups", { name: "x", schoolIds: ["S1", "S2"], ownerEmails: ["omar@example.com"] })).status, 403);

  const one = await call("super", "POST", "/api/centre-groups", { name: "G", schoolIds: ["S1"], ownerEmails: ["omar@example.com"] });
  assert.equal(one.status, 400);
  const ghost = await call("super", "POST", "/api/centre-groups", { name: "G", schoolIds: ["S1", "NOPE"], ownerEmails: ["omar@example.com"] });
  assert.equal(ghost.status, 400);
  assert.equal(ghost.body.code, "UNKNOWN_SCHOOL");
  const badMail = await call("super", "POST", "/api/centre-groups", { name: "G", schoolIds: ["S1", "S2"], ownerEmails: ["not-an-email"] });
  assert.equal(badMail.status, 400);
});

let groupId;
test("an owner listed in a group with their school sees every centre, theirs first", async () => {
  const made = await call("super", "POST", "/api/centre-groups", {
    name: "Navi Mumbai", schoolIds: ["S2", "S1", "S2"], ownerEmails: [" OMAR@example.com "],
  });
  assert.equal(made.status, 201);
  groupId = made.body.group.groupId;
  assert.deepEqual(made.body.group.schoolIds, ["S2", "S1"], "duplicates dropped");
  assert.deepEqual(made.body.group.ownerEmails, ["omar@example.com"], "trimmed and lower-cased");

  const r = await call("owner", "GET", "/api/multi-branch");
  assert.equal(r.status, 200);
  assert.deepEqual(ids(r), ["S1", "S2"]);
  assert.deepEqual(r.body.groups, [{ groupId, name: "Navi Mumbai" }]);

  const t = r.body.totals;
  assert.equal(t.centres, 2);
  assert.equal(t.enrolled, 60);
  assert.equal(t.capacity, 75);
  assert.equal(t.occupancy, 80);
  assert.equal(t.billed, 150000.3, "summed in paise");
  assert.equal(t.income, 0.3, "0.1 + 0.2 is 0.3, not 0.30000000000000004");
  assert.equal(t.profit, 0.3);
  assert.equal(t.todayMarked, 56);
  assert.equal(t.todayAttended, 49);
  assert.equal(t.enquiries, 15);
  assert.equal(t.admitted, 5);
  assert.equal(t.conversion, 33.3);
});

test("a group grants nothing to someone not listed, or signed in to a school outside it", async () => {
  const stranger = await call("stranger", "GET", "/api/multi-branch");
  assert.deepEqual(ids(stranger), ["S1"], "same school, email not in the group");
  const elsewhere = await call("ownerS3", "GET", "/api/multi-branch");
  assert.deepEqual(ids(elsewhere), ["S3"], "listed email, but signed in to a school outside the group");
});

test("one section failing for one centre leaves everything else", async () => {
  failing.add("S2:fees");
  failing.add("S2:enrolment");
  try {
    const r = await call("owner", "GET", "/api/multi-branch");
    assert.equal(r.status, 200);
    const [s1, s2] = r.body.centres;
    assert.ok(s1.fees && s1.enrolment && s1.admissions);
    assert.equal(s2.fees, null);
    assert.equal(s2.enrolment, null);
    assert.equal(s2.admissions, null);
    assert.ok(s2.attendance && s2.profit && s2.staff);
    assert.deepEqual(s2.errors.sort(), ["admissions", "enrolment", "fees"]);
    assert.equal(r.body.totals.billed, 100000.1, "totals skip what is missing");
    assert.equal(r.body.totals.enrolled, 40);
  } finally {
    failing.clear();
  }
});

test("a future or malformed month is refused", async () => {
  assert.equal((await call("owner", "GET", "/api/multi-branch?month=2999-01")).body.code, "FUTURE_MONTH");
  assert.equal((await call("owner", "GET", "/api/multi-branch?month=2026-13")).body.code, "BAD_PERIOD");
});

test("past months show no 'today' figures", async () => {
  const r = await call("owner", "GET", "/api/multi-branch?month=2026-01");
  assert.equal(r.status, 200);
  assert.equal(r.body.isCurrent, false);
  assert.equal(r.body.to, "2026-01-31");
  assert.equal(r.body.centres[0].attendance.today, null);
  assert.equal(r.body.centres[0].staff.presentToday, null);
});

test("CSV export needs export, has a totals row, and never runs a cell as a formula", async () => {
  assert.equal((await call("viewOnly", "GET", "/api/multi-branch/export")).status, 403);
  const r = await call("owner", "GET", "/api/multi-branch/export");
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/csv/);
  const lines = r.body.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines.length, 4, "header, two centres, all centres");
  assert.match(lines[0], /^Centre,Children,Capacity/);
  assert.match(lines[1], /^Seawoods,40,50,80/);
  assert.match(lines[2], /^'=Nerul,/);
  assert.match(lines[3], /^All centres,60,75,80/);
});

test("a deleted group stops granting at once", async () => {
  assert.equal((await call("super", "DELETE", `/api/centre-groups/${groupId}`)).status, 200);
  assert.deepEqual(ids(await call("owner", "GET", "/api/multi-branch")), ["S1"]);
  assert.equal((await call("super", "DELETE", `/api/centre-groups/${groupId}`)).status, 404);
});

test("overall occupancy counts only centres that have set a capacity", () => {
  const t = svc.totalsOf([
    { enrolment: { active: 19, capacity: null } },
    { enrolment: { active: 12, capacity: 20 } },
  ]);
  assert.equal(t.enrolled, 31);
  assert.equal(t.capacity, 20);
  assert.equal(t.occupancy, 60);
});

test("totalsOf leaves a figure null when no centre has it", () => {
  const t = svc.totalsOf([{ enrolment: null, fees: null, profit: null, attendance: null, admissions: null, staff: null }]);
  assert.equal(t.enrolled, null);
  assert.equal(t.billed, null);
  assert.equal(t.occupancy, null);
  assert.equal(t.collectionRate, null);
});
