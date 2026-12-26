/**
 * relabelJourneyAcademicYear.js — one-off: re-stamp Child Journey entries after
 * the academic year moved from June–May to April–March (21 Dec 2026)
 * ─────────────────────────────────────────────────────────────────────────────
 * journeyEntries carry `academicYear`, stamped from `date` when written. Under
 * the old rule an entry dated in April or May belonged to the year before
 * (2026-05-10 → "2025-26"); under the new one it opens the year (→ "2026-27").
 * Until this runs, such entries are filed under the wrong year in the Child
 * Journey year filter, and a progress report for the first term would miss them.
 *
 * Only `journeyEntries` is touched. Certificates are deliberately left alone:
 * their serial number prints the year ("YD/2025-26/0004") on paper that has
 * already gone home, so their stored year must keep matching the paper.
 *
 * Dry run by default; `--confirm` writes. Only entries whose stored label
 * differs from what utils/academicYear.js now computes are changed. Before-
 * images go to backups/ (copy them out of the container afterwards).
 *
 * ── Usage (from yellowdot-backend/) ───────────────────────────────────────────
 *   node scripts/relabelJourneyAcademicYear.js              # dry run
 *   node scripts/relabelJourneyAcademicYear.js --confirm    # apply
 */

require("dotenv").config();
const fs   = require("fs");
const path = require("path");
const { db } = require("../firebaseAdmin");
const { getAcademicYear } = require("../utils/academicYear");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const CONFIRM   = process.argv.includes("--confirm");

async function run() {
  console.log(`Child Journey academic-year relabel — school ${SCHOOL_ID} — ${CONFIRM ? "APPLY" : "DRY RUN"}\n`);
  const snap = await db.collection("journeyEntries").where("schoolId", "==", SCHOOL_ID).get();
  const changes = [];
  for (const doc of snap.docs) {
    const d = doc.data();
    if (!d.date) continue;
    const want = getAcademicYear(d.date);
    if (d.academicYear !== want) changes.push({ id: doc.id, date: d.date, from: d.academicYear || "(none)", to: want });
  }
  console.log(`${snap.size} entries read; ${changes.length} to relabel.`);
  const tally = {};
  changes.forEach(c => { const k = `${c.from} -> ${c.to}`; tally[k] = (tally[k] || 0) + 1; });
  Object.entries(tally).forEach(([k, n]) => console.log(`  ${k}: ${n}`));
  if (!changes.length || !CONFIRM) {
    if (changes.length) console.log("\nDRY RUN — nothing written. Re-run with --confirm to apply.");
    process.exit(0);
  }

  const dir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `journey-academic-year-${SCHOOL_ID}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify(changes, null, 2));
  console.log("\nBackup written:", file);

  for (let i = 0; i < changes.length; i += 400) {
    const batch = db.batch();
    changes.slice(i, i + 400).forEach(c => batch.update(db.collection("journeyEntries").doc(c.id), {
      academicYear: c.to, academicYearRelabelledFrom: c.from, updatedAt: new Date().toISOString(),
    }));
    await batch.commit();
  }
  console.log(`✅ Relabelled ${changes.length} entries.`);
  process.exit(0);
}

run().catch(e => { console.error("✗ Failed:", e.message); process.exit(1); });
