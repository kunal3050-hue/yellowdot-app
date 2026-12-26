/**
 * seedAssessmentsDemo.js — demo data for Assessments & Progress Reports
 * ─────────────────────────────────────────────────────────────────────
 * Called by seedEmulator.js. Kept in its own file so it can also top up an
 * emulator that is already running without reseeding everything:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node -e "require('./scripts/seedAssessmentsDemo').topUp()"
 *
 * Two terms a year. Classes mapped to age groups. For Butterfly Room:
 *   students[0] (parent@demo.local's child) — last term PUBLISHED, this term a
 *     DRAFT partly rated, and five Child Journey observations to pick from;
 *   students[1] — this term SUBMITTED, waiting for the principal;
 *   students[2] — this term RETURNED with a note.
 */

const { getAcademicYear } = require("../utils/academicYear");

const AGE_BY_CLASS = { "cls-butterfly": "nursery", "cls-sunflower": "junior_kg", "cls-rainbow": "senior_kg" };
const CYCLE = ["achieved", "developing", "achieved", "exceeding", "achieved", "beginning", "developing", "achieved"];

const REMARKS = {
  language: "Speaks in full sentences now and loves picture talk.",
  numeracy: "Counts to five confidently; working on comparing more and less.",
  socio_emotional: "Shares well and has made two close friends.",
  creative: "Very proud of every painting and always names the colours.",
};

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function seedAssessments({ db, SCHOOL_ID, CENTER_ID, TODAY_ISO, students }) {
  const svc = require("../services/assessmentService");
  const year = getAcademicYear(TODAY_ISO);
  const terms = svc.termsOf(year, 2);
  const now = terms.find(t => TODAY_ISO >= t.start && TODAY_ISO <= t.end) || terms[0];
  const prevYear = `${Number(year.slice(0, 4)) - 1}-${year.slice(2, 4)}`;
  const prev = now === terms[0] ? svc.termsOf(prevYear, 2)[1] : terms[0];

  const butterfly = students.filter(s => s.classId === "cls-butterfly");
  const [child, second, third] = butterfly;
  const batch = db.batch();

  batch.set(db.collection("assessmentSettings").doc(SCHOOL_ID), {
    schoolId: SCHOOL_ID, termCount: 2, classAgeGroups: AGE_BY_CLASS, hiddenSkillIds: [],
    updatedAt: new Date().toISOString(), updatedBy: "demo-principal", updatedByName: "Priya Principal",
  });

  // Child Journey observations: two last term, three this term (never in the future).
  const clampNow = d => (d > TODAY_ISO ? TODAY_ISO : d);
  const obs = [
    [prev, 20, "communication", 4, "Told the whole class about a visit to the vegetable market, in order and with lots of detail."],
    [prev, 60, "fine_motor", 3, "Threaded ten large beads on her own today."],
    [now, 8, "social", 4, "Helped a new friend find his bag and showed him where the snack corner is."],
    [now, 25, "creativity", 5, "Mixed red and yellow and shouted “orange!” Then painted a whole row of oranges."],
    [now, 40, "gross_motor", 3, "Climbed the ladder and came down the slide without help for the first time."],
  ];
  obs.forEach(([term, offset, domain, level, text], i) => {
    const date = clampNow(addDays(term.start, offset));
    batch.set(db.collection("journeyEntries").doc(`demo-obs-${i + 1}`), {
      schoolId: SCHOOL_ID, centerId: CENTER_ID, academicYear: getAcademicYear(date),
      studentId: child.studentId, studentName: child.studentName, classId: child.classId,
      date, kind: "observation", visibility: "all_parents", domain, level, observationText: text,
      caption: "", mediaUrl: "", thumbnailUrl: "", sourceModule: "observation",
      createdBy: "demo-teacher", createdAt: `${date}T10:00:00.000Z`, updatedAt: `${date}T10:00:00.000Z`,
    });
  });

  const skills = await svc.skillsFor(SCHOOL_ID, "nursery");
  const allRated = Object.fromEntries(skills.map((s, i) => [s.id, CYCLE[i % CYCLE.length]]));
  const report = (st, term, extra) => {
    const at = `${clampNow(addDays(term.start, 70))}T09:00:00.000Z`;
    batch.set(db.collection("progressReports").doc(svc.reportId(SCHOOL_ID, st.studentId, term.id)), {
      schoolId: SCHOOL_ID, centerId: CENTER_ID,
      studentId: st.studentId, studentName: st.studentName, classId: st.classId, className: st.class,
      ageGroup: "nursery", academicYear: term.academicYear, termId: term.id, termLabel: term.label,
      termStart: term.start, termEnd: term.end, skills, ratings: allRated,
      areaRemarks: {}, overallRemark: "", highlights: [], returnNote: "", teacherName: "Tara Teacher",
      createdAt: at, createdBy: "demo-teacher", updatedAt: at, updatedBy: "demo-teacher", updatedByName: "Tara Teacher",
      ...extra,
    });
  };
  const first = s => s.studentName.split(" ")[0];

  report(child, prev, {
    status: "published", areaRemarks: REMARKS,
    overallRemark: `${first(child)} has settled in beautifully this term: comes in smiling, joins every circle time and has grown in confidence with words. Next term we will work on counting beyond five and taking turns in group games.`,
    highlights: [obs[0], obs[1]].map(([term, offset, domain, level, text], i) => ({ id: `demo-obs-${i + 1}`, date: clampNow(addDays(term.start, offset)), domain, level, text })),
    submittedAt: `${prev.end}T09:00:00.000Z`, submittedBy: "demo-teacher", submittedByName: "Tara Teacher",
    publishedAt: `${prev.end}T12:00:00.000Z`, publishedBy: "demo-principal", publishedByName: "Priya Principal",
  });
  report(child, now, {
    status: "draft",
    ratings: Object.fromEntries(Object.entries(allRated).slice(0, 9)),
    areaRemarks: { language: REMARKS.language },
  });
  report(second, now, {
    status: "submitted", areaRemarks: { socio_emotional: "Kind and patient with younger friends." },
    overallRemark: `${first(second)} has had a lovely term: curious, chatty and always ready to help tidy up.`,
    submittedAt: `${TODAY_ISO}T08:00:00.000Z`, submittedBy: "demo-teacher", submittedByName: "Tara Teacher",
  });
  report(third, now, {
    status: "returned",
    overallRemark: `${first(third)} is doing well and enjoys music time.`,
    returnNote: "Please add a line on numeracy and how parents can help at home.",
    submittedAt: `${TODAY_ISO}T07:00:00.000Z`, submittedByName: "Tara Teacher",
    returnedAt: `${TODAY_ISO}T07:30:00.000Z`, returnedBy: "demo-principal", returnedByName: "Priya Principal",
  });

  await batch.commit();
  return { reports: 4, observations: obs.length };
}

/** Add the demo to an emulator that is already running, without a wipe. */
async function topUp() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set; refusing to write.");
  const { db } = require("../firebaseAdmin");
  const SCHOOL_ID = process.env.SCHOOL_ID || "demo-school";
  const snap = await db.collection("students").where("schoolId", "==", SCHOOL_ID).get();
  const students = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id));
  const out = await seedAssessments({ db, SCHOOL_ID, CENTER_ID: students[0]?.centerId || "", TODAY_ISO: new Date().toISOString().slice(0, 10), students });
  console.log("Assessments demo added:", out);
  process.exit(0);
}

module.exports = { seedAssessments, topUp, AGE_BY_CLASS };
