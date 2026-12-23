/**
 * backfillSiblingOrder.js — number every family's children eldest first
 * ─────────────────────────────────────────────────────────────────────────
 * Usage:
 *   node scripts/backfillSiblingOrder.js            # dry run (default)
 *   node scripts/backfillSiblingOrder.js --confirm  # apply
 *
 * Why this exists
 * ───────────────
 * Billing gives the sibling discount by students.siblingOrder among a
 * family's ACTIVE children (billingService._siblingPositions): the eldest
 * pays full fee. Since PR #257, familyService renumbers a family eldest first
 * (by date of birth) on every link and unlink. Families made before that —
 * from the old family page or the admission wizard — kept the order the
 * children happened to be linked in, so a younger child linked first would
 * pay full fee and the eldest would get the discount. This brings them into
 * line without waiting for someone to link or unlink a child.
 *
 * The ordering is the same as familyService._reorder: date of birth
 * (YYYY-MM-DD or DD/MM/YYYY, read by familyService.isoDob), children with no
 * date after those with one, ties in the family's own studentIds order.
 *
 * What it writes
 * ──────────────
 * Only students/{id}.siblingOrder and .isSibling, and only where they differ
 * from what they should be. It never changes a family document, never moves
 * a child between families, never touches a bill (bills already raised keep
 * their discount lines; the next bill uses the new order).
 *
 * Reported, not fixed (needs a person on the Families page):
 *   • a family lists a child who does not exist or is in another school
 *   • a family lists a child whose familyId names a different family
 *   • a child's familyId names this family but the family does not list them
 *
 * Safety
 * ──────
 *   • Dry run unless --confirm.
 *   • Idempotent: a second run finds nothing to change.
 *   • Before writing, the current siblingOrder/isSibling of every child it is
 *     about to change is saved to backups/backfillSiblingOrder-<time>.json.
 *     Run inside the yd-backend container that is /app/backups, which the
 *     next deploy destroys: docker cp it to /opt/yd/backups straight after.
 *   • Scoped to SCHOOL_ID (production: ydseawoods, from the container env).
 */

const fs   = require("fs");
const path = require("path");
const { db }    = require("../firebaseAdmin");
const familySvc = require("../services/familyService");

const CONFIRM   = process.argv.includes("--confirm");
const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

/** Eldest first; same rule as familyService._reorder. */
function eldestFirst(kids) {
  return [...kids].sort((a, b) => {
    if (a.dob && b.dob && a.dob !== b.dob) return a.dob.localeCompare(b.dob);
    if (a.dob && !b.dob) return -1;
    if (!a.dob && b.dob) return 1;
    return a.i - b.i;
  });
}

/**
 * What should change, for one school. Pure reads; returns the plan.
 * Exported for the test.
 */
async function plan(schoolId) {
  const [famSnap, stuSnap] = await Promise.all([
    db.collection("families").where("schoolId", "==", schoolId).get(),
    db.collection("students").where("schoolId", "==", schoolId).get(),
  ]);
  const students = new Map(stuSnap.docs.map(d => [d.id, d.data()]));
  const families = famSnap.docs.map(d => ({ id: d.data().familyId || d.id, ...d.data() }));
  const familyIds = new Set(families.map(f => f.id));

  const changes = [];
  const problems = [];
  let familiesChecked = 0;

  for (const fam of families) {
    familiesChecked++;
    const listed = Array.isArray(fam.studentIds) ? fam.studentIds : [];
    const kids = [];
    listed.forEach((id, i) => {
      const s = students.get(id);
      if (!s) {
        problems.push({ familyId: fam.id, familyCode: fam.familyCode || "", studentId: id, issue: "listed child does not exist in this school" });
        return;
      }
      if (s.familyId && s.familyId !== fam.id) {
        problems.push({ familyId: fam.id, familyCode: fam.familyCode || "", studentId: id, issue: `child's familyId is ${s.familyId}` });
        return;
      }
      kids.push({ id, i, dob: familySvc.isoDob(s.dob), name: s.studentName || s.Student_Name || id, cur: s });
    });

    const sibling = kids.length > 1;
    eldestFirst(kids).forEach((k, n) => {
      const want = { siblingOrder: n + 1, isSibling: sibling };
      const before = { siblingOrder: k.cur.siblingOrder ?? null, isSibling: k.cur.isSibling ?? null };
      if (Number(before.siblingOrder) !== want.siblingOrder || before.isSibling !== want.isSibling) {
        changes.push({ familyId: fam.id, familyCode: fam.familyCode || "", studentId: k.id, name: k.name, dob: k.dob, before, after: want });
      }
    });
  }

  for (const [id, s] of students) {
    if (s.familyId && familyIds.has(s.familyId)) {
      const fam = families.find(f => f.id === s.familyId);
      if (!(fam.studentIds || []).includes(id)) {
        problems.push({ familyId: fam.id, familyCode: fam.familyCode || "", studentId: id, issue: "child names this family but the family does not list them" });
      }
    }
  }
  return { schoolId, familiesChecked, changes, problems };
}

async function apply(changes) {
  const backupDir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const file = path.join(backupDir, `backfillSiblingOrder-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify(changes.map(c => ({ studentId: c.studentId, before: c.before })), null, 2));

  const now = new Date().toISOString();
  for (let i = 0; i < changes.length; i += 400) {
    const batch = db.batch();
    for (const c of changes.slice(i, i + 400)) {
      batch.update(db.collection("students").doc(c.studentId), { ...c.after, updatedAt: now });
    }
    await batch.commit();
  }
  return file;
}

async function main() {
  console.log(`Sibling order backfill — school ${SCHOOL_ID} — ${CONFIRM ? "APPLYING" : "dry run"}`);
  const p = await plan(SCHOOL_ID);
  console.log(`Families checked: ${p.familiesChecked}`);
  console.log(`Children to change: ${p.changes.length}`);
  for (const c of p.changes) {
    console.log(`  ${c.familyCode || c.familyId}  ${c.name} (${c.studentId}, born ${c.dob || "?"}): ` +
      `order ${c.before.siblingOrder ?? "—"} → ${c.after.siblingOrder}, sibling ${c.before.isSibling ?? "—"} → ${c.after.isSibling}`);
  }
  if (p.problems.length) {
    console.log(`Needs a person (not changed): ${p.problems.length}`);
    for (const x of p.problems) console.log(`  ${x.familyCode || x.familyId}  ${x.studentId}: ${x.issue}`);
  }
  if (!CONFIRM) {
    console.log(p.changes.length ? "Dry run — nothing written. Re-run with --confirm to apply." : "Nothing to change.");
    return;
  }
  if (!p.changes.length) { console.log("Nothing to change."); return; }
  const file = await apply(p.changes);
  console.log(`Applied. Before-image saved to ${file}`);
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
}

module.exports = { plan, apply, eldestFirst };
