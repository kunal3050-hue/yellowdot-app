/**
 * dedupeMasterData.js — merge duplicate departments and designations
 * ─────────────────────────────────────────────────────────────────────────
 * Usage (from yellowdot-backend, with the usual Firebase credentials):
 *   node scripts/dedupeMasterData.js --school ydseawoods            # report only
 *   node scripts/dedupeMasterData.js --school ydseawoods --confirm  # apply
 *
 * Why: designationService seeded defaults on first access from two lists
 * loading at once, and both wrote a full set, so schools seeded that way have
 * every department and designation twice (fixed in designationService).
 *
 * Safety
 *   • Writes nothing without --confirm.
 *   • Nothing is deleted. A duplicate is switched off and given
 *     mergedInto: <keeper id>, which hides it from every list; clearing
 *     mergedInto and setting active back to true undoes it.
 *   • Employees and designations pointing at a duplicate are moved to the
 *     keeper first.
 */
const { db } = require("../firebaseAdmin");
const { planDedupe } = require("./lib/dedupeMasterData");

const CONFIRM = process.argv.includes("--confirm");
const iSchool = process.argv.indexOf("--school");
const SCHOOL  = iSchool > -1 ? process.argv[iSchool + 1] : "";

(async () => {
  if (!SCHOOL) { console.error("Pass --school <schoolId>."); process.exit(1); }
  const load = async c => (await db.collection(c).where("schoolId", "==", SCHOOL).get()).docs.map(d => ({ id: d.id, ...d.data() }));
  const [departments, designations, staff] = await Promise.all([load("departments"), load("designations"), load("staff")]);
  const plan = planDedupe({ departments, designations, staff });
  const name = (rows, id) => rows.find(r => r.id === id)?.name || id;

  console.log(`${CONFIRM ? "APPLY" : "REPORT ONLY (add --confirm to write)"} — school ${SCHOOL}`);
  console.log(`departments ${departments.length}, designations ${designations.length}, employees ${staff.length}\n`);
  console.log(`Departments to retire (${Object.keys(plan.deptMerge).length})`);
  for (const [dup, keep] of Object.entries(plan.deptMerge)) console.log(`  ${name(departments, dup)}  ${dup} -> ${keep}`);
  console.log(`Designations to retire (${Object.keys(plan.desigMerge).length})`);
  for (const [dup, keep] of Object.entries(plan.desigMerge)) console.log(`  ${name(designations, dup)}  ${dup} -> ${keep}`);
  console.log(`Designations moved to the kept department: ${plan.designationMoves.length}`);
  console.log(`Employees moved to the kept entry: ${plan.staffMoves.length}`);

  if (!CONFIRM) { console.log("\nNothing written."); process.exit(0); }

  const now = new Date().toISOString();
  const writes = [
    ...plan.staffMoves.map(m => [db.collection("staff").doc(m.id), { ...m, id: undefined, updatedAt: now, updatedBy: "script:dedupeMasterData" }]),
    ...plan.designationMoves.map(m => [db.collection("designations").doc(m.id), { departmentId: m.departmentId, updatedAt: now, updatedBy: "script:dedupeMasterData" }]),
    ...Object.entries(plan.deptMerge).map(([dup, keep]) => [db.collection("departments").doc(dup), { active: false, mergedInto: keep, updatedAt: now, updatedBy: "script:dedupeMasterData" }]),
    ...Object.entries(plan.desigMerge).map(([dup, keep]) => [db.collection("designations").doc(dup), { active: false, mergedInto: keep, updatedAt: now, updatedBy: "script:dedupeMasterData" }]),
  ];
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const [ref, data] of writes.slice(i, i + 400)) {
      const clean = Object.fromEntries(Object.entries(data).filter(([k, v]) => k !== "id" && v !== undefined));
      batch.update(ref, clean);
    }
    await batch.commit();
  }
  console.log(`\nWrote ${writes.length} change(s).`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
