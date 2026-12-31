/**
 * medicationService.test.js — Medication Log
 *
 * The rules that keep a child safe: a parent's consent is required, a dose
 * can be recorded only once, only scheduled doses can be recorded, a skip
 * needs a reason, a stopped request is no longer due, and one school never
 * sees another's.
 */

const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const svc = require("../services/medicationService");

const TODAY   = "2026-12-19";
const STUDENT = { studentId: "YD001", studentName: "Aarav", class: "Playgroup", schoolId: "school-a", centerId: "c1" };
const PARENT  = { userId: "parent-1", name: "Meera" };
const TEACHER = { userId: "teacher-1", name: "Priya" };
const BASE    = { medicineName: "Paracetamol", dosage: "5 ml", times: ["14:00", "11:00"], startDate: TODAY, endDate: "2026-12-21", consent: true };

function withFakeDb(fn) {
  const saved = { collection: db.collection, runTransaction: db.runTransaction };
  const fake = createFakeFirestore();
  db.collection = fake.collection;
  db.runTransaction = fake.runTransaction;
  return (async () => {
    try { return await fn(fake); } finally { Object.assign(db, saved); }
  })();
}

const create = (over = {}, student = STUDENT) =>
  svc.createRequest({ ...BASE, ...over }, { student, parent: PARENT, today: TODAY });

async function rejects(promise, code) {
  await assert.rejects(promise, e => e.name === "MedicationError" && (!code || e.code === code));
}

test("a request is stored with sorted times and the parent's consent", () => withFakeDb(async () => {
  const r = await create();
  assert.deepEqual(r.times, ["11:00", "14:00"]);
  assert.equal(r.status, "active");
  assert.ok(r.consentAt);
  assert.equal(r.requestedByName, "Meera");
}));

test("a request without consent, dose, time or valid dates is refused", () => withFakeDb(async () => {
  await rejects(create({ consent: false }), "CONSENT_REQUIRED");
  await rejects(create({ consent: "yes" }), "CONSENT_REQUIRED");
  await rejects(create({ dosage: "  " }));
  await rejects(create({ medicineName: "" }));
  await rejects(create({ times: ["25:00"] }));
  await rejects(create({ startDate: "2026-12-18" }));
  await rejects(create({ endDate: "2026-12-18" }));
  await rejects(create({ endDate: "2027-02-30" }));
  await rejects(create({ endDate: "2027-01-25" }));
  await rejects(create({ times: ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00"] }));
}));

test("the prescription photo is kept apart from the request", () => withFakeDb(async (fake) => {
  const r = await create({ prescriptionPhoto: "data:image/jpeg;base64,AAAA" });
  assert.equal(r.hasPrescription, true);
  assert.equal(fake.peek("medicationRequests", r.id).photo, undefined);
  assert.equal(await svc.getPrescription(r.id), "data:image/jpeg;base64,AAAA");
  await rejects(create({ prescriptionPhoto: `data:image/jpeg;base64,${"A".repeat(200_001)}` }), "PHOTO_TOO_LARGE");
}));

test("each time on each covered day is due, and nothing outside it", () => withFakeDb(async () => {
  await create();
  await create({ startDate: "2026-12-22", endDate: "2026-12-22" });
  const rows = await svc.dueOn("school-a", TODAY);
  assert.deepEqual(rows.map(r => r.time), ["11:00", "14:00"]);
  assert.ok(rows.every(r => r.dose === null));
  assert.equal((await svc.dueOn("school-a", "2026-12-22")).length, 2);
  assert.equal((await svc.dueOn("school-a", "2026-12-18")).length, 0);
}));

test("a dose is recorded once; a second attempt reports who recorded it", () => withFakeDb(async (fake) => {
  const r = await create();
  const ctx = { schoolId: "school-a", actor: TEACHER, today: TODAY };
  const { dose } = await svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "given" }, ctx);
  assert.equal(dose.status, "given");
  assert.equal(dose.recordedByName, "Priya");

  await assert.rejects(
    svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "skipped", note: "asleep" }, ctx),
    e => e.code === "ALREADY_RECORDED" && e.status === 409 && e.dose.status === "given" && /Priya/.test(e.message),
  );
  assert.equal(fake.all("medicationDoses").length, 1);

  const rows = await svc.dueOn("school-a", TODAY);
  assert.equal(rows.find(x => x.time === "11:00").dose.status, "given");
  assert.equal(rows.find(x => x.time === "14:00").dose, null);
}));

