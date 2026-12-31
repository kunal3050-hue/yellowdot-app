/**
 * reportCenter.test.js — Report Center (desktop only, read-only)
 *
 * Four sections, each computed from the module that owns the data. A
 * section needs the Report Center page AND the module it reports on (its
 * page and its place in the school's plan). CSV needs report_center.export
 * and never lets a cell run as a formula. Everything is school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller (and the school's plan).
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

const ALL_PAGES = ["report-center", "attendance", "billing", "staff-attendance-manage", "staff-leave-approve", "admissions", "staff-checklists-manage", "expense-profit", "vaccination-growth", "visitors"];
const FULL = { report_center: { view: true, export: true } };
const VIEW = { report_center: { view: true } };
const pro = { tenantId: "S1", subscriptionPlan: "enterprise", planVersion: 1, status: "active" };
const starter = { ...pro, subscriptionPlan: "starter" };

const CALLERS = {
  owner:     { userId: "o1", role: "center_owner", schoolId: "S1", permissions: ALL_PAGES, roleMatrix: FULL, tenant: pro },
  viewOnly:  { userId: "v1", role: "center_admin", schoolId: "S1", permissions: ALL_PAGES, roleMatrix: VIEW, tenant: pro },
  noFees:    { userId: "n1", role: "center_admin", schoolId: "S1", permissions: ["report-center", "attendance", "staff-leave-approve"], roleMatrix: FULL, tenant: pro },
  starter:   { userId: "s1", role: "center_owner", schoolId: "S1", permissions: ALL_PAGES, roleMatrix: FULL, tenant: starter },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", permissions: ["attendance"], roleMatrix: {}, tenant: pro },
  otherSchl: { userId: "x1", role: "center_owner", schoolId: "S2", permissions: ALL_PAGES, roleMatrix: FULL, tenant: pro },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", tenant: pro },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => {
    const { tenant, ...user } = CALLERS[req.headers["x-test-user"]];
    req.user = user;
    req.tenant = tenant;
    next();
  },
});

// The owning modules have their own tests; here they only need to answer.
const realBilling = require("../services/billingService");
stub("services/billingService.js", {
  ...realBilling,
  getSummary: async ({ schoolId, period }) => ({
    period: period || "2026-12", billedThisMonth: schoolId === "S1" ? 9000 : 1, collectedThisMonth: 6000, collectedToday: 500,
    invoicesThisMonth: 3, paymentsThisMonth: 2, collectionRate: 66.7, aging: { current: 0, "1-30": 3000, "31-60": 0, "61-90": 0, "90+": 0 },
  }),
  getOutstanding: async () => ({
    asOf: "2026-12-22",
    totals: { students: 3, outstanding: 3000.3 },
    students: [
      { studentId: "A", studentName: "=HYPERLINK(\"x\")", class: "Nursery", invoiceCount: 1, billed: 3000.1, paid: 0, balance: 3000.1, overdueAmount: 3000.1, oldestDueDate: "2026-11-30", aging: "1-30", status: "Overdue" },
      { studentId: "B", studentName: "Kabir", class: "Nursery", invoiceCount: 1, billed: 3000.2, paid: 2999.99, balance: 0.21, overdueAmount: 0, oldestDueDate: "", aging: "current", status: "Outstanding" },
      { studentId: "C", studentName: "Zoya", class: "Playgroup", invoiceCount: 0, billed: 0, paid: 0, balance: 0, overdueAmount: 0, oldestDueDate: "", aging: "current", status: "No Invoices" },
    ],
  }),
});
const realStaffAtt = require("../services/staffAttendanceService");
stub("services/staffAttendanceService.js", {
  ...realStaffAtt,
  monthlyReport: async ({ year, month }) => ({
    year, month, staffRows: [
      { staffId: "s1", displayName: "Asha", present: 18, absent: 1, halfDay: 0, leave: 2, lateMinutes: 25, overtimeMinutes: 0, hoursWorked: 151.26 },
      { staffId: "s2", displayName: "Ravi", present: 20, absent: 0, halfDay: 1, leave: 0, lateMinutes: 0,  overtimeMinutes: 30, hoursWorked: 166 },
    ],
  }),
});
const realLeave = require("../services/leaveService");
stub("services/leaveService.js", {
  ...realLeave,
  leaveReport: async ({ year }) => ({ year, totalRequests: 4, rows: [{ staffId: "s1", displayName: "Asha", totalDays: 3, byType: { CL: 3 } }] }),
});
const realEnq = require("../services/enquiryService");
stub("services/enquiryService.js", {
  ...realEnq,
  summary: async (schoolId, { from = "2026-12-01", to = "2026-12-22" } = {}) => {
    if (from > to) throw new realEnq.EnquiryError("The start date is after the end date.", 400, "BAD_RANGE");
    return { from, to, received: 10, admitted: 3, lost: 2, open: 5, conversion: 30, admittedInPeriod: 4,
      reached: { new: 10 }, bySource: { phone: 6 }, lostReasons: { fees: 2 }, openByStage: { new: 5 }, followUpsDue: 1 };
  },
});

// Attendance: two school days, one class each; a third active child never marked.
fake.seed("students", "A", { studentId: "A", studentName: "Aarav", class: "Nursery",   schoolId: "S1", status: "Active", admissionDate: "2026-12-05" });
fake.seed("students", "B", { studentId: "B", studentName: "Kabir", class: "Nursery",   schoolId: "S1", status: "Active", admissionDate: "2025-06-01" });
fake.seed("students", "C", { studentId: "C", studentName: "Zoya",  class: "Playgroup", schoolId: "S1", status: "Active" });
fake.seed("students", "D", { studentId: "D", studentName: "Left",  class: "Playgroup", schoolId: "S1", status: "Inactive" });
fake.seed("students", "X", { studentId: "X", studentName: "Elsewhere", class: "Nursery", schoolId: "S2", status: "Active" });
const mark = (date, studentId, cls, status, schoolId = "S1") =>
  fake.seed("attendance", `ATT-${date}-${studentId}`, { date, studentId, studentName: studentId, class: cls, status, schoolId });
mark("2026-12-01", "A", "Nursery", "Present");
mark("2026-12-01", "B", "Nursery", "Absent");
mark("2026-12-02", "A", "Nursery", "Late");
mark("2026-12-02", "B", "Nursery", "Present");
mark("2026-12-02", "X", "Nursery", "Present", "S2");

const app = express();
app.use(express.json());
app.use(require("../routes/reportCenterRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function get(who, url) {
  const res = await fetch(base + url, { headers: { "x-test-user": who } });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, disposition: res.headers.get("content-disposition"),
    body: type.includes("json") ? await res.json() : await res.text() };
}

test("teachers without the page, and parents, are refused", async () => {
  assert.equal((await get("teacher", "/api/report-center/sections")).status, 403);
  assert.equal((await get("parent", "/api/report-center/attendance")).status, 403);
});

test("sections: what this person can open, and why not", async () => {
  const owner = await get("owner", "/api/report-center/sections");
  assert.equal(owner.status, 200);
  assert.deepEqual(owner.body.sections.map(s => [s.id, s.available]),
    [["attendance", true], ["gate", true], ["visitors", true], ["fees", true], ["staff", true], ["admissions", true], ["checklists", true], ["vaccination", true], ["tally", true]]);
  assert.deepEqual(owner.body.can, { export: true });

  const noFees = await get("noFees", "/api/report-center/sections");
  assert.deepEqual(noFees.body.sections.filter(s => !s.available).map(s => [s.id, s.reason]), [["visitors", "role"], ["fees", "role"], ["admissions", "role"], ["checklists", "role"], ["vaccination", "role"], ["tally", "role"]]);

  // A starter school has bought none of the modules behind these.
  const st = await get("starter", "/api/report-center/sections");
  assert.deepEqual(st.body.sections.filter(s => !s.available).map(s => [s.id, s.reason]),
    [["fees", "plan"], ["staff", "plan"], ["admissions", "plan"], ["checklists", "plan"], ["vaccination", "plan"], ["tally", "plan"]]);
  assert.equal((await get("starter", "/api/report-center/fees")).body.code, "PLAN_LOCKED");
  assert.equal((await get("noFees", "/api/report-center/fees")).body.code, "FORBIDDEN");
  assert.equal((await get("owner", "/api/report-center/nope")).status, 404);
});

test("student attendance: by child, class and day; late counts as attended; unmarked children listed", async () => {
  const r = await get("owner", "/api/report-center/attendance?from=2026-12-01&to=2026-12-03");
  assert.equal(r.status, 200);
  const rep = r.body.report;
  assert.deepEqual(rep.totals, { schoolDays: 2, students: 3, marked: 4, present: 2, late: 1, absent: 1, rate: 75, minAttendance: 75, belowMinimum: 1 });
  assert.deepEqual(rep.byStudent.map(s => [s.studentName, s.marked, s.rate]), [["Aarav", 2, 100], ["Kabir", 2, 50], ["Zoya", 0, 0]]);
  assert.deepEqual(rep.byClass.map(c => [c.class, c.students, c.rate]), [["Nursery", 2, 75], ["Playgroup", 1, 0]]);
  assert.deepEqual(rep.byDay.map(d => [d.date, d.rate]), [["2026-12-01", 50], ["2026-12-02", 100]]);
  assert.deepEqual(rep.classes, ["Nursery", "Playgroup"]);

  const nursery = await get("owner", "/api/report-center/attendance?from=2026-12-01&to=2026-12-03&class=Playgroup");
  assert.deepEqual(nursery.body.report.byStudent.map(s => s.studentName), ["Zoya"]);

  // Another school's marks never count.
  const other = await get("otherSchl", "/api/report-center/attendance?from=2026-12-01&to=2026-12-03");
  assert.deepEqual(other.body.report.byStudent.map(s => s.studentName), ["Elsewhere"]);
});

test("attendance range: start after end, and longer than the cap, are refused", async () => {
  assert.equal((await get("owner", "/api/report-center/attendance?from=2026-12-05&to=2026-12-01")).body.code, "BAD_RANGE");
  assert.equal((await get("owner", "/api/report-center/attendance?from=2026-01-01&to=2026-12-01")).body.code, "RANGE_TOO_LONG");
});

test("fees: month figures, dues only where a balance is owed, class totals exact to the paisa", async () => {
  const r = await get("owner", "/api/report-center/fees?period=2026-12");
  assert.equal(r.status, 200);
  const rep = r.body.report;
  assert.equal(rep.month.billed, 9000);
  assert.deepEqual(rep.dues.map(d => d.studentId), ["A", "B"]);
  // Children with no invoices are not billed rows; 3000.1 + 3000.2 must not drift.
  assert.deepEqual(rep.byClass, [{ class: "Nursery", students: 2, billed: 6000.3, paid: 2999.99, balance: 3000.31, overdueAmount: 3000.1, collectionRate: 50 }]);
  assert.equal((await get("owner", "/api/report-center/fees?period=12-2026")).body.code, "BAD_PERIOD");
});

test("staff: a half the caller cannot open is left out", async () => {
  const full = await get("owner", "/api/report-center/staff?month=2026-12");
  assert.equal(full.body.report.attendance.totals.staff, 2);
  assert.equal(full.body.report.attendance.rows[0].hoursWorked, 151.3);
  assert.equal(full.body.report.leave.daysTaken, 3);

  const leaveOnly = await get("noFees", "/api/report-center/staff?month=2026-12");
  assert.equal(leaveOnly.body.report.attendance, null);
  assert.equal(leaveOnly.body.report.leave.year, 2026);
});

test("admissions: funnel and enrolment by class; who joined in the period", async () => {
  const r = await get("owner", "/api/report-center/admissions?from=2026-12-01&to=2026-12-22");
  const rep = r.body.report;
  assert.equal(rep.funnel.conversion, 30);
  assert.deepEqual(rep.enrolment, [{ class: "Nursery", enrolled: 2, joined: 1 }, { class: "Playgroup", enrolled: 1, joined: 0 }]);
  assert.deepEqual(rep.totals, { enrolled: 3, joined: 1, left: 1 });
  // Labelled in the module's own order, zeros included.
  assert.deepEqual(rep.bySource.find(s => s.id === "phone"), { id: "phone", label: "Phone call", value: 6 });
  assert.equal(rep.bySource.length, 8);
  assert.deepEqual(rep.reached, [{ id: "new", label: "New", value: 10 }]);
  assert.deepEqual(rep.openByStage.map(s => s.id), ["new", "contacted", "tour_booked", "toured", "form_given"]);
  assert.equal((await get("owner", "/api/report-center/admissions?from=2026-12-22&to=2026-12-01")).body.code, "BAD_RANGE");
});

test("CSV: needs export, names the file, and defuses formulas", async () => {
  assert.equal((await get("viewOnly", "/api/report-center/fees/export?table=dues")).status, 403);
  assert.equal((await get("owner", "/api/report-center/fees/export?table=nope")).body.code, "BAD_TABLE");
  assert.equal((await get("noFees", "/api/report-center/fees/export?table=dues")).status, 403);

  const r = await get("owner", "/api/report-center/fees/export?table=dues&period=2026-12");
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/csv/);
  assert.match(r.disposition, /filename="fees-dues-2026-12\.csv"/);
  const lines = r.body.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines[0], "Child,Class,Billed,Paid,Balance,Overdue,Oldest due,Days overdue,Status");
  assert.equal(lines[1].split(",")[0], `"'=HYPERLINK(""x"")"`);

  const att = await get("owner", "/api/report-center/attendance/export?table=students&from=2026-12-01&to=2026-12-02");
  assert.match(att.disposition, /attendance-students-2026-12-01_to_2026-12-02\.csv/);
  assert.equal(att.body.replace(/^\uFEFF/, "").trim().split("\r\n").length, 4);
});

test("staff checklists: completion by checklist and person, CSV of every run", async () => {
  const cid = "chk1";
  fake.seed("staffChecklistRuns", `${cid}__2026-12-01__t1`, {
    schoolId: "S1", checklistId: cid, title: "Opening checks", kind: "daily", period: "2026-12-01",
    dueDate: "2026-12-01", dueMonth: "2026-12", dueTime: "09:00", dueAt: "2026-12-01T03:30:00.000Z",
    assigneeIds: ["t1"], assigneeNames: ["Tara"], completion: "each", items: [{ id: "i1", text: "Gate", done: true, doneBy: "t1", doneByName: "Tara" }],
    doneCount: 1, total: 1, status: "done", completedAt: "2026-12-01T03:00:00.000Z", late: false,
  });
  fake.seed("staffChecklistRuns", `${cid}__2026-12-02__t1`, {
    schoolId: "S1", checklistId: cid, title: "Opening checks", kind: "daily", period: "2026-12-02",
    dueDate: "2026-12-02", dueMonth: "2026-12", dueTime: "09:00", dueAt: "2026-12-02T03:30:00.000Z",
    assigneeIds: ["t1"], assigneeNames: ["Tara"], completion: "each", items: [{ id: "i1", text: "Gate", done: false }],
    doneCount: 0, total: 1, status: "open", completedAt: "", late: false,
  });
  const r = await get("owner", "/api/report-center/checklists?from=2026-12-01&to=2026-12-02");
  assert.equal(r.status, 200);
  const row = r.body.report.byChecklist[0];
  assert.equal(row.title, "Opening checks");
  assert.equal(row.kindLabel, "Daily duty");
  assert.equal(row.total, 2);
  assert.equal(row.done, 1);
  assert.equal(row.missed, 1, "long past and never done");
  assert.equal(row.rate, 50);
  assert.equal(r.body.report.byPerson[0].name, "Tara");
  assert.equal((await get("noFees", "/api/report-center/checklists")).status, 403);
  const csv = await get("owner", "/api/report-center/checklists/export?table=runs&from=2026-12-01&to=2026-12-02");
  assert.equal(csv.status, 200);
  const lines = csv.body.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines[0], "Due date,Due by,Checklist,Kind,Assigned to,Class,Items done,Items,Status,Completed at");
  assert.equal(lines.length, 3);
  assert.ok(lines.some(l => l.includes("Missed")));
});

test("gate register: in, out, who, cleared how; no check-out flagged; CSV and PDF", async () => {
  const ev = (id, o) => fake.seed("parentAttendance", id, { schoolId: "S1", date: "2026-12-03", studentId: "A", studentName: "Aarav", studentClass: "Nursery", ...o });
  // 09:05 and 15:40 in India.
  ev("G1", { action: "Check_In",  parentName: "Meera", relation: "Mother", createdAt: "2026-12-03T03:35:00.000Z", createdBy: "staff1" });
  ev("G2", { action: "Check_Out", parentName: "Rohan", relation: "Uncle",  createdAt: "2026-12-03T10:10:00.000Z", createdBy: "staff1" });
  // An undone check-in never counts.
  ev("G3", { action: "Check_In", parentName: "Wrong", createdAt: "2026-12-03T03:30:00.000Z", undoneAt: "2026-12-03T03:31:00.000Z" });
  // Kabir came in by badge and was never checked out.
  ev("G4", { studentId: "B", studentName: "Kabir", action: "Check_In", parentName: "QR badge", relation: "Staff", attendanceMethod: "QR", createdAt: "2026-12-03T04:00:00.000Z" });
  // Another school's child is never seen.
  ev("G5", { schoolId: "S2", studentId: "X", studentName: "Elsewhere", action: "Check_In", parentName: "Z", createdAt: "2026-12-03T04:00:00.000Z" });
  fake.seed("attendance", "ATT-2026-12-03-A", { date: "2026-12-03", studentId: "A", class: "Nursery", status: "Present", schoolId: "S1" });
  fake.seed("attendance", "ATT-2026-12-03-B", { date: "2026-12-03", studentId: "B", class: "Nursery", status: "Late", schoolId: "S1" });
  fake.seed("pickupLogs", "H1", { type: "history", schoolId: "S1", date: "2026-12-03", studentId: "A", pickupName: "Rohan", approvalStatus: "Parent_Approved", verifiedBy: "Gita", createdAt: "2026-12-03T10:10:00.000Z" });
  fake.seed("users", "staff1", { name: "Gita" });

  const r = await get("owner", "/api/report-center/gate?from=2026-12-03&to=2026-12-03");
  assert.equal(r.status, 200);
  const { rows, totals } = r.body.report;
  assert.deepEqual(rows.map(x => x.studentName), ["Aarav", "Kabir"]);
  const a = rows[0];
  assert.equal(a.inTime, "09:05");
  assert.equal(a.broughtBy, "Meera");
  assert.equal(a.outTime, "15:40");
  assert.equal(a.collectedBy, "Rohan");
  assert.equal(a.collectedRelation, "Uncle");
  assert.equal(a.cleared, "Approved by parent");
  assert.equal(a.inBy, "Gita");
  assert.equal(a.minutes, 395);
  const k = rows[1];
  assert.equal(k.status, "Late");
  assert.equal(k.inMethod, "Badge scan");
  assert.equal(k.broughtBy, "", "a badge scan names no adult");
  assert.equal(k.noCheckout, true);
  assert.equal(totals.noCheckout, 1);
  assert.equal(totals.parentApproved, 1);

  const one = await get("owner", "/api/report-center/gate?from=2026-12-03&to=2026-12-03&studentId=B");
  assert.deepEqual(one.body.report.rows.map(x => x.studentId), ["B"]);

  const csv = await get("owner", "/api/report-center/gate/export?table=rows&from=2026-12-03&to=2026-12-03");
  assert.equal(csv.status, 200);
  const lines = csv.body.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[2].endsWith("No check-out recorded"));

  const pdf = await fetch(`${base}/api/report-center/gate/pdf?from=2026-12-03&to=2026-12-03`, { headers: { "x-test-user": "owner" } });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(pdf.headers.get("content-disposition"), /gate-register-2026-12-03\.pdf/);
  const bytes = Buffer.from(await pdf.arrayBuffer());
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");

  // One child: a row per day, with that child's pickup list under the table.
  fake.seed("pickupLogs", "PA1", { type: "authorization", schoolId: "S1", studentId: "A", pickupName: "Meera", relation: "Mother", status: "Active" });
  const childPdf = await fetch(`${base}/api/report-center/gate/pdf?from=2026-12-03&to=2026-12-03&studentId=A`, { headers: { "x-test-user": "owner" } });
  assert.equal(childPdf.status, 200);
  assert.equal(Buffer.from(await childPdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");

  // The PDF is a download: it needs report_center.export.
  assert.equal((await get("viewOnly", "/api/report-center/gate/pdf")).status, 403);
  const other = await get("otherSchl", "/api/report-center/gate?from=2026-12-03&to=2026-12-03");
  assert.deepEqual(other.body.report.rows.map(x => x.studentName), ["Elsewhere"], "each school sees only its own children");
});

test("gate register PDF cells: plain words, never 'Unknown', staff shortened", async () => {
  const { cellsOf, shortName, loadLogo, MANY, ONE } = require("../services/gateRegisterPdf");
  const page = 595.28 - 28 * 2;
  for (const cols of [MANY, ONE]) assert.ok(Math.abs(cols.reduce((t, c) => t + c[2], 0) - page) < 1, "columns fill the A4 portrait width");

  assert.equal(shortName("Kunal Gudhka"), "Kunal G.");
  assert.equal(shortName("Pratiksha"), "Pratiksha");

  const row = { date: "2026-12-20", status: "Present", inTime: "21:36", inMethod: "At the gate", broughtBy: "Kunal Gudhka", broughtRelation: "Staff",
    inBy: "Kunal Gudhka", outTime: "21:43", collectedBy: "Unknown", collectedRelation: "Unknown", cleared: "Approved by parent", outBy: "Pratiksha Thale", minutes: 7 };
  let c = cellsOf(row);
  assert.equal(c.brought.text, "Staff check-in", "a staff member checking a child in is not who brought them");
  assert.equal(c.collected.text, "Not recorded");
  assert.equal(c.cleared.text, "Parent approved");
  assert.equal(c.staff.text, "Kunal G. / Pratiksha T.");
  assert.equal(c.hours.text, "0:07");
  assert.equal(c.date.text, "Sun 20 Dec");

  c = cellsOf({ ...row, inMethod: "Register", broughtBy: "", broughtRelation: "", outTime: "", noCheckout: true, minutes: null });
  assert.equal(c.brought.text, "Register only");
  assert.equal(c.collected.text, "No check-out");
  assert.equal(c.collected.tone, "danger");

  c = cellsOf({ ...row, broughtBy: "Neha", broughtRelation: "Mother", collectedBy: "Ravi", collectedRelation: "Father", minutes: 839 });
  assert.equal(c.brought.text, "Neha (Mother)");
  assert.equal(c.collected.text, "Ravi (Father)");
  assert.equal(c.hours.text, "13:59");
  assert.equal(c.hours.tone, "late", "a day over ten hours is marked");

  assert.equal(await loadLogo("http://example.com/logo.png"), null, "only https logos are fetched");
  assert.equal(await loadLogo(""), null);
});

test("visitor register: who came and went, remarks, no-shows and cancellations kept; CSV and PDF", async () => {
  const visit = (id, o) => fake.seed("visitorLog", id, {
    schoolId: "S1", day: "2026-12-04", name: "Visitor", visitorType: "vendor", purpose: "Visit", hostName: "Gita Rao", partySize: 1, ...o,
  });
  // 10:05 to 10:52 in India, with the host's remarks.
  visit("V1", { name: "Sneha", visitorType: "prospective_parent", purpose: "School tour", partySize: 3, badgeNumber: "V1", phone: "9930018842",
    status: "signed_out", signedInAt: "2026-12-04T04:35:00.000Z", signedOutAt: "2026-12-04T05:22:00.000Z",
    signedInByName: "Pratiksha Thale", signedOutByName: "Kunal Shah", remarksState: "closed", remarks: "Wants a trial week.", remarksByName: "Gita Rao" });
  // Signed out, remarks still owed.
  visit("V2", { name: "Farhan", company: "Toys Co", status: "signed_out", signedInAt: "2026-12-04T08:30:00.000Z", signedOutAt: "2026-12-04T09:15:00.000Z", remarksState: "pending" });
  // Still on site from a day that is over: never signed out.
  visit("V3", { name: "Suresh", visitorType: "service", status: "on_site", signedInAt: "2026-12-04T10:40:00.000Z", partySize: 2 });
  // Booked and nobody came; booked and cancelled.
  visit("V4", { name: "Rahul", visitorType: "prospective_parent", status: "expected", expectedTime: "15:30", createdByName: "Pratiksha Thale" });
  visit("V5", { name: "Sanjay", status: "cancelled", cancelledByName: "Gita Rao" });
  // Another school's visitor is never seen.
  visit("V6", { schoolId: "S2", name: "Elsewhere", status: "signed_out", signedInAt: "2026-12-04T05:00:00.000Z" });

  const r = await get("owner", "/api/report-center/visitors?from=2026-12-04&to=2026-12-04");
  assert.equal(r.status, 200);
  const { rows, totals } = r.body.report;
  assert.deepEqual(rows.map(x => x.name), ["Sneha", "Farhan", "Suresh", "Rahul", "Sanjay"], "by time came, bookings at their booked time");
  const s = rows[0];
  assert.equal(s.inTime, "10:05");
  assert.equal(s.outTime, "10:52");
  assert.equal(s.type, "Prospective parent");
  assert.equal(s.remarks, "Wants a trial week.");
  assert.equal(rows[1].remarksPending, true);
  assert.equal(rows[2].outcome, "Never signed out");
  assert.equal(rows[3].outcome, "Did not come");
  assert.equal(rows[4].outcome, "Cancelled");
  assert.deepEqual(
    { visits: totals.visits, people: totals.people, didNotCome: totals.didNotCome, cancelled: totals.cancelled, remarksPending: totals.remarksPending, neverSignedOut: totals.neverSignedOut },
    { visits: 3, people: 6, didNotCome: 1, cancelled: 1, remarksPending: 1, neverSignedOut: 1 });

  const vendors = await get("owner", "/api/report-center/visitors?from=2026-12-04&to=2026-12-04&type=vendor");
  assert.deepEqual(vendors.body.report.rows.map(x => x.name), ["Farhan", "Sanjay"]);

  const csv = await get("owner", "/api/report-center/visitors/export?table=rows&from=2026-12-04&to=2026-12-04");
  assert.equal(csv.status, 200);
  const lines = csv.body.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines.length, 6);
  assert.ok(lines[3].endsWith("Never signed out"));

  const pdf = await fetch(`${base}/api/report-center/visitors/pdf?from=2026-12-04&to=2026-12-04`, { headers: { "x-test-user": "owner" } });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(pdf.headers.get("content-disposition"), /visitor-register-2026-12-04\.pdf/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");

  assert.equal((await get("viewOnly", "/api/report-center/visitors/pdf")).status, 403, "the PDF needs report_center.export");
  assert.equal((await get("noFees", "/api/report-center/visitors")).status, 403, "needs the Visitors page");
  const other = await get("otherSchl", "/api/report-center/visitors?from=2026-12-04&to=2026-12-04");
  assert.deepEqual(other.body.report.rows.map(x => x.name), ["Elsewhere"]);
});

test("visitor register PDF cells: greyed no-shows, struck cancellations, red never signed out", () => {
  const { cellsOf, COLUMNS } = require("../services/visitorRegisterPdf");
  const { CONTENT_WIDTH } = require("../services/registerPdfKit");
  assert.ok(Math.abs(COLUMNS.reduce((t, c) => t + c[2], 0) - CONTENT_WIDTH) < 1, "columns fill the A4 portrait width");
  const base = { name: "Rahul", company: "", type: "Vendor", purpose: "Samples", hostName: "Kunal Gudhka", partySize: 2, inBy: "Pratiksha Thale", outBy: "Kunal Shah" };

  let c = cellsOf({ ...base, outcome: "Signed out", inTime: "10:05", outTime: "10:52", company: "AquaPure" });
  assert.equal(c.visitor.suffix, "AquaPure");
  assert.equal(c.host.text, "Kunal G.");
  assert.equal(c.desk.text, "Pratiksha T. / Kunal S.");

  c = cellsOf({ ...base, outcome: "Did not come", expectedTime: "15:30", bookedBy: "Pratiksha Thale", inBy: "", outBy: "" });
  assert.equal(c.purpose.text, "Booked 15:30, did not come");
  assert.equal(c.visitor.tone, "muted");
  assert.equal(c.desk.text, "Booked by Pratiksha T.");

  c = cellsOf({ ...base, outcome: "Cancelled", cancelledBy: "Kunal Gudhka", inBy: "", outBy: "" });
  assert.equal(c.visitor.strike, true);
  assert.equal(c.desk.text, "Cancelled by Kunal G.");

  c = cellsOf({ ...base, outcome: "Never signed out", neverSignedOut: true, inTime: "16:10", outTime: "" });
  assert.equal(c.out.tone, "danger");
});
