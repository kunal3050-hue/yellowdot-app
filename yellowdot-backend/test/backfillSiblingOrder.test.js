/**
 * backfillSiblingOrder.test.js — families made before eldest-first ordering
 * get renumbered; problems are reported, never "fixed"; a rerun is a no-op;
 * and the script agrees with what familyService itself writes.
 *
 * Against the Firestore emulator, in a school of its own.
 */
const test   = require("node:test");
const assert = require("node:assert");
const fs     = require("fs");
const { db } = require("../firebaseAdmin");
const familySvc = require("../services/familyService");
const { plan, apply } = require("../scripts/backfillSiblingOrder");

const S = `bso-${Date.now()}`;
const id = x => `${S}-${x}`;
const stu = (x, data) => db.collection("students").doc(id(x)).set({ studentId: id(x), schoolId: S, studentName: x, status: "Active", ...data });
const fam = (x, data) => db.collection("families").doc(id(x)).set({ familyId: id(x), familyCode: x, schoolId: S, active: true, ...data });
const get = async x => (await db.collection("students").doc(id(x)).get()).data();

test.before(async () => {
  await Promise.all([
    // Legacy: linked youngest first, orders by link order; one DOB in DD/MM/YYYY.
    stu("young", { dob: "2023-04-01", familyId: id("F1"), siblingOrder: 1, isSibling: true }),
    stu("mid",   { dob: "15/06/2022", familyId: id("F1"), siblingOrder: 2, isSibling: true }),
    stu("old",   { dob: "2020-01-01", familyId: id("F1"), siblingOrder: 3, isSibling: true }),
    fam("F1", { studentIds: [id("young"), id("mid"), id("old")] }),
    // Already right.
    stu("a1", { dob: "2019-01-01", familyId: id("F2"), siblingOrder: 1, isSibling: true }),
    stu("a2", { dob: "2021-01-01", familyId: id("F2"), siblingOrder: 2, isSibling: true }),
    fam("F2", { studentIds: [id("a1"), id("a2")] }),
    // Problems: a missing child, a child claimed by another family, an unlisted child.
    stu("claimed", { dob: "2020-05-05", familyId: id("F2") }),
    stu("stray",   { dob: "2020-05-05", familyId: id("F3") }),
    fam("F3", { studentIds: [id("ghost"), id("claimed")] }),
  ]);
});

test("the plan renumbers legacy families eldest first and reports, without changing, the rest", async () => {
  const p = await plan(S);
  assert.equal(p.familiesChecked, 3);
  const f1 = Object.fromEntries(p.changes.filter(c => c.familyId === id("F1")).map(c => [c.name, c.after.siblingOrder]));
  assert.deepEqual(f1, { old: 1, young: 3 }, "mid is already 2nd and is not rewritten");
  assert.ok(!p.changes.some(c => c.familyId === id("F2")), "a correct family is left alone");
  const issues = p.problems.map(x => `${x.studentId.replace(`${S}-`, "")}:${x.issue}`).sort();
  assert.equal(issues.length, 4, JSON.stringify(issues));
  assert.ok(issues.some(i => i.startsWith("ghost:")));
  assert.ok(issues.some(i => i.startsWith("claimed:child's familyId")));
  assert.ok(issues.some(i => i.startsWith("claimed:child names this family")), "claimed is also unlisted in F2");
  assert.ok(issues.some(i => i.startsWith("stray:")));
  assert.equal((await get("young")).siblingOrder, 1, "planning writes nothing");
});

test("applying writes only those children, saves a before-image, and a rerun finds nothing", async () => {
  const p = await plan(S);
  const file = await apply(p.changes);
  const backup = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.unlinkSync(file);
  assert.deepEqual(backup.find(b => b.studentId === id("young")).before, { siblingOrder: 1, isSibling: true });

  assert.equal((await get("old")).siblingOrder, 1);
  assert.equal((await get("mid")).siblingOrder, 2);
  assert.equal((await get("young")).siblingOrder, 3);
  assert.equal((await get("claimed")).familyId, id("F2"), "a problem child is not moved");
  assert.equal((await get("claimed")).siblingOrder, undefined);

  assert.equal((await plan(S)).changes.length, 0);
});

test("the script agrees with what familyService writes on linking", async () => {
  await stu("new", { dob: "18/02/2018" });
  await familySvc.addStudent(id("F1"), id("new"), { schoolId: S });
  assert.equal((await get("new")).siblingOrder, 1);
  assert.equal((await plan(S)).changes.filter(c => c.familyId === id("F1")).length, 0);
});