test("only scheduled doses on today or earlier can be recorded; a skip needs a reason", () => withFakeDb(async () => {
  const r = await create();
  const ctx = { schoolId: "school-a", actor: TEACHER, today: TODAY };
  await rejects(svc.recordDose({ requestId: r.id, date: TODAY, time: "12:00", status: "given" }, ctx), "NOT_SCHEDULED");
  await rejects(svc.recordDose({ requestId: r.id, date: "2026-12-20", time: "11:00", status: "given" }, ctx));
  await rejects(svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "skipped" }, ctx), "REASON_REQUIRED");
  await rejects(svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "maybe" }, ctx));
}));

test("the time a dose was given is kept on the school's clock, and cannot be in the future", () => withFakeDb(async () => {
  const r = await create();
  const ctx = { schoolId: "school-a", actor: TEACHER, today: TODAY };
  const dose = over => svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "given", ...over }, ctx);
  await rejects(dose({ givenAt: "25:00" }), "BAD_TIME");
  assert.equal((await dose({ givenAt: "11:20" })).dose.givenAt, "2026-12-19T05:50:00.000Z");
  assert.equal((await dose({ time: "14:00", status: "skipped", note: "asleep", givenAt: "14:05" })).dose.givenAt, "");

  const day = "2099-01-05";
  const later = await svc.createRequest({ ...BASE, startDate: day, endDate: day }, { student: STUDENT, parent: PARENT, today: day });
  await rejects(svc.recordDose({ requestId: later.id, date: day, time: "11:00", status: "given", givenAt: "11:00" }, { ...ctx, today: day }), "FUTURE_TIME");
}));

test("a stopped request is no longer due, but a dose already given stays on the day", () => withFakeDb(async () => {
  const r = await create();
  const ctx = { schoolId: "school-a", actor: TEACHER, today: TODAY };
  await svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "given" }, ctx);
  await svc.cancelRequest(r.id, { schoolId: "school-a", actor: PARENT, reason: "Better now" });

  const rows = await svc.dueOn("school-a", TODAY);
  assert.deepEqual(rows.map(x => [x.time, x.dose?.status]), [["11:00", "given"]]);
  await rejects(svc.recordDose({ requestId: r.id, date: TODAY, time: "14:00", status: "given" }, ctx), "NOT_SCHEDULED");
}));

test("one school can neither see nor touch another's requests", () => withFakeDb(async () => {
  const r = await create();
  assert.equal((await svc.dueOn("school-b", TODAY)).length, 0);
  assert.equal((await svc.listForSchool("school-b")).length, 0);
  assert.equal((await svc.listForStudent("YD001", "school-b")).length, 0);
  await rejects(svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "given" },
    { schoolId: "school-b", actor: TEACHER, today: TODAY }), "NOT_FOUND");
  await rejects(svc.cancelRequest(r.id, { schoolId: "school-b", actor: TEACHER }), "NOT_FOUND");
}));

test("a parent sees their child's doses within the window, newest first", () => withFakeDb(async () => {
  const r = await create();
  const ctx = { schoolId: "school-a", actor: TEACHER, today: TODAY };
  await svc.recordDose({ requestId: r.id, date: TODAY, time: "11:00", status: "given" }, ctx);
  await svc.recordDose({ requestId: r.id, date: TODAY, time: "14:00", status: "skipped", note: "Vomited" }, ctx);
  const seen = await svc.dosesForStudent("YD001", "school-a", { from: "2026-12-06", to: TODAY });
  assert.deepEqual(seen.map(d => [d.time, d.status]), [["14:00", "skipped"], ["11:00", "given"]]);
  assert.equal((await svc.dosesForStudent("YD002", "school-a", { from: "2026-12-06", to: TODAY })).length, 0);
}));

// ── Withdrawing a record made by mistake ─────────────────────────────

const ADMIN = { userId: "admin-1", name: "Principal" };
const record = (r, over = {}) => svc.recordDose(
  { requestId: r.id, date: TODAY, time: "11:00", status: "given", ...over },
  { schoolId: "school-a", actor: TEACHER, today: TODAY },
);
const undo = (id, over = {}) => svc.undoDose(id, {
  schoolId: "school-a", actor: TEACHER, reason: "Tapped the wrong child", today: TODAY, ...over,
});

