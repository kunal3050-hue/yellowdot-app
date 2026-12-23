/**
 * milestoneService.js — Child Journey · Milestone Engine
 *
 * Handles two categories of milestones:
 *   1. Auto-detected, nobody presses anything:
 *      - First Day / 30 Days / 100 Days at school. onAttendanceMarked() runs
 *        after every register write that says the child came in (teacher's
 *        mark, or the gate check-in mirrored onto the register).
 *      - Birthday. milestoneScheduler.js runs checkBirthday() every morning
 *        for every active child, school day or not.
 *   2. Teacher-created: preset + custom milestones recorded by staff.
 *      Call createTeacherMilestone() from the milestone route.
 *
 * All milestones are stored as journeyEntries with kind="milestone".
 *
 * ── Start fresh, not backfill ─────────────────────────────────────────────
 * The engine existed long before anything called it, so every child already
 * enrolled has attended dozens of days with no milestone. A day-count fires
 * only on the mark that makes the count EXACTLY the threshold. A child on day
 * 45 when this shipped gets nothing for 1 or 30 and gets 100 Days on day 100;
 * parents never receive a burst of stale "First Day at School" alerts.
 *
 * ── Once per child and milestone ──────────────────────────────────────────
 * A teacher's mark and the gate check-in can land in the same second, both
 * seeing count 30. milestoneClaims/{schoolId}__{studentId}__{milestoneId} is
 * created (create() refuses an existing doc) before the entry is written, so only one of them
 * creates it and only one notification goes out.
 */

const { db }         = require("../firebaseAdmin");
const journeyService = require("./journeyService");
const notifService   = require("./notificationService");
const { text } = require("./notificationText");
const { schoolToday } = require("../utils/schoolDate");

const SCHOOL_ID = process.env.SCHOOL_ID || "ydseawoods";

// ── Teacher-created milestone presets ─────────────────────────────────────────
const TEACHER_MILESTONES = [
  { id: "first_friend",        label: "First Friend",       emoji: "🤝", category: "social"      },
  { id: "first_performance",   label: "First Performance",  emoji: "🎭", category: "achievement"  },
  { id: "reading_first_word",  label: "Reading First Word", emoji: "📚", category: "academic"     },
  { id: "writing_name",        label: "Writing My Name",    emoji: "✏️",  category: "academic"     },
  { id: "custom",              label: "Custom Milestone",   emoji: "⭐", category: "general"      },
];

// ── Auto-milestone thresholds ─────────────────────────────────────────────────
// Counted over register rows marked Present OR Late: a child who arrived late
// still came to school that day.
const ATTENDANCE_THRESHOLDS = [
  { count: 1,   id: "first_day",  title: "First Day at School 🎒",  category: "attendance" },
  { count: 30,  id: "day_30",     title: "30 Days at School 🌟",    category: "attendance" },
  { count: 100, id: "day_100",    title: "100 Days at School 🎉",   category: "attendance" },
];

// ── Helpers ───────────────────────────────────────────────────────────────────
async function milestoneExists(studentId, schoolId, milestoneId) {
  const snap = await db.collection("journeyEntries")
    .where("schoolId",    "==", schoolId)
    .where("studentId",   "==", studentId)
    .where("milestoneId", "==", milestoneId)
    .limit(1)
    .get();
  return !snap.empty;
}

/**
 * True for the first caller only; every later caller for the same milestone
 * gets false. create() is refused by Firestore if the doc already exists, so
 * two callers racing on the same milestone cannot both win.
 */
async function claimMilestone(schoolId, studentId, milestoneId) {
  const ref = db.collection("milestoneClaims").doc(`${schoolId}__${studentId}__${milestoneId}`);
  try {
    await ref.create({ schoolId, studentId, milestoneId, claimedAt: new Date().toISOString() });
    return true;
  } catch (err) {
    if (err.code === 6 || /ALREADY_EXISTS/.test(err.message)) return false;
    throw err;
  }
}

/**
 * "MM-DD" of a date of birth, or null. Stored DOBs are mostly YYYY-MM-DD, but
 * the Add Student form has also written DD/MM/YYYY (Indian order), so both are
 * read as written rather than through `new Date()`, which would take
 * 05/03/2022 as May 3rd and shift a bare ISO date by the server's timezone.
 */
