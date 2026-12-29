/**
 * reportMissingSchool.js — accounts and children whose record names no school
 * ─────────────────────────────────────────────────────────────────────────
 * Run before releasing the change that stopped treating them as the main
 * school's: until a record names its school, that person cannot open the app.
 *
 * Usage (from yellowdot-backend, with the usual Firebase credentials):
 *   node scripts/reportMissingSchool.js                       report only
 *   node scripts/reportMissingSchool.js --school <schoolId>          what --apply would change
 *   node scripts/reportMissingSchool.js --school <schoolId> --apply  link them to that school
 *
 * --apply fills in only records with no schoolId; it never moves anyone from
 * one school to another, and it refuses a school that is not registered.
 *
 * Also lists schools with late fees switched on: the hourly job now charges
 * late fees for all of them, not only the school this server was set up for.
 */
const { db } = require("../firebaseAdmin");
const { withoutSchool, fillSchool } = require("./lib/missingSchool");

const i      = process.argv.indexOf("--school");
const SCHOOL = i > -1 ? process.argv[i + 1] : "";
const APPLY  = process.argv.includes("--apply");

(async () => {
  if (APPLY && !SCHOOL) throw new Error("--apply needs --school <schoolId>");
  if (SCHOOL && !(await db.collection("tenants").doc(SCHOOL).get()).exists) {
    throw new Error(`"${SCHOOL}" is not a registered school`);
  }

  for (const name of ["users", "students"]) {
    const rows = await withoutSchool(db, name);
    console.log(`${name} with no school: ${rows.length}`);
    for (const r of rows) console.log(`  ${r.id}  ${r.data.role || r.data.status || ""}`);
    if (APPLY) console.log(`  linked to ${SCHOOL}: ${await fillSchool(db, name, rows, SCHOOL)}`);
  }

  const late = await db.collection("settings").where("lateFee.enabled", "==", true).get();
  console.log(`\nschools with automatic late fees on: ${late.size}`);
  for (const d of late.docs) console.log(`  ${d.id.replace(/^feeRules_/, "")}  from ${d.data().lateFee.startsFrom || "(no date)"}`);

  if (!APPLY) console.log("\nREPORT ONLY — nothing was written");
  process.exit(0);
})().catch(err => { console.error(err.message); process.exit(1); });
