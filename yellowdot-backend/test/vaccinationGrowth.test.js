/**
 * vaccinationGrowth.test.js — Vaccination & growth (module 51)
 *
 * The IAP schedule and due dates from date of birth; a parent reports a dose
 * and the school verifies or sends it back; optional doses can be skipped;
 * height and weight against the WHO tables, with a staff-only flag; the
 * school's schedule switches; daily reminders sent once per dose and kind;
 * the Report Center section. Everything school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller.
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

const PAGE = ["vaccination-growth"];
const ADMIN_M   = { vaccination_growth: { view: true, create: true, edit: true, delete: true, mark: true, approve: true, export: true } };
const TEACHER_M = { vaccination_growth: { view: true, mark: true } };

const CALLERS = {
  owner:   { userId: "o1", name: "Omar",  role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: ADMIN_M },
  teacher: { userId: "t1", name: "Tara",  role: "teacher",      schoolId: "S1", permissions: PAGE, roleMatrix: TEACHER_M },
  noPage:  { userId: "a1", name: "Ana",   role: "accountant",   schoolId: "S1", permissions: ["billing"], roleMatrix: {} },
  other:   { userId: "x1", name: "Xavier", role: "center_owner", schoolId: "S2", permissions: PAGE, roleMatrix: ADMIN_M },
  parent:  { userId: "p1", name: "Pam",   role: "parent",       schoolId: "S1" },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

const PARENTS = { p1: { uid: "p1", schoolId: "S1", name: "Pam", studentIds: ["k1"] } };
const realParent = require("../services/parentProfileService");
stub("services/parentProfileService.js", { ...realParent, getOrCreateParent: async u => PARENTS[u.userId] || null });

// Parent alerts: captured, never sent.
const pushes = [];
const realNotif = require("../services/notificationService");
stub("services/notificationService.js", {
  ...realNotif,
  fireForStudent: async (studentId, schoolId, payload) => { pushes.push({ studentId, schoolId, payload }); return []; },
  notifyAsync: fn => { Promise.resolve().then(fn).catch(() => {}); },
});

const { schoolToday } = require("../utils/schoolDate");
const sched = require("../services/vaccineSchedule");
const who = require("../services/whoGrowth");
const TODAY = schoolToday();
const DOB_K1 = sched.addMonths(TODAY, -20);       // 20 months old: the 15–18 month doses are overdue

fake.seed("classes", "c1", { name: "Playgroup", schoolId: "S1", status: "Active" });
fake.seed("students", "k1", { studentId: "k1", studentName: "Kiara", class: "Playgroup", classId: "c1", schoolId: "S1", gender: "Female",
  dob: DOB_K1.split("-").reverse().join("-") });   // stored day first, as older records are
fake.seed("students", "k2", { studentId: "k2", studentName: "Kabir", class: "Playgroup", classId: "c1", schoolId: "S1", gender: "Male", dob: sched.addMonths(TODAY, -30) });
fake.seed("students", "k9", { studentId: "k9", studentName: "Elsewhere", class: "X", schoolId: "S2", gender: "Male", dob: sched.addMonths(TODAY, -30) });

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(require("../routes/vaccinationRoutes"));
app.use(require("../routes/parentRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(whoAmI, method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { "x-test-user": whoAmI, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, body: type.includes("json") ? await res.json() : await res.text() };
}

const doseOf = (health, code) => health.vaccines.find(v => v.code === code);

// ── Pure rules ─────────────────────────────────────────────────────────

test("WHO tables give the published medians and percentile lines", () => {
  // WHO Child Growth Standards: boys 12 months weight median 9.6 kg, girls 24 months height median 85.7 cm.
  assert.equal(Math.round(who.valueAtZ("weight", "boys", 12, 0) * 10) / 10, 9.6);
  assert.equal(Math.round(who.valueAtZ("height", "girls", 24, 0) * 10) / 10, 85.7);
  // Boys 12 months: -2 SD is 7.7 kg in WHO's z-score table.
  assert.equal(Math.round(who.valueAtZ("weight", "boys", 12, -2) * 10) / 10, 7.7);
  assert.equal(Math.round(who.percentile("weight", "boys", 12, who.valueAtZ("weight", "boys", 12, 0))), 50);
  assert.ok(who.percentile("weight", "boys", 12, 7.0) < 3);
  assert.equal(who.sexOf("F"), "girls");
  assert.equal(who.sexOf(""), null);
  assert.equal(who.bmi(100, 16), 16);
  const lines = who.bands("weight", "girls", 6);
  assert.equal(lines.length, 7);
  assert.ok(lines[6].p3 < lines[6].p50 && lines[6].p50 < lines[6].p97);
});

test("due dates follow the IAP ages; dates of birth in either order are read", () => {
  const dob = "2025-01-31";
  const s = sched.effectiveSchedule({});
  const dtp1 = s.find(d => d.code === "dtp1");
  const mmr1 = s.find(d => d.code === "mmr1");
  assert.equal(sched.dueDateOf(dtp1, dob), "2025-03-14", "6 weeks");
  assert.equal(sched.dueDateOf(mmr1, dob), "2025-10-31", "9 months");
  assert.equal(sched.addMonths("2025-01-31", 1), "2025-02-28", "no 31 February");
  assert.equal(sched.normaliseDob("31-01-2025"), "2025-01-31");
  assert.equal(sched.normaliseDob("31/02/2025"), "");
  assert.equal(sched.doseStatus(mmr1, dob, null, "2025-10-25").status, "due", "within a week before");
  assert.equal(sched.doseStatus(mmr1, dob, null, "2025-10-01").status, "upcoming");
  assert.equal(sched.doseStatus(mmr1, dob, null, "2025-12-15").status, "overdue");
  assert.equal(sched.doseStatus(mmr1, dob, { status: "rejected" }, "2025-12-15").status, "overdue", "a returned record does not count");
  const off = sched.effectiveSchedule({ off: ["rota1"], custom: [{ code: "c_jev1", name: "JE 1", atMonths: 9 }] });
  assert.ok(!off.find(d => d.code === "rota1"));
  assert.equal(off.findIndex(d => d.code === "c_jev1") > off.findIndex(d => d.code === "opv1"), true, "kept in age order");
});

// ── Access ─────────────────────────────────────────────────────────────

test("only staff with the page get in; another school's child is not found", async () => {
  assert.equal((await call("noPage", "GET", "/api/vaccination/overview")).status, 403);
  assert.equal((await call("parent", "GET", "/api/vaccination/overview")).status, 403);
  assert.equal((await call("other", "GET", "/api/vaccination/children/k1")).status, 404);
  assert.equal((await call("owner", "GET", "/api/vaccination/children/k9")).status, 404);
  const m = await call("teacher", "GET", "/api/vaccination/meta");
  assert.equal(m.status, 200);
  assert.deepEqual(m.body.can, { mark: true, approve: false, edit: false, delete: false, export: false });
});

// ── Parent reports, school verifies ─────────────────────────────────────

test("parent sees the child's doses; overdue doses show and no growth flag is sent", async () => {
  const r = await call("parent", "GET", "/api/parent/health?studentId=k1");
  assert.equal(r.status, 200);
  assert.equal(r.body.child.dob, DOB_K1, "day-first date of birth read");
  assert.equal(doseOf(r.body, "mmr2").status, "overdue");
  assert.equal(doseOf(r.body, "flu3").status, "upcoming");
  assert.ok(r.body.counts.overdue > 0);
  assert.equal((await call("parent", "GET", "/api/parent/health?studentId=k2")).status, 404, "not their child");
});

test("a parent's report waits for the school; verified, it cannot be taken back", async () => {
  const bad = await call("parent", "POST", "/api/parent/health/doses", { studentId: "k1", code: "mmr2", givenOn: sched.addDays(TODAY, 1) });
  assert.equal(bad.status, 400, "no future dates");
  const r = await call("parent", "POST", "/api/parent/health/doses",
    { studentId: "k1", code: "mmr2", givenOn: sched.addDays(TODAY, -100), photo: "data:image/jpeg;base64,AAAA" });
  assert.equal(r.status, 201);
  assert.equal(r.body.record.status, "reported");
  assert.equal(r.body.record.hasPhoto, true);

  const pending = await call("owner", "GET", "/api/vaccination/pending");
  const rec = pending.body.records.find(x => x.code === "mmr2");
  assert.ok(rec);
  assert.equal((await call("owner", "GET", `/api/vaccination/records/${rec.id}/photo`)).body.photo, "data:image/jpeg;base64,AAAA");
  assert.equal((await call("teacher", "POST", `/api/vaccination/records/${rec.id}/verify`)).status, 403, "teachers cannot verify");
  const v = await call("owner", "POST", `/api/vaccination/records/${rec.id}/verify`);
  assert.equal(v.status, 200);
  assert.equal(v.body.record.status, "verified");

  assert.equal((await call("parent", "DELETE", "/api/parent/health/doses/mmr2?studentId=k1")).status, 409);
  assert.equal((await call("parent", "POST", "/api/parent/health/doses", { studentId: "k1", code: "mmr2", givenOn: TODAY })).status, 409);
  const h = await call("parent", "GET", "/api/parent/health?studentId=k1");
  assert.equal(doseOf(h.body, "mmr2").status, "verified");
});

test("sent back, the parent is told why and may report again", async () => {
  await call("parent", "POST", "/api/parent/health/doses", { studentId: "k1", code: "dtpb1", givenOn: sched.addDays(TODAY, -60) });
  const noReason = await call("owner", "POST", "/api/vaccination/records/k1__dtpb1/reject", {});
  assert.equal(noReason.status, 400);
  pushes.length = 0;
  const r = await call("owner", "POST", "/api/vaccination/records/k1__dtpb1/reject", { reason: "Card shows DTP 3 only" });
  assert.equal(r.body.record.status, "rejected");
  await new Promise(res => setTimeout(res, 20));
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].payload.type, "vaccine_record_returned");
  const h = await call("parent", "GET", "/api/parent/health?studentId=k1");
  const row = doseOf(h.body, "dtpb1");
  assert.equal(row.status, "overdue", "counts as not recorded again");
  assert.equal(row.record.rejectReason, "Card shows DTP 3 only");
  const again = await call("parent", "POST", "/api/parent/health/doses", { studentId: "k1", code: "dtpb1", givenOn: sched.addDays(TODAY, -55) });
  assert.equal(again.body.record.status, "reported");
  assert.equal((await call("parent", "DELETE", "/api/parent/health/doses/dtpb1?studentId=k1")).status, 200, "own report withdrawn");
});

test("only optional doses can be skipped, and skipping stops them counting as due", async () => {
  assert.equal((await call("parent", "POST", "/api/parent/health/doses/mmr1/skip", { studentId: "k1" })).body.code, "NOT_OPTIONAL");
  const r = await call("parent", "POST", "/api/parent/health/doses/var1/skip", { studentId: "k1", reason: "Had chickenpox" });
  assert.equal(r.status, 200);
  const h = await call("parent", "GET", "/api/parent/health?studentId=k1");
  assert.equal(doseOf(h.body, "var1").status, "declined");
});

test("a teacher's record waits for verification; an admin's is verified at once", async () => {
  const t = await call("teacher", "POST", "/api/vaccination/children/k2/doses", { code: "mmr1", givenOn: sched.addDays(TODAY, -200) });
  assert.equal(t.status, 201);
  assert.equal(t.body.record.status, "reported");
  const o = await call("owner", "POST", "/api/vaccination/children/k2/doses", { code: "mmr2", givenOn: sched.addDays(TODAY, -100) });
  assert.equal(o.body.record.status, "verified");
  assert.equal((await call("owner", "POST", "/api/vaccination/children/k2/doses", { code: "nope", givenOn: TODAY })).status, 404);
  assert.equal((await call("teacher", "DELETE", "/api/vaccination/records/k2__mmr1")).status, 403);
  assert.equal((await call("owner", "DELETE", "/api/vaccination/records/k2__mmr1")).status, 200);
});

// ── Growth ─────────────────────────────────────────────────────────────

test("measurements: range checks, WHO percentiles and a staff-only flag", async () => {
  const bad = await call("teacher", "POST", "/api/vaccination/growth", { date: TODAY, entries: [{ studentId: "k1", heightCm: 250 }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Kiara/);
  const other = await call("teacher", "POST", "/api/vaccination/growth", { date: TODAY, entries: [{ studentId: "k9", weightKg: 12 }] });
  assert.equal(other.status, 404);

  // Kiara at 20 months: 7.5 kg is far below the 3rd percentile; Kabir at 30 months near the median.
  const r = await call("teacher", "POST", "/api/vaccination/growth", { date: TODAY, entries: [
    { studentId: "k1", heightCm: 82, weightKg: 7.5 },
    { studentId: "k2", heightCm: 91.9, weightKg: 13.3 },
    { studentId: "k2-missing", heightCm: "", weightKg: "" },
  ] });
  assert.equal(r.status, 201);
  assert.equal(r.body.saved.length, 2, "an empty row is skipped");
  const k1 = r.body.saved.find(m => m.studentId === "k1");
  assert.equal(k1.flag, "low");
  assert.equal(k1.bmi, 11.2);
  assert.equal(r.body.saved.find(m => m.studentId === "k2").flag, "");

  // Entering the class again that day corrects the same entry.
  await call("teacher", "POST", "/api/vaccination/growth", { date: TODAY, entries: [{ studentId: "k2", heightCm: 92, weightKg: 13.4 }] });
  const sheet = await call("teacher", "GET", `/api/vaccination/growth/sheet?classId=c1&date=${TODAY}`);
  assert.equal(sheet.status, 200);
  assert.equal(sheet.body.rows.find(x => x.studentId === "k2").current.weightKg, 13.4);

  const staff = await call("owner", "GET", "/api/vaccination/children/k1");
  assert.equal(staff.body.growth.points.at(-1).flag, "low");
  assert.ok(staff.body.growth.bands.weight.length > 20);

  const parent = await call("parent", "GET", "/api/parent/health?studentId=k1");
  const p = parent.body.growth.points.at(-1);
  assert.equal(p.weightKg, 7.5);
  assert.equal("flag" in p, false, "parents never see the flag");
  assert.equal("weightPercentile" in p, false);
  assert.ok(parent.body.growth.bands.height.length > 20);

  const ov = await call("owner", "GET", "/api/vaccination/overview?classId=c1");
  assert.equal(ov.body.children.find(c => c.studentId === "k1").lastGrowth.flag, "low");
  assert.equal((await call("teacher", "DELETE", `/api/vaccination/growth/k2__${TODAY}`)).status, 403);
});

// ── Schedule ───────────────────────────────────────────────────────────

test("the school switches IAP doses off and adds its own", async () => {
  assert.equal((await call("teacher", "PUT", "/api/vaccination/schedule", { off: ["flu1"] })).status, 403);
  const bad = await call("owner", "PUT", "/api/vaccination/schedule", { custom: [{ name: "JE", atMonths: 9.5 }] });
  assert.equal(bad.status, 400);
  const r = await call("owner", "PUT", "/api/vaccination/schedule",
    { off: ["flu1", "flu2", "unknown"], custom: [{ name: "Japanese Encephalitis 1", atMonths: 9 }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.off, ["flu1", "flu2"]);
  const code = r.body.custom[0].code;
  assert.match(code, /^c_/);
  const s = await call("owner", "GET", "/api/vaccination/schedule");
  assert.equal(s.body.iap.find(d => d.code === "flu1").on, false);
  const h = await call("parent", "GET", "/api/parent/health?studentId=k1");
  assert.equal(doseOf(h.body, "flu1"), undefined);
  assert.equal(doseOf(h.body, code).name, "Japanese Encephalitis 1");
  // Saving again keeps the code, so records against it stay attached.
  const again = await call("owner", "PUT", "/api/vaccination/schedule", { off: [], custom: r.body.custom });
  assert.equal(again.body.custom[0].code, code);
  await call("owner", "PUT", "/api/vaccination/schedule", { off: [], custom: [] });
});

// ── Reminders ─────────────────────────────────────────────────────────

test("reminders: soon, due, then weekly while overdue; never for long-past doses", () => {
  const rem = require("../services/vaccineReminders");
  const due = "2026-06-15";
  assert.equal(rem.kindFor(due, "2026-06-07"), null, "8 days before");
  assert.equal(rem.kindFor(due, "2026-06-08"), "soon");
  assert.equal(rem.kindFor(due, "2026-06-15"), "due");
  assert.equal(rem.kindFor(due, "2026-07-13"), "due", "still in the due window");
  assert.equal(rem.kindFor(due, "2026-07-14"), "overdue_0");
  assert.equal(rem.kindFor(due, "2026-07-21"), "overdue_1");
  assert.equal(rem.kindFor(due, "2027-06-15"), null, "a year late is left to the overdue list");
});

test("a pass sends one alert per child and kind, and never twice", async () => {
  const rem = require("../services/vaccineReminders");
  // A child whose 9-month doses fall due in three days, and nothing else recorded is recent enough.
  fake.seed("students", "k3", { studentId: "k3", studentName: "Tia", schoolId: "S1", gender: "Female",
    dob: sched.addDays(sched.addMonths(TODAY, -9), 3) });
  const sent = [];
  const send = async (kid, schoolId, group, doses) => { sent.push({ kid: kid.studentId, group, codes: doses.map(d => d.code) }); };
  rem._reset();
  const first = await rem.runOnce({ send, force: true });
  const tia = first.filter(x => x.studentId === "k3" && x.group === "soon");
  assert.equal(tia.length, 1, "MMR 1 and OPV 2 in one alert");
  assert.deepEqual(tia[0].codes.sort(), ["mmr1", "opv2"]);
  // Kiara's verified, skipped and reported doses are never pushed.
  const kiara = sent.filter(x => x.kid === "k1").flatMap(x => x.codes);
  assert.ok(!kiara.includes("mmr2") && !kiara.includes("var1"));
  rem._reset();
  const second = await rem.runOnce({ send, force: true });
  assert.equal(second.length, 0, "claimed: a restart sends nothing again");
});

// ── Report Center ─────────────────────────────────────────────────────

test("Report Center lists overdue doses, reports to verify and growth flags", async () => {
  const rc = require("../services/reportCenterService");
  await call("parent", "POST", "/api/parent/health/doses", { studentId: "k1", code: "hepa2", givenOn: sched.addDays(TODAY, -40) });
  const r = await rc.vaccination("S1");
  assert.ok(r.overdue.some(x => x.child === "Kiara"));
  assert.ok(r.toVerify.some(x => x.vaccine === "Hepatitis A 2" && x.className === "Playgroup"));
  assert.equal(r.flags.length, 1);
  assert.equal(r.flags[0].flag, "Below 3rd");
  assert.equal(r.totals.flagged, 1);
  const csv = rc.toCsv(rc.TABLES.vaccination.overdue.pick(r), rc.TABLES.vaccination.overdue.cols);
  assert.match(csv, /Child,Class,Vaccine,Due date/);
  const s2 = await rc.vaccination("S2");
  // Elsewhere has no card entered: nothing counts as overdue, it shows as no card.
  assert.equal(s2.overdue.length, 0, "school-scoped, and no card means nothing overdue");
  assert.equal(s2.totals.noCard, 1);
});

// ── Card not entered, whole cards, asking parents ─────────────────────

test("a child with no card shows as card not entered, not overdue; no overdue pushes", async () => {
  fake.seed("students", "k4", { studentId: "k4", studentName: "Neel", class: "Playgroup", classId: "c1", schoolId: "S1", gender: "Male",
    dob: sched.addMonths(TODAY, -40) });
  const { status, body } = await call("owner", "GET", "/api/vaccination/overview");
  assert.equal(status, 200);
  const neel = body.children.find(k => k.studentId === "k4");
  assert.equal(neel.cardEntered, false);
  assert.deepEqual(neel.overdue, []);
  assert.deepEqual(neel.dueNow, []);
  const kiara = body.children.find(k => k.studentId === "k1");
  assert.equal(kiara.cardEntered, true);
  assert.ok(kiara.overdue.length > 0, "a child with a card still shows real overdue doses");

  const rem = require("../services/vaccineReminders");
  const sent = [];
  rem._reset();
  await rem.runOnce({ send: async (kid, _s, group) => { sent.push({ kid: kid.studentId, group }); }, force: true });
  assert.ok(!sent.some(x => x.kid === "k4" && x.group === "overdue"), "no overdue push before the card is entered");
});

test("staff enter a whole card: every date checked first; admin's verified, teacher's reported", async () => {
  const doses = [{ code: "bcg", givenOn: sched.addMonths(TODAY, -40) }, { code: "opv0", givenOn: sched.addMonths(TODAY, -40) }];
  const bad = await call("owner", "POST", "/api/vaccination/children/k4/card", { doses: [...doses, { code: "hepb1", givenOn: sched.addDays(TODAY, 3) }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Hepatitis B 1/);
  let h = await call("owner", "GET", "/api/vaccination/children/k4");
  assert.equal(h.body.cardEntered, false, "a bad date saves nothing");

  const ok = await call("teacher", "POST", "/api/vaccination/children/k4/card", { doses });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.saved, 2);
  h = await call("owner", "GET", "/api/vaccination/children/k4");
  assert.equal(h.body.cardEntered, true);
  assert.equal(h.body.vaccines.find(v => v.code === "bcg").status, "reported");

  const all = await call("teacher", "POST", "/api/vaccination/children/k4/verify-all");
  assert.equal(all.status, 403, "a teacher cannot verify");
  const v = await call("owner", "POST", "/api/vaccination/children/k4/verify-all");
  assert.equal(v.body.verified, 2);
  const again = await call("owner", "POST", "/api/vaccination/children/k4/card", { doses: [...doses, { code: "hepb1", givenOn: sched.addMonths(TODAY, -40) }] });
  assert.equal(again.body.saved, 1);
  assert.equal(again.body.skipped, 2, "verified doses are left alone");
  h = await call("owner", "GET", "/api/vaccination/children/k4");
  assert.equal(h.body.vaccines.find(v => v.code === "hepb1").status, "verified");
  // Optional doses left off the card are recorded as not given; a required one stays due.
  const skip = await call("owner", "POST", "/api/vaccination/children/k4/card", { doses: [], skipped: ["tcv", "hib1"] });
  assert.equal(skip.status, 201);
  assert.equal(skip.body.notGiven, 1);
  h = await call("owner", "GET", "/api/vaccination/children/k4");
  assert.equal(h.body.vaccines.find(v => v.code === "tcv").status, "declined");
  assert.notEqual(h.body.vaccines.find(v => v.code === "hib1").status, "declined");
  const other = await call("other", "POST", "/api/vaccination/children/k4/card", { doses });
  assert.equal(other.status, 404);
});

test("a parent adds a whole card; it waits for the school", async () => {
  const r = await call("parent", "POST", "/api/parent/health/card", { studentId: "k1", doses: [{ code: "pcvb", givenOn: sched.addMonths(TODAY, -7) }] });
  assert.equal(r.status, 201);
  const h = await call("parent", "GET", "/api/parent/health?studentId=k1");
  assert.equal(h.body.vaccines.find(v => v.code === "pcvb").status, "reported");
  const nope = await call("parent", "POST", "/api/parent/health/card", { studentId: "k2", doses: [{ code: "bcg", givenOn: TODAY }] });
  assert.equal(nope.status, 404, "only their own child");
});

test("asking parents pushes only children with no card, once a day", async () => {
  fake.seed("students", "k5", { studentId: "k5", studentName: "Rhea", class: "Playgroup", classId: "c1", schoolId: "S1", gender: "Female",
    dob: sched.addMonths(TODAY, -30) });
  pushes.length = 0;
  const t = await call("teacher", "POST", "/api/vaccination/ask-parents", {});
  assert.equal(t.status, 403);
  const r = await call("owner", "POST", "/api/vaccination/ask-parents", {});
  assert.equal(r.status, 200);
  await new Promise(res => setTimeout(res, 20));
  const asked = pushes.filter(p => p.payload.type === "vaccine_card_request").map(p => p.studentId);
  assert.ok(asked.includes("k5"), "Rhea has no card");
  assert.ok(!asked.includes("k1") && !asked.includes("k4"), "children with a card are not asked");
  assert.ok(!asked.includes("k9"), "school-scoped");
  const again = await call("owner", "POST", "/api/vaccination/ask-parents", {});
  assert.equal(again.body.sent, 0);
  assert.ok(again.body.already >= 1);
});