function birthdayMonthDay(dob) {
  const v = String(dob || "").trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[2]}-${m[3]}`;
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

/** Is `today` ("YYYY-MM-DD") this child's birthday? Feb 29 children celebrate Feb 28 in other years. */
function isBirthdayOn(dob, today) {
  const md = birthdayMonthDay(dob);
  if (!md) return false;
  const year = Number(today.slice(0, 4));
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const target = md === "02-29" && !leap ? "02-28" : md;
  return today.slice(5, 10) === target;
}

async function getStudent(studentId) {
  const snap = await db.collection("students").doc(studentId).get();
  if (!snap.exists) return null;
  const d = snap.data();
  // studentName is the canonical field (see studentService); `name` alone left
  // milestones saved with a blank child name.
  return { ...d, id: studentId, name: d.studentName || d.name || `${d.firstName || ""} ${d.lastName || ""}`.trim() };
}

// `words` is a text() result (notificationText.js): the alert in each parent's language.
async function fireMilestoneNotif(studentId, schoolId, words) {
  notifService.notifyAsync(() =>
    notifService.fireForStudent(studentId, schoolId, {
      type:          notifService.TYPES.MILESTONE_ACHIEVED,
      ...words,
      deepLink:      "/parent-journey",
      milestoneFlag: true,
    })
  );
}

// ── checkAttendanceMilestones ─────────────────────────────────────────────────
// First Day / 30 Days / 100 Days. Returns the entries it created (0 or 1).
async function checkAttendanceMilestones({ studentId, schoolId = SCHOOL_ID, date, student }) {
  if (!studentId) throw new Error("studentId required");
  const today = date || schoolToday();
  student = student || await getStudent(studentId);
  if (!student) return [];

  const attSnap = await db.collection("attendance")
    .where("schoolId",  "==", schoolId)
    .where("studentId", "==", studentId)
    .where("status",    "in", ["Present", "Late"])
    .get();
  const attendedCount = attSnap.size;

  const threshold = ATTENDANCE_THRESHOLDS.find(t => t.count === attendedCount);
  if (!threshold) return [];
  // An entry from before claims existed (the manual staff check) still counts.
  if (await milestoneExists(studentId, schoolId, threshold.id)) return [];
  if (!(await claimMilestone(schoolId, studentId, threshold.id))) return [];

  const studentName = student.name;
  const entry = await journeyService.createEntry({
    studentId, studentName,
    kind:              "milestone",
    sourceModule:      "milestones",
    milestoneId:       threshold.id,
    milestoneTitle:    threshold.title,
    milestoneCategory: threshold.category,
    autoDetected:      true,
    momentNote:        `${studentName} has reached a wonderful milestone!`,
    date:              today,
    visibility:        "all_parents",
  }, { schoolId, centerId: student.centerId || "", actorUserId: "milestone_engine" });

  await fireMilestoneNotif(
    studentId, schoolId,
    text("milestoneDays", { milestone: threshold.title, name: studentName }),
  );
  return [entry];
}

// ── checkBirthday ─────────────────────────────────────────────────────────────
// Run each morning by milestoneScheduler.js. Returns the entries it created.
async function checkBirthday({ studentId, schoolId = SCHOOL_ID, date, student }) {
  if (!studentId) throw new Error("studentId required");
  const today = date || schoolToday();
  student = student || await getStudent(studentId);
  if (!student) return [];
  if (!isBirthdayOn(student.dob || student.dateOfBirth, today)) return [];

  const bdayId = `birthday_${today.slice(0, 4)}`;
  if (await milestoneExists(studentId, schoolId, bdayId)) return [];
  if (!(await claimMilestone(schoolId, studentId, bdayId))) return [];

  const studentName = student.name;
  const entry = await journeyService.createEntry({
    studentId, studentName,
    kind:              "milestone",
    sourceModule:      "milestones",
    milestoneId:       bdayId,
    milestoneTitle:    "Happy Birthday! 🎂",
    milestoneCategory: "birthday",
    autoDetected:      true,
    momentNote:        `Wishing ${studentName} a very happy birthday!`,
    date:              today,
    visibility:        "all_parents",
  }, { schoolId, centerId: student.centerId || "", actorUserId: "milestone_engine" });

  await fireMilestoneNotif(studentId, schoolId, text("birthday", { name: studentName }));
  return [entry];
}

// ── checkAutoMilestones ───────────────────────────────────────────────────────
// Both checks at once: what the staff-only POST /api/milestones/check runs.
async function checkAutoMilestones({ studentId, schoolId = SCHOOL_ID, date }) {
  if (!studentId) throw new Error("studentId required");
  const student = await getStudent(studentId);
  if (!student) return [];
  return [
    ...await checkAttendanceMilestones({ studentId, schoolId, date, student }),
    ...await checkBirthday({ studentId, schoolId, date, student }),
  ];
}

// ── onAttendanceMarked ────────────────────────────────────────────────────────
// Called after a register write. Never throws and never delays the caller:
// the attendance mark is the record that matters, the milestone is a bonus.
// Returns the promise so tests can await it; production callers ignore it.
function onAttendanceMarked({ studentId, schoolId, status, date }) {
  if (!studentId || !["Present", "Late"].includes(status)) return Promise.resolve([]);
  return checkAttendanceMilestones({ studentId, schoolId, date })
    .catch((err) => {
      console.error(`[milestones] ${studentId} on ${date}: ${err.message}`);
      return [];
    });
}

// ── createTeacherMilestone ────────────────────────────────────────────────────
// Called by POST /api/milestones to record a teacher-created milestone.
async function createTeacherMilestone(data, { schoolId = SCHOOL_ID, actorUserId = "teacher" } = {}) {
  const {
    studentId, milestoneId = "custom", milestoneTitle,
    milestoneCategory = "general", momentNote = "",
    date, visibility = "all_parents",
  } = data;

  if (!studentId)     throw new Error("studentId is required.");
  if (!milestoneTitle) throw new Error("milestoneTitle is required.");

  const student = await getStudent(studentId);
  const studentName = student?.name || "";
  const centerId    = student?.centerId || "";

  const entry = await journeyService.createEntry({
    studentId, studentName,
    kind:              "milestone",
    sourceModule:      "milestones",
    milestoneId,
    milestoneTitle,
    milestoneCategory,
    autoDetected:      false,
    momentNote,
    date:              date || schoolToday(),
    visibility,
  }, { schoolId, centerId, actorUserId });

  await fireMilestoneNotif(
    studentId, schoolId,
    text("milestone", { title: milestoneTitle, note: momentNote, _variant: momentNote ? "note" : undefined }),
  );

  return entry;
}

module.exports = {
  checkAutoMilestones, checkAttendanceMilestones, checkBirthday, onAttendanceMarked,
  createTeacherMilestone, isBirthdayOn, TEACHER_MILESTONES, ATTENDANCE_THRESHOLDS,
};
