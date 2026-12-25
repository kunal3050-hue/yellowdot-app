/**
 * seedHomeActivitiesDemo.js — demo data for Home activities
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). For stu-001's class (the child
 * of parent@demo.local), this week: two activities sent on Monday, one of
 * them answered by three other families, and one draft not sent yet. Other
 * classes start empty.
 */
const { HOME_LIBRARY } = require("../services/homeActivityLibrary");
const { weekStart } = require("../services/lessonPlanService");

const BY = { id: "demo-teacher", name: "Tina Teacher" };
const PICKS = ["home-feeling-faces", "home-sort-laundry", "home-kitchen-band"];

async function seedHomeActivities({ db, SCHOOL_ID, TODAY_ISO, students }) {
  const kid = students.find(s => s.studentId === "stu-001") || students[0];
  const week = weekStart(TODAY_ISO);
  const batch = db.batch();
  PICKS.forEach((libraryId, i) => {
    const a = HOME_LIBRARY.find(x => x.id === libraryId);
    const at = `${week}T04:0${i}:00.000Z`;
    const sent = i < 2;
    batch.set(db.collection("homeActivities").doc(`demo-home-${i + 1}`), {
      schoolId: SCHOOL_ID, centerId: "", classId: kid.classId, className: kid.class, week,
      title: a.title, learningArea: a.learningArea, durationMins: a.durationMins, materials: a.materials, steps: a.steps,
      libraryId, files: [], status: sent ? "sent" : "draft",
      sentAt: sent ? at : "", sentBy: sent ? BY.id : "", sentByName: sent ? BY.name : "",
      createdAt: at, createdBy: BY.id, createdByName: BY.name, updatedAt: at, updatedBy: BY.id, updatedByName: BY.name,
    });
  });
  const others = students.filter(s => s.classId === kid.classId && s.studentId !== kid.studentId).slice(0, 3);
  others.forEach((s, i) => batch.set(db.collection("homeActivityResponses").doc(`demo-home-1__${s.studentId}`), {
    schoolId: SCHOOL_ID, activityId: "demo-home-1", studentId: s.studentId, week,
    note: i === 0 ? "The angry face made us all laugh!" : "", hasPhoto: false,
    doneAt: `${week}T13:0${i}:00.000Z`, doneBy: `demo-parent-${i}`, doneByName: "Demo Family",
    heart: i === 0, reply: "", repliedAt: "", repliedBy: "", repliedByName: i === 0 ? BY.name : "",
  }));
  await batch.commit();
  return { activities: PICKS.length, responses: others.length };
}

module.exports = { seedHomeActivities };
