/**
 * extraHours.test.js — Daycare extra hours billing
 *
 * The rule is tested pure (grace, per-started block, early drop-off). The rest
 * runs on the in-memory Firestore: a day's check-outs become pending charges
 * only for daycare children, re-scans never duplicate or override a review,
 * approved charges ride on the next generated invoice (marked billed in the
 * same write) and come back when that invoice is voided, parents see only
 * their own child and get one push per new charge, and the API checks roles.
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

const PAGE = ["extra-hours"];
const FULL = { extra_hours: { view: true, edit: true, approve: true, export: true } };
const CALLERS = {
  admin:    { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha", permissions: PAGE, roleMatrix: FULL },
  viewer:   { userId: "v1", role: "center_admin", schoolId: "S1", name: "Vik",  permissions: PAGE, roleMatrix: { extra_hours: { view: true } } },
  teacher:  { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara", permissions: ["attendance"], roleMatrix: {} },
  other:    { userId: "x1", role: "center_admin", schoolId: "S2", name: "Xavi", permissions: PAGE, roleMatrix: FULL },
  parent:   { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera" },
  parent2:  { userId: "p2", role: "parent",       schoolId: "S1", name: "Neha" },
};
const PARENTS = {
  p1: { uid: "p1", name: "Meera Parent", schoolId: "S1", studentIds: ["D1"] },
  p2: { uid: "p2", name: "Neha Parent",  schoolId: "S1", studentIds: ["N1"] },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});
stub("services/parentProfileService.js", { getOrCreateParent: async user => PARENTS[user.userId] || null });

const pushes = [];
const realNotif = require("../services/notificationService");
stub("services/notificationService.js", {
  ...realNotif,
  notifyAsync: fn => { Promise.resolve().then(fn).catch(() => {}); },
  fireForStudent: async (studentId, schoolId, payload) => { pushes.push({ studentId, schoolId, ...payload }); return []; },
});
const settle = () => new Promise(r => setTimeout(r, 30));

const svc = require("../services/extraHoursService");
const billing = require("../services/billingService");
const { today, periodOf } = require("../services/billingMoney");

const S = "S1";
const CTX = { schoolId: S, centerId: "", actorUserId: "admin1" };

// IST is UTC+05:30: "18:45 IST" is 13:15Z.
const at = (date, hhmmIST) => {
  const [h, m] = hhmmIST.split(":").map(Number);
  const mins = h * 60 + m - 330;
  return `${date}T${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}:00.000Z`;
};
const DAY1 = "2026-12-01", DAY2 = "2026-12-02";
const seedAtt = (date, sid, name, cls, inIST, outIST, extra = {}) =>
  fake.seed("attendance", `ATT-${date}-${sid}`, {
    entryId: `ATT-${date}-${sid}`, date, studentId: sid, studentName: name, class: cls, schoolId: S,
    status: "Present", checkInAt: inIST ? at(date, inIST) : null, checkOutAt: outIST ? at(date, outIST) : null, ...extra,
  });

fake.seed("students", "D1", { studentId: "D1", studentName: "Aarav Sharma", schoolId: S, class: "Daycare", status: "Active", familyId: "F1" });
fake.seed("students", "D2", { studentId: "D2", studentName: "Diya Rao",     schoolId: S, class: "Daycare", status: "Active" });
fake.seed("students", "N1", { studentId: "N1", studentName: "Kabir Iyer",   schoolId: S, class: "Nursery", status: "Active" });
fake.seed("students", "X1", { studentId: "X1", studentName: "Elsewhere",    schoolId: "S2", class: "Daycare", status: "Active" });

const app = express();
app.use(express.json());
app.use(require("../routes/extraHoursRoutes"));
app.use(require("../routes/parentRoutes"));
let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());
async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method, headers: { "content-type": "application/json", "x-test-user": who },
    body: body ? JSON.stringify(body) : undefined,
  });
  const txt = await res.text();
  let parsed = null; try { parsed = JSON.parse(txt); } catch { parsed = txt; }
  return { status: res.status, body: parsed };
}

// ── The rule ─────────────────────────────────────────────────────────────────

test("grace comes off the day's total, then every started block is charged", () => {
  const settings = { graceMinutes: 10, blockMinutes: 30, ratePerBlock: 100, chargeEarly: true };
  const c = (inTime, outTime) => svc.computeCharge({ inTime, outTime, start: "09:00", end: "18:00", settings });
  assert.equal(c("09:00", "18:10").amount, 0, "inside grace");
  assert.equal(c("09:00", "18:11").amount, 100, "one minute past grace starts a block");
  assert.equal(c("09:00", "18:45").blocks, 2, "45 extra - 10 grace = 35 → 2 blocks");
  const early = c("08:30", "18:15");
  assert.deepEqual([early.earlyMinutes, early.lateMinutes, early.extraMinutes, early.amount], [30, 15, 45, 200]);
  assert.equal(svc.computeCharge({ inTime: "08:00", outTime: "18:00", start: "09:00", end: "18:00",
    settings: { ...settings, chargeEarly: false } }).amount, 0, "early drop-off free when the school says so");
});

test("attendance's UTC instants are read as school time", () => {
  assert.equal(svc.localHHMM("2026-12-01T13:15:00.000Z"), "18:45");
  assert.equal(svc.localHHMM(""), "");
});

// ── Settings and roles ───────────────────────────────────────────────────────

test("only holders of the page reach it; only editors change the rule", async () => {
  assert.equal((await call("teacher", "GET", "/api/extra-hours/meta")).status, 403);
  assert.equal((await call("parent", "GET", "/api/extra-hours/meta")).status, 403);
  const v = await call("viewer", "GET", "/api/extra-hours/meta");
  assert.equal(v.status, 200);
  assert.deepEqual(v.body.abilities, { edit: false, approve: false, export: false });
  assert.equal(v.body.settings.enabled, false, "off until the school turns it on");
  assert.equal((await call("viewer", "PUT", "/api/extra-hours/settings", { enabled: true })).status, 403);

  const bad = await call("admin", "PUT", "/api/extra-hours/settings", { defaultStart: "18:00", defaultEnd: "09:00" });
  assert.equal(bad.status, 400);
  const ok = await call("admin", "PUT", "/api/extra-hours/settings", {
    enabled: true, classes: ["Daycare"], defaultStart: "09:00", defaultEnd: "18:00",
    graceMinutes: 10, blockMinutes: 30, ratePerBlock: 100, chargeEarly: true,
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.settings.enabled, true);
});

test("children list is the active daycare children, with their own hours where set", async () => {
  const r = await call("admin", "PUT", "/api/extra-hours/children/D2", { start: "08:00", end: "14:00" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call("admin", "PUT", "/api/extra-hours/children/X1", { start: "08:00", end: "14:00" })).status, 404, "another school's child");
  const list = await call("admin", "GET", "/api/extra-hours/children");
  assert.deepEqual(list.body.children.map(c => [c.studentId, c.start, c.end, c.custom]),
    [["D1", "09:00", "18:00", false], ["D2", "08:00", "14:00", true]]);
});

// ── Scanning ─────────────────────────────────────────────────────────────────

test("a day's check-outs become pending charges for daycare children only", async () => {
  seedAtt(DAY1, "D1", "Aarav Sharma", "Daycare", "09:00", "18:45");  // 45 → ₹200
  seedAtt(DAY1, "D2", "Diya Rao",     "Daycare", "08:00", "14:05");  // own hours, inside grace
  seedAtt(DAY1, "N1", "Kabir Iyer",   "Nursery", "08:00", "19:00");  // not daycare
  const r = await svc.scanDay(S, DAY1);
  assert.deepEqual(r.created.map(c => [c.studentId, c.extraMinutes, c.computedAmount, c.status]), [["D1", 45, 200, "pending"]]);
  assert.equal(r.created[0].familyId, "F1");

  const again = await svc.scanDay(S, DAY1);
  assert.equal(again.created.length, 0, "a re-scan never adds a second charge");
  assert.equal((await svc.listCharges(S)).length, 1);
});

test("a child still inside is left until check-out; the check-out hook prices them and pushes once", async () => {
  seedAtt(DAY2, "D1", "Aarav Sharma", "Daycare", "08:20", null);
  assert.equal((await svc.scanDay(S, DAY2)).created.length, 0);
  pushes.length = 0;
  // The hook reads attendance; land the check-out first as checkOut() does.
  await fake.collection("attendance").doc(`ATT-${DAY2}-D1`).update({ checkOutAt: at(DAY2, "18:00") });
  svc.onCheckOut({ studentId: "D1", date: DAY2, schoolId: S });
  await settle(); await settle();
  const day2 = (await svc.listCharges(S, { from: DAY2, to: DAY2 }));
  assert.equal(day2.length, 1);
  assert.equal(day2[0].earlyMinutes, 40);
  assert.equal(day2[0].computedAmount, 100, "40 early - 10 grace = 30 → 1 block");
  assert.equal(pushes.filter(p => p.type === "daycare_extra_hours").length, 1, "one push per new charge");
  assert.equal(pushes[0].studentId, "D1");
});

// ── Review ───────────────────────────────────────────────────────────────────

const idOf = (date, sid) => `${S}_${date}_${sid}`;

test("review: approve (lower with a reason), waive with a reason, reopen; roles enforced", async () => {
  const id1 = idOf(DAY1, "D1"), id2 = idOf(DAY2, "D1");
  assert.equal((await call("viewer", "POST", `/api/extra-hours/charges/${id1}/approve`, {})).status, 403);
  assert.equal((await call("other", "POST", `/api/extra-hours/charges/${id1}/approve`, {})).status, 404, "another school");

  assert.equal((await call("admin", "POST", `/api/extra-hours/charges/${id1}/approve`, { amount: 500 })).status, 400, "never above computed");
  assert.equal((await call("admin", "POST", `/api/extra-hours/charges/${id1}/approve`, { amount: 150 })).status, 400, "a change needs a reason");
  const ok = await call("admin", "POST", `/api/extra-hours/charges/${id1}/approve`, { amount: 150, note: "Traffic jam, half off" });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.charge.status, ok.body.charge.amount], ["approved", 150]);

  assert.equal((await call("admin", "POST", `/api/extra-hours/charges/${id2}/waive`, {})).status, 400);
  const w = await call("admin", "POST", `/api/extra-hours/charges/${id2}/waive`, { note: "First time" });
  assert.equal(w.body.charge.status, "waived");

  // A reviewed charge is not recomputed by a re-scan.
  await svc.scanDay(S, DAY2);
  assert.equal((await svc.listCharges(S, { from: DAY2, to: DAY2 }))[0].status, "waived");

  const re = await call("admin", "POST", `/api/extra-hours/charges/${id2}/reopen`);
  assert.equal(re.body.charge.status, "pending");
  const many = await call("admin", "POST", "/api/extra-hours/charges/approve-many", { ids: [id2, id1] });
  assert.deepEqual(many.body, { approved: 1, skipped: [id1] });

  const list = await call("admin", "GET", "/api/extra-hours/charges");
  assert.deepEqual(list.body.summary.approved, { count: 2, amount: 250 });
  const csv = await call("admin", "GET", "/api/extra-hours/charges/export");
  assert.equal(csv.status, 200);
  assert.match(String(csv.body), /Aarav Sharma/);
  assert.equal((await call("viewer", "GET", "/api/extra-hours/charges/export")).status, 403);
});

// ── Billing ──────────────────────────────────────────────────────────────────

test("approved charges ride on the next invoice as one undiscounted line, and come back on void", async () => {
  await billing.createPlan({ name: "Daycare monthly", feeType: "daycare", amount: 6000, cadence: "monthly", classes: ["Daycare"], effectiveFrom: "2026-01-01" }, CTX);
  const period = periodOf();

  const dry = await billing.generateForPeriod({ ...CTX, period, dryRun: true });
  const d1 = dry.planned.find(p => p.studentId === "D1");
  assert.ok(d1, JSON.stringify(dry));
  const xh = d1.lines.find(l => /Extra daycare hours/.test(l.label));
  assert.ok(xh, "the dry run shows the extra-hours line");
  assert.equal(xh.amount, 250);
  assert.match(xh.label, /2 days/);
  assert.equal(dry.planned.find(p => p.studentId === "D2").lines.length, 1, "no charges, no line");
  assert.equal((await svc.listCharges(S, { status: "approved" })).length, 2, "a dry run bills nothing");

  const run = await billing.generateForPeriod({ ...CTX, period });
  const inv = run.created.find(c => c.studentId === "D1");
  assert.equal(inv.totalAmount, 6250);
  const billed = await svc.listCharges(S, { status: "billed" });
  assert.equal(billed.length, 2);
  assert.ok(billed.every(c => c.invoiceId === inv.invoiceId && c.invoiceNumber === inv.invoiceNumber));

  const blocked = await call("admin", "POST", `/api/extra-hours/charges/${idOf(DAY1, "D1")}/waive`, { note: "x" });
  assert.equal(blocked.status, 400, "a billed charge is changed by voiding its invoice");

  await billing.voidInvoice(inv.invoiceId, "Raised in error", CTX);
  const back = await svc.listCharges(S, { status: "approved" });
  assert.equal(back.length, 2, "voiding returns them for the next bill");
  assert.ok(back.every(c => !c.invoiceId));

  const again = await billing.generateForPeriod({ ...CTX, period });
  assert.equal(again.created.find(c => c.studentId === "D1").totalAmount, 6250, "re-raised with the charges again");
  assert.equal((await svc.listCharges(S, { status: "billed" })).length, 2);
});

test("today's extra time waits for the next bill", async () => {
  const t = today();
  fake.seed("extraHoursCharges", idOf(t, "D2"), {
    chargeId: idOf(t, "D2"), schoolId: S, date: t, studentId: "D2", studentName: "Diya Rao",
    status: "approved", amount: 100, computedAmount: 100, extraMinutes: 30,
  });
  const lines = await svc.unbilledLines(S, { before: t });
  assert.equal(lines.has("D2"), false);
});

// ── Parents ──────────────────────────────────────────────────────────────────

test("parents see only their own child's log", async () => {
  const mine = await call("parent", "GET", "/api/parent/extra-hours?studentId=D1");
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.enabled, true);
  assert.deepEqual(mine.body.hours, { mode: "timing", start: "09:00", end: "18:00", minutes: 540 });
  assert.deepEqual(mine.body.charges.map(c => [c.date, c.status, c.amount]).sort(),
    [[DAY1, "billed", 150], [DAY2, "billed", 100]]);
  assert.equal((await call("parent", "GET", "/api/parent/extra-hours?studentId=D2")).status, 404);
  assert.equal((await call("parent2", "GET", "/api/parent/extra-hours?studentId=D1")).status, 404);
});

test("a charge waived while invoices are being raised is not billed", async () => {
  const day = "2026-12-04";
  fake.seed("students", "R1", { studentId: "R1", studentName: "Riya Sen", schoolId: S, class: "Daycare", status: "Active" });
  fake.seed("extraHoursCharges", idOf(day, "R1"), {
    chargeId: idOf(day, "R1"), schoolId: S, date: day, studentId: "R1", studentName: "Riya Sen",
    status: "approved", amount: 200, computedAmount: 200, extraMinutes: 60,
  });
  // The waive lands after the run has worked its lines out, before R1's bill.
  const real = svc.assertUnbilledInTx;
  let once = true;
  svc.assertUnbilledInTx = async (tx, ids, amount) => {
    if (once && ids.includes(idOf(day, "R1"))) { once = false; await svc.review(S, idOf(day, "R1"), "waive", { note: "Called ahead" }); }
    return real(tx, ids, amount);
  };
  try {
    const run = await billing.generateForPeriod({ ...CTX, period: periodOf() });
    assert.equal(once, false, "the waive really happened mid-run");
    assert.equal(run.created.find(c => c.studentId === "R1").totalAmount, 6000, "the monthly fee only");
    assert.equal((await svc.listCharges(S, { studentId: "R1" }))[0].status, "waived");
  } finally { svc.assertUnbilledInTx = real; }
});

test("marking a child absent afterwards clears an unreviewed charge", async () => {
  const day = "2026-12-05";
  seedAtt(day, "D2", "Diya Rao", "Daycare", "09:00", "20:00");
  assert.equal((await svc.scanDay(S, day)).created.length, 1);
  seedAtt(day, "D2", "Diya Rao", "Daycare", null, null, { status: "Absent" });
  assert.equal((await svc.scanDay(S, day)).cleared, 1);
  assert.equal((await svc.listCharges(S, { studentId: "D2", from: day, to: day })).length, 0);
});

test("a class can have its own hours; a child's own hours still win", async () => {
  const before = await svc.getSettings(S);
  await svc.saveSettings(S, { classHours: [{ class: "Daycare", start: "07:30", end: "13:30" }] });
  const kids = await svc.listChildren(S);
  const r1 = kids.find(k => k.studentId === "R1");
  assert.deepEqual([r1.start, r1.end], ["07:30", "13:30"]);
  for (const k of kids.filter(x => x.custom)) assert.notDeepEqual([k.start, k.end], ["07:30", "13:30"]);
  await assert.rejects(svc.saveSettings(S, { classHours: [{ class: "Daycare", start: "14:00", end: "08:00" }] }), /after the start/);
  await svc.saveSettings(S, { classHours: before.classHours });
});

test("total hours: only the length of the day counts, whenever the child arrives", () => {
  const settings = { graceMinutes: 10, blockMinutes: 30, ratePerBlock: 100, chargeEarly: true };
  const c = (inTime, outTime) => svc.computeCharge({ inTime, outTime, mode: "total", minutes: 540, settings });
  assert.equal(c("07:30", "16:30").amount, 0, "an early day of nine hours");
  assert.equal(c("10:30", "19:30").amount, 0, "a late day of nine hours");
  assert.equal(c("09:00", "18:10").amount, 0, "inside grace");
  const over = c("08:00", "17:45");
  assert.deepEqual([over.extraMinutes, over.earlyMinutes, over.lateMinutes, over.amount], [45, 0, 0, 200]);
  assert.equal(c("09:00", "12:00").extraMinutes, 0, "a short day is not negative");
});

test("total hours can be the default, a class's or one child's, and reach the charge, CSV and parent", async () => {
  const day = "2026-12-07";
  const before = await svc.getSettings(S);
  const of = async id => { const k = (await svc.listChildren(S)).find(x => x.studentId === id); return [k.mode, k.start, k.end, k.minutes, k.custom]; };

  let r = await call("admin", "PUT", "/api/extra-hours/settings", { defaultMode: "total", defaultMinutes: 480 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await of("R1"), ["total", "", "", 480, false]);
  await svc.saveSettings(S, { classHours: [{ class: "Daycare", mode: "total", minutes: 600 }] });
  assert.deepEqual(await of("R1"), ["total", "", "", 600, false], "the class wins over the default");
  r = await call("admin", "PUT", "/api/extra-hours/children/R1", { mode: "total", minutes: 270 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await of("R1"), ["total", "", "", 270, true], "the child wins over the class");
  assert.equal((await of("D2"))[0], "timing", "hours saved as timing stay timing");

  for (const bad of [{ mode: "total", minutes: 0 }, { mode: "total" }, { mode: "total", minutes: 1500 }, { mode: "weekly", minutes: 60 }]) {
    assert.equal((await call("admin", "PUT", "/api/extra-hours/children/R1", bad)).status, 400, JSON.stringify(bad));
  }
  await assert.rejects(svc.saveSettings(S, { defaultMode: "total", defaultMinutes: 5 }), /half an hour/);

  seedAtt(day, "R1", "Riya Sen", "Daycare", "11:00", "16:15");   // 5 h 15 against 4 h 30: 45 → ₹200
  const made = (await svc.scanDay(S, day)).created.find(c => c.studentId === "R1");
  assert.deepEqual([made.hoursMode, made.scheduledMinutes, made.extraMinutes, made.computedAmount], ["total", 270, 45, 200]);
  const csv = await call("admin", "GET", `/api/extra-hours/charges/export?from=${day}&to=${day}`);
  assert.match(String(csv.body), /Total hours/);
  assert.match(String(csv.body), /4\.5/);
  assert.deepEqual((await svc.parentView(S, "R1", { className: "Daycare" })).hours, { mode: "total", start: "", end: "", minutes: 270 });

  await svc.setChildHours(S, "R1", { reset: true });
  await svc.saveSettings(S, { defaultMode: before.defaultMode, classHours: before.classHours });
  assert.deepEqual(await of("R1"), ["timing", "09:00", "18:00", 540, false]);
});

test("a child outside the rule's classes has no daycare hours on the parent page", async () => {
  assert.equal((await svc.parentView(S, "N1", { className: "Nursery" })).enabled, false);
  assert.equal((await svc.parentView(S, "D1", { className: "daycare" })).enabled, true);
});

test("switched off: nothing is scanned", async () => {
  await svc.saveSettings(S, { enabled: false });
  seedAtt("2026-12-03", "D1", "Aarav Sharma", "Daycare", "07:00", "20:00");
  const r = await svc.scanDay(S, "2026-12-03");
  assert.equal(r.skipped, "disabled");
  assert.equal(r.created.length, 0);
});
