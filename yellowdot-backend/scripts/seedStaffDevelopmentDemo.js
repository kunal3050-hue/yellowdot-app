/**
 * seedStaffDevelopmentDemo.js — demo data for Staff Hiring & Training
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). Everything is made through the
 * services, as the screens would: two openings (one taking applications at
 * /jobs/job-nursery, one draft), four applicants across the stages, one of
 * them with an interview tomorrow; three trainings with one published course;
 * records that are valid, running out, expired and waiting to be checked; and
 * a session next week.
 */

const hiring = require("../services/hiringService");
const training = require("../services/trainingService");

const BY = { id: "demo-principal", name: "Priya Principal" };

async function seedStaffDevelopment({ db, SCHOOL_ID, TODAY_ISO }) {
  const day = n => training.addDays(TODAY_ISO, n);

  // A fixed id, so the public link is the same after every reseed.
  const made = await hiring.createOpening(SCHOOL_ID, {
    title: "Nursery Teacher", employmentType: "full_time", positions: 2, place: "Main centre", pay: "₹18,000 to ₹24,000 a month",
    description: "Lead a nursery class of about 18 children, plan the week with the coordinator and keep parents informed.",
    requirements: "ECCEd, NTT or B.Ed.\nAt least one year with children under six.\nHindi and English.",
    lastDate: day(30), status: "open",
  }, BY);
  const raw = await db.collection("jobOpenings").doc(made.id).get();
  await db.collection("jobOpenings").doc("job-nursery").set(raw.data());
  await db.collection("jobOpenings").doc(made.id).delete();
  await hiring.createOpening(SCHOOL_ID, { title: "Daycare Helper", employmentType: "part_time", place: "Main centre" }, BY);

  const add = input => hiring.createApplicant(SCHOOL_ID, { openingId: "job-nursery", ...input }, BY);
  await add({ name: "Neha Kulkarni", phone: "9800000101", city: "Thane", qualification: "B.Ed", experienceYears: 3, source: "job_site" });
  const sana = await add({ name: "Sana Shaikh", phone: "9800000102", email: "sana@example.com", city: "Vashi", qualification: "ECCEd", experienceYears: 2, expectedPay: "₹22,000", source: "referral", referredBy: "Tara Teacher" });
  await hiring.saveInterview(SCHOOL_ID, sana.id, undefined, { date: day(1), time: "11:00", mode: "demo_class", place: "Butterfly Room", interviewerId: "demo-principal" }, BY);
  const ritu = await add({ name: "Ritu Jain", phone: "9800000103", city: "Nerul", qualification: "NTT", experienceYears: 5, source: "walk_in" });
  await hiring.moveStage(SCHOOL_ID, ritu.id, { stage: "offered" }, BY);
  const omkar = await add({ name: "Omkar Patil", phone: "9800000104", qualification: "B.Com", source: "whatsapp" });
  await hiring.moveStage(SCHOOL_ID, omkar.id, { stage: "rejected", reason: "experience" }, BY);

  const firstAid = await training.createTraining(SCHOOL_ID, {
    name: "First aid", validityMonths: 24, certificateRequired: true, notes: "Two-day certified course.", requiredFor: { everyone: true },
  }, BY);
  const pocso = await training.createTraining(SCHOOL_ID, { name: "POCSO and child safety", validityMonths: 12, requiredFor: { everyone: true } }, BY);
  await training.createTraining(SCHOOL_ID, { name: "Phonics workshop", validityMonths: 0, requiredFor: { roles: ["teacher"] } }, BY);
  await training.saveCourse(SCHOOL_ID, pocso.id, {
    published: true, passMark: 100,
    lessons: [
      { title: "Keeping children safe", text: "Never leave a child alone with a visitor.\n\nKeep doors open or in view during nappy changes and toilet help." },
      { title: "When something worries you", text: "Write down what you saw or heard, in the child's own words.\n\nTell the principal the same day. Do not question the child yourself." },
    ],
    questions: [
      { text: "A child tells you something worrying. Who do you tell?", options: ["Other parents", "The principal, the same day", "Nobody"], answer: 1 },
      { text: "May a visitor be left alone with a child?", options: ["Yes, if they are polite", "No, never"], answer: 1 },
    ],
  }, BY);

  const team = await training.people(SCHOOL_ID);
  const staffIds = team.map(p => p.staffId);
  const has = id => staffIds.includes(id);
  let records = 0;
  const record = async (staffId, t, completedOn, expiresOn) => {
    if (!has(staffId)) return;
    await training.createRecord(SCHOOL_ID, { staffId, trainingId: t.id, completedOn, expiresOn, provider: "Red Cross" }, BY);
    records += 1;
  };
  await record("demo-principal", firstAid, day(-200));
  await record("demo-principal", pocso, day(-60));
  await record("demo-teacher", firstAid, day(-710), day(20));     // running out
  await record("demo-reception", firstAid, day(-740), day(-10));   // expired
  const teacher = team.find(p => p.staffId === "demo-teacher");
  if (teacher) {
    await training.sendIn(SCHOOL_ID, teacher, { trainingId: firstAid.id, completedOn: day(-3), provider: "St John Ambulance" });
    records += 1;
  }
  await training.saveSession(SCHOOL_ID, undefined, {
    trainingId: firstAid.id, date: day(7), startTime: "15:00", endTime: "17:00", place: "Activity hall", trainer: "Dr Mehta", staffIds,
  }, BY);

  return { openings: 2, applicants: 4, trainings: 3, records, sessions: 1 };
}

module.exports = { seedStaffDevelopment };
