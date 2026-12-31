/**
 * Staff Overview: one read for who is in, what records are missing, what needs
 * a decision and what is coming up. The two things that must not regress: staff
 * with a wrong centre are shown and flagged (never silently dropped), and a
 * part the caller may not open is not sent.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db } = require("../firebaseAdmin");
const svc    = require("../services/staffOverviewService");
const attendance = require("../services/staffAttendanceService");
const { schoolToday } = require("../utils/schoolDate");

const RUN = `sover${Date.now()}${Math.floor(Math.random() * 1000)}`;
const S1 = `${RUN}-s1`, S2 = `${RUN}-s2`;
const MAIN = `${S1}-main`, NORTH = `${S1}-north`;
const TODAY = schoolToday();
const plus = n => { const d = new Date(`${TODAY}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const yearsBefore = (iso, n) => `${Number(iso.slice(0, 4)) - n}${iso.slice(4)}`;
const id = k => `${RUN}-${k}`;
const ALL = { attendance: true, leave: true, records: true };
const read = (extra = {}) => svc.overview({ schoolId: S1, centerId: MAIN, centres: [MAIN], can: ALL, ...extra });
const person = (o, k) => o.people.find(p => p.staffId === id(k));

const complete = { role: "teacher", mobile: "9000000001", dob: "1990-05-05", joiningDate: "2020-05-05", emergencyContact: { mobile: "9000000002" }, centerId: MAIN };
const staff = (k, fields) => db.collection("staff").doc(id(k)).set({
  staffId: id(k), schoolId: S1, active: true, employmentStatus: "active", firstName: k, displayName: k, ...complete, ...fields,
});

test.before(async () => {
  await staff("full", {});
  await staff("typo", { centerId: "Seawoods" });
  await staff("blank", { centerId: "", role: "", dob: "" });
  await staff("north", { centerId: NORTH });
  await staff("gone", { active: false, employmentStatus: "inactive" });
  await staff("away", { dob: yearsBefore(plus(3), 30), joiningDate: yearsBefore(plus(10), 2) });
  await staff("other", { schoolId: S2 });
  await db.collection("students").doc(id("kid")).set({ schoolId: S1, centerId: NORTH });
  const leave = (k, f) => db.collection("leaveRequests").doc(id(k)).set({ requestId: id(k), schoolId: S1, staffId: id("away"), leaveName: "Casual", days: 1, ...f });
  await leave("l1", { status: "approved", fromDate: TODAY, toDate: TODAY });
  await leave("l2", { status: "pending", fromDate: plus(5), toDate: plus(5) });
});

test("a wrong or blank centre is shown and flagged; another real centre is not shown", async () => {
  const o = await read();
  assert.deepEqual(o.people.map(p => p.name), ["away", "blank", "full", "typo"]);
  assert.equal(person(o, "typo").centreIssue, "unknown");
  assert.equal(person(o, "blank").centreIssue, "none");
  assert.equal(person(o, "full").centreIssue, "");
  assert.deepEqual(o.needs.find(n => n.id === "centre").people.map(p => p.name), ["blank", "typo"]);
  assert.deepEqual(o.failed, []);
});

test("people who left are listed for those who manage records, and only them", async () => {
  await staff("removed", { active: false, employmentStatus: "inactive", deletedAt: "2026-01-02T00:00:00Z", centerId: "Seawoods" });
  await staff("goneNorth", { active: false, employmentStatus: "resigned", centerId: NORTH });
  const o = await read();
  assert.deepEqual(o.left.map(p => p.name), ["gone", "removed"]);
  assert.ok(!o.people.some(p => p.name === "removed"));
  assert.deepEqual((await read({ can: { attendance: true } })).left, []);
});

test("missing details are listed per person", async () => {
  const o = await read();
  assert.deepEqual(person(o, "blank").missing, ["centre", "role", "birthday"]);
  assert.deepEqual(person(o, "full").missing, []);
});

test("a caller with no centre sees the whole school, with nobody flagged", async () => {
  const o = await read({ centerId: "", centres: [] });
  assert.equal(o.people.length, 5);
  assert.ok(o.people.every(p => !p.centreIssue));
});

test("the day: not in, in, left, on leave — and check-in after an undo is seen", async () => {
  let o = await read();
  assert.equal(person(o, "full").today.state, "not_in");
  assert.equal(person(o, "away").today.state, "leave");

  const first = await attendance.checkIn({ schoolId: S1, staffId: id("full"), centerId: MAIN });
  assert.equal(person(await read(), "full").today.state, "in");
  await attendance.remove(first.attendanceId);                      // Undo
  assert.equal(person(await read(), "full").today.state, "not_in");
  await attendance.checkIn({ schoolId: S1, staffId: id("full"), centerId: MAIN });
  o = await read();
  assert.equal(person(o, "full").today.state, "in", "the check-in after an undo was written to the deleted record");

  const out = await attendance.checkOut({ schoolId: S1, staffId: id("full"), centerId: MAIN });
  assert.equal(person(await read(), "full").today.state, "left");
  await attendance.update(out.attendanceId, { checkOut: "" });      // Undo
  assert.equal(person(await read(), "full").today.state, "in");
});

test("someone marked absent who comes in is no longer counted absent", async () => {
  await attendance.markStatus({ schoolId: S1, staffId: id("blank"), status: "absent" });
  assert.equal(person(await read(), "blank").today.state, "absent");
  const r = await attendance.checkIn({ schoolId: S1, staffId: id("blank") });
  assert.equal(r.status, "present");
  await attendance.remove(r.attendanceId);
});

test("nobody can check in another school's employee", async () => {
  for (const call of [
    () => attendance.checkIn({ schoolId: S1, staffId: id("other") }),
    () => attendance.checkOut({ schoolId: S1, staffId: id("other") }),
    () => attendance.markStatus({ schoolId: S1, staffId: id("other"), status: "present" }),
  ]) await assert.rejects(call, e => e.code === "VALIDATION");
});

test("coming up holds birthdays, anniversaries and leave of the next 30 days, in order", async () => {
  const o = await read();
  assert.deepEqual(o.comingUp.map(c => [c.kind, c.date]), [["birthday", plus(3)], ["leave", plus(5)], ["anniversary", plus(10)]]
    .concat(o.comingUp.filter(c => c.staffId !== id("away")).map(c => [c.kind, c.date])).sort((a, b) => a[1].localeCompare(b[1])));
  assert.equal(o.comingUp.find(c => c.kind === "anniversary" && c.staffId === id("away")).years, 2);
  assert.equal(o.comingUp.find(c => c.kind === "leave").pending, true);
});

test("a part the caller may not open is not sent", async () => {
  const o = await read({ can: {} });
  assert.deepEqual(o.needs, []);
  assert.ok(o.comingUp.every(c => c.kind !== "leave"));
  for (const p of o.people) {
    assert.equal(p.today, null);
    assert.ok(!("record" in p) && !("missing" in p) && !("centreIssue" in p));
  }
});

test("two first reads at the same moment seed the leave types once", async () => {
  const leaveSvc = require("../services/leaveService");
  await Promise.all([1, 2, 3].map(() => leaveSvc.listTypes({ schoolId: `${RUN}-new` })));
  const codes = (await leaveSvc.listTypes({ schoolId: `${RUN}-new` })).map(t => t.code);
  assert.equal(codes.length, new Set(codes).size);
});

test("next occurrence crosses the year end and survives 29 February and bad dates", () => {
  assert.equal(svc.nextOccurrence("1990-01-05", "2026-12-31"), "2027-01-05");
  assert.equal(svc.nextOccurrence("1990-12-31", "2026-12-31"), "2026-12-31");
  assert.equal(svc.nextOccurrence("1992-02-29", "2027-02-01"), "2027-03-01");
  assert.equal(svc.nextOccurrence("5 May", "2026-12-31"), "");
});
