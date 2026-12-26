/**
 * seedVaccinationDemo.js — demo data for Vaccination & growth
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). For the first eight children:
 *   - every IAP dose due more than four months ago is recorded and verified,
 *     except stu-002 (MMR 2 and Varicella 1 left out, so they show overdue);
 *   - stu-001 (parent@demo.local's child) has their two most recent past
 *     doses reported by the parent and waiting for the school to verify;
 *   - six monthly height/weight entries near the WHO median; stu-003 is
 *     well under the 3rd weight percentile, so the growth flag shows.
 */

const sched = require("../services/vaccineSchedule");
const who = require("../services/whoGrowth");

const SCHOOL_BY = { id: "demo-principal", name: "Priya Principal" };
const PARENT_BY = { id: "demo-parent", name: "Demo Parent" };

async function seedVaccination({ db, SCHOOL_ID, TODAY_ISO, students }) {
  const schedule = sched.effectiveSchedule({});
  const batch = db.batch();
  let records = 0, toVerify = 0, measurements = 0, flagged = 0;
  const now = new Date().toISOString();

  for (const [i, s] of students.slice(0, 8).entries()) {
    const studentId = s.studentId;
    const dob = sched.normaliseDob(s.dob);
    if (!dob) continue;
    const sex = who.sexOf(s.gender);

    const past = schedule
      .map(d => ({ ...d, dueDate: sched.dueDateOf(d, dob) }))
      .filter(d => d.dueDate && sched.daysBetween(d.dueDate, TODAY_ISO) > 120);
    const skip = studentId === "stu-002" ? new Set(["mmr2", "var1"]) : new Set();
    const parentReported = studentId === "stu-001" ? new Set(past.slice(-2).map(d => d.code)) : new Set();

    for (const d of past) {
      if (skip.has(d.code)) continue;
      const reported = parentReported.has(d.code);
      const givenOn = sched.addDays(d.dueDate, 3);
      const by = reported ? PARENT_BY : SCHOOL_BY;
      batch.set(db.collection("vaccineRecords").doc(`${studentId}__${d.code}`), {
        schoolId: SCHOOL_ID, studentId, studentName: s.studentName, code: d.code, name: d.name,
        givenOn, note: "", status: reported ? "reported" : "verified", side: reported ? "parent" : "school",
        hasPhoto: false, declineReason: "",
        reportedAt: now, reportedBy: by.id, reportedByName: by.name,
        verifiedAt: reported ? "" : now, verifiedBy: reported ? "" : SCHOOL_BY.id, verifiedByName: reported ? "" : SCHOOL_BY.name,
        rejectedAt: "", rejectedByName: "", rejectReason: "",
      });
      records++;
      if (reported) toVerify++;
    }

    if (!sex) continue;
    const zW = studentId === "stu-003" ? -2.6 : ((i % 5) - 2) * 0.4;
    const zH = ((i % 3) - 1) * 0.5;
    for (let k = 5; k >= 0; k--) {
      const date = sched.addMonths(TODAY_ISO, -k);
      const months = who.ageInMonths(dob, date);
      if (months == null || months > who.MAX_MONTHS) continue;
      const weightKg = Math.round(who.valueAtZ("weight", sex, months, zW) * 10) / 10;
      const heightCm = Math.round(who.valueAtZ("height", sex, months, zH) * 10) / 10;
      batch.set(db.collection("growthMeasurements").doc(`${studentId}__${date}`), {
        schoolId: SCHOOL_ID, studentId, studentName: s.studentName, date, heightCm, weightKg,
        recordedAt: now, recordedBy: SCHOOL_BY.id, recordedByName: SCHOOL_BY.name,
      });
      measurements++;
    }
    if (studentId === "stu-003") flagged++;
  }

  await batch.commit();
  return { records, toVerify, measurements, flagged };
}

module.exports = { seedVaccination };
