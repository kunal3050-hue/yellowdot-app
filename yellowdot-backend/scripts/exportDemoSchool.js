/**
 * exportDemoSchool.js — writes Little Stars from the local emulator to a file
 * Usage: through `npm run demo:live`, which seeds it first so its dates are today's.
 *   node scripts/exportDemoSchool.js <file>
 * Reads the emulator only.
 */
const { assertEmulatorOnly } = require("../platform/devEnv/emulatorGuard");
assertEmulatorOnly("exportDemoSchool.js");
const fs = require("fs");
const { db, auth } = require("../firebaseAdmin");
const { DEMO_UIDS, SCHOOL_ID, pack, checkFile } = require("./lib/demoSchoolFile");

const SKIP = /^(_|auditLogs|cctv|staffDevices|staffInbox|franchise|platform|centreGroups)/;
// Families are numbered FAM001, FAM002… across all schools. Little Stars must not
// use those numbers up, or take one a real school already has.
const family = v => JSON.parse(JSON.stringify(v).replace(/(?<![A-Za-z0-9-])(?:YD-FAM-|FAM)(\d+)/g, "LS-FAM$1"));

async function main() {
  const docs = [];
  const add = (path, data) => docs.push(family({ path, data: pack(data) }));
  await Promise.all((await db.listCollections()).filter(c => !SKIP.test(c.id)).map(async c => {
    for (const d of (await c.where("schoolId", "==", SCHOOL_ID).get()).docs) {
      add(d.ref.path, d.data());
      if (["families", "students", "staff"].includes(c.id)) {
        for (const sub of await d.ref.listCollections()) for (const x of (await sub.get()).docs) add(x.ref.path, x.data());
      }
    }
  }));
  add(`tenants/${SCHOOL_ID}`, (await db.doc(`tenants/${SCHOOL_ID}`).get()).data());
  // Meeting slots name their meeting, not their school.
  const meetings = docs.filter(d => d.path.startsWith("ptms/")).map(d => d.path.split("/")[1]);
  for (const col of ["ptmSlots", "ptmBookings"]) for (const id of meetings) {
    for (const d of (await db.collection(col).where("ptmId", "==", id).get()).docs) if (!d.data().schoolId) add(d.ref.path, { ...d.data(), schoolId: SCHOOL_ID });
  }
  const logins = await Promise.all(DEMO_UIDS.map(async uid => { const u = await auth.getUser(uid); return { uid, email: u.email, displayName: u.displayName }; }));

  const file = { schoolId: SCHOOL_ID, madeAt: new Date().toISOString(), logins, docs };
  const bad = checkFile(file);
  if (bad.length) throw new Error(`Not written:\n  ${bad.slice(0, 20).join("\n  ")}`);
  fs.writeFileSync(process.argv[2], JSON.stringify(file));
  console.log(`   ${docs.length} records and ${logins.length} logins written`);
}
main().then(() => process.exit(0)).catch(e => { console.error(`❌ ${e.message}`); process.exit(1); });