test("the recorder can withdraw today's record; it is kept and the dose can be recorded again", () => withFakeDb(async (fake) => {
  const r = await create();
  const { dose } = await record(r);
  const { undo: u, studentId } = await undo(dose.id);

  assert.equal(studentId, "YD001");
  assert.equal(u.previousStatus, "given");
  assert.equal(u.recordedByName, "Priya");
  assert.equal(u.undoneByName, "Priya");
  assert.equal(u.reason, "Tapped the wrong child");
  assert.equal(fake.peek("medicationDoses", dose.id), null);
  assert.equal(fake.all("medicationDoseUndos").length, 1);

  // The row is due again and shows what was withdrawn.
  const row = (await svc.dueOn("school-a", TODAY)).find(x => x.doseId === dose.id);
  assert.equal(row.dose, null);
  assert.equal(row.undos.length, 1);
  assert.equal(row.undos[0].previousStatus, "given");

  const again = await record(r, { status: "skipped", note: "Child was asleep" });
  assert.equal(again.dose.status, "skipped");
}));

test("a withdrawal needs a reason, an existing record and the same school", () => withFakeDb(async () => {
  const r = await create();
  const { dose } = await record(r);
  await rejects(undo(dose.id, { reason: " " }), "REASON_REQUIRED");
  await rejects(undo(dose.id, { schoolId: "school-b" }), "NOT_FOUND");
  await rejects(undo("nope__2026-12-19__1100"), "NOT_FOUND");
  await undo(dose.id);
  await rejects(undo(dose.id), "NOT_FOUND");
}));

test("someone else's record needs the admin tier; earlier days cannot be withdrawn", () => withFakeDb(async () => {
  const r = await create();
  const { dose } = await record(r);
  await rejects(undo(dose.id, { actor: { userId: "teacher-2", name: "Asha" } }), "NOT_YOURS");
  await rejects(undo(dose.id, { today: "2026-12-20" }), "NOT_TODAY");
  await rejects(undo(dose.id, { actor: ADMIN, canUndoAny: true, today: "2026-12-20" }), "NOT_TODAY");
  const { undo: u } = await undo(dose.id, { actor: ADMIN, canUndoAny: true });
  assert.equal(u.undoneByName, "Principal");
}));

test("a parent sees corrections for their child only, in the window", () => withFakeDb(async () => {
  const r = await create();
  const other = await create({}, { ...STUDENT, studentId: "YD002" });
  await undo((await record(r)).dose.id);
  await undo((await record(other)).dose.id);
  const mine = await svc.undosForStudent("YD001", "school-a", { from: "2026-12-06", to: TODAY });
  assert.equal(mine.length, 1);
  assert.equal(mine[0].medicineName, "Paracetamol");
  assert.deepEqual(await svc.undosForStudent("YD001", "school-b", { from: "2026-12-06", to: TODAY }), []);
  assert.deepEqual(await svc.undosForStudent("YD001", "school-a", { from: "2026-12-20", to: "2026-12-21" }), []);
}));

test("a stopped request records who stopped it; older records are inferred", () => withFakeDb(async (fake) => {
  const a = await create();
  const b = await create();
  const byParent = await svc.cancelRequest(a.id, { schoolId: "school-a", actor: PARENT, reason: "Better now", side: "parent" });
  const bySchool = await svc.cancelRequest(b.id, { schoolId: "school-a", actor: ADMIN, reason: "Doctor's note expired" });
  assert.equal(byParent.cancelledBySide, "parent");
  assert.equal(bySchool.cancelledBySide, "school");

  // Records stopped before the field existed.
  fake.seed("medicationRequests", "old-p", { schoolId: "school-a", studentId: "YD001", status: "cancelled", requestedBy: "parent-1", cancelledBy: "parent-1", createdAt: "2026-12-01" });
  fake.seed("medicationRequests", "old-s", { schoolId: "school-a", studentId: "YD001", status: "cancelled", requestedBy: "parent-1", cancelledBy: "admin-1", createdAt: "2026-12-02" });
  const list = await svc.listForStudent("YD001", "school-a");
  const side = id => list.find(r => r.id === id).cancelledBySide;
  assert.equal(side("old-p"), "parent");
  assert.equal(side("old-s"), "school");
  assert.equal((await svc.getRequest(a.id)).cancelledBySide, "parent");
  assert.equal(list.find(r => r.status === "active"), undefined);
}));
