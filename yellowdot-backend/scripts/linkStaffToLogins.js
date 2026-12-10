/**
 * linkStaffToLogins.js — connect employee records to their existing logins
 * ─────────────────────────────────────────────────────────────────────────
 * Usage (from yellowdot-backend, with the usual Firebase credentials):
 *   node scripts/linkStaffToLogins.js                 # report only (default)
 *   node scripts/linkStaffToLogins.js --school yd-main
 *   node scripts/linkStaffToLogins.js --confirm       # write the proposed links
 *
 * The report is also the audit: run it with no flags to see, per school,
 *   • links it would make (employee ↔ login with the same email),
 *   • employees it cannot link, and why,
 *   • existing links that are broken (missing login, Google mirror, wrong school),
 *   • employees whose role differs from their login's role,
 *   • logins no employee is linked to (scripts/backfillStaffFromUsers.js can
 *     create employees for those).
 *
 * Why: self-service pages and the Employees → login role sync only work for
 * a linked employee, and linking was one click per person. See
 * scripts/lib/staffLoginLinks.js for the exact rules.
 *
 * Safety
 *   • Writes nothing without --confirm.
 *   • Only ever writes staff/{id}.linkedUserId and loginStatus, through
 *     staffService.setLoginLink (which also logs a timeline event). It never
 *     writes to `users`, never changes a role, and never touches Firebase Auth
 *     beyond reading whether an account is disabled.
 *   • A proposed login with no Firebase Auth account is skipped and reported.
 *   • Idempotent: linked employees are not proposed again.
 */

const { db, auth } = require("../firebaseAdmin");
const staffSvc     = require("../services/staffService");
const { planLinks } = require("./lib/staffLoginLinks");

const CONFIRM = process.argv.includes("--confirm");
const iSchool = process.argv.indexOf("--school");
const SCHOOL  = iSchool > -1 ? process.argv[iSchool + 1] : "";

function section(title, rows, fmt) {
  console.log(`\n${title} (${rows.length})`);
  if (!rows.length) console.log("  none");
  for (const r of rows) console.log("  " + fmt(r));
}

(async () => {
  const [staffSnap, usersSnap] = await Promise.all([db.collection("staff").get(), db.collection("users").get()]);
  let staff = staffSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  let users = usersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (SCHOOL) {
    staff = staff.filter(s => s.schoolId === SCHOOL);
    users = users.filter(u => u.schoolId === SCHOOL);
  }

  const schools = [...new Set(staff.map(s => s.schoolId).filter(Boolean))].sort();
  console.log(`${CONFIRM ? "APPLY" : "REPORT ONLY (add --confirm to write links)"} — schools: ${schools.join(", ") || "(none)"}`);
  console.log(`employees: ${staff.filter(s => !s.deletedAt).length}   logins: ${users.length}`);

  const plan = planLinks({ staff, users });
  const who = r => `${r.name || "(no name)"} [${r.staffId}]${r.email ? ` <${r.email}>` : ""}`;

  section("Links to make", plan.links, r => `${who(r)} -> login ${r.uid} (${r.loginRole})`);
  section("Ambiguous — decide by hand", plan.ambiguous, r => `${who(r)}: ${r.why}${r.uids ? ` [${r.uids.join(", ")}]` : ""}`);
  section("Not linked on purpose", plan.blocked, r => `${who(r)}: ${r.why}`);
  section("Employees with no matching login", plan.noLogin, r => `${who(r)}: ${r.why}`);
  section("Broken existing links", plan.brokenLinks, r => `${r.name || ""} [${r.staffId}] -> ${r.uid}: ${r.why}`);
  section("Role differs between employee and login", plan.roleMismatches,
    r => `${r.name || "(no name)"} [${r.staffId}]: employee "${r.staffRole || "(blank)"}", login "${r.loginRole}"`);
  section("Logins no employee is linked to", plan.loginsWithoutEmployee, r => `${r.email || r.uid} (${r.role}, ${r.schoolId})`);

  if (!CONFIRM) { console.log("\nNothing written."); process.exit(0); }

  let done = 0;
  for (const l of plan.links) {
    let rec;
    try { rec = await auth.getUser(l.uid); }
    catch { console.log(`  skip ${l.staffId}: login ${l.uid} has no Firebase Auth account`); continue; }
    await staffSvc.setLoginLink(l.staffId, {
      linkedUserId: l.uid,
      loginStatus:  rec.disabled ? "disabled" : "active",
      email:        rec.email || l.email,
      actorUserId:  "script:linkStaffToLogins",
    });
    done++;
    console.log(`  linked ${l.staffId} -> ${l.uid}`);
  }
  console.log(`\nLinked ${done} of ${plan.links.length}.`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
