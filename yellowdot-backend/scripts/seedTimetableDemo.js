/**
 * seedTimetableDemo.js — demo timetables for Timetable
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). A weekly schedule for
 * Butterfly and Sunflower Room (Rainbow Room is left empty, so the
 * "no timetable yet" state shows too), a class day change two days ahead,
 * and a whole-school holiday next week. Slots carry learning areas, so the
 * seeded Butterfly Room lesson plan week shows next to them.
 */

const BY = { updatedBy: "demo-principal", updatedByName: "Priya Principal" };

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** The next Monday–Saturday date on or after `iso`. */
function nextSchoolDay(iso) {
  let d = iso;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() === 0) d = addDays(d, 1);
  return d;
}

let n = 0;
const slot = (start, end, title, kind, learningArea = "", note = "") => ({
  id: `seed${String(++n).padStart(4, "0")}`, start, end, title, kind, learningArea, note,
});

function morningDay(variant) {
  return [
    slot("09:00", "09:15", "Welcome & free play", "play"),
    slot("09:15", "09:35", "Circle time", "activity", "language", "Songs, calendar and weather"),
    slot("09:35", "10:05", variant === "a" ? "Number fun" : "Story & rhymes", "activity", variant === "a" ? "numeracy" : "language"),
    slot("10:05", "10:25", "Snack", "meal"),
    slot("10:25", "10:55", "Outdoor play", "play", "physical"),
    slot("10:55", "11:25", variant === "a" ? "Art & craft" : "Sensory play", "activity", variant === "a" ? "creative" : "sensory"),
    slot("11:25", "11:40", "Wash up & goodbye", "routine"),
  ];
}

async function seedTimetables({ db, SCHOOL_ID, TODAY_ISO }) {
  const now = new Date().toISOString();
  const weekly = {
    mon: morningDay("a"), tue: morningDay("b"), wed: morningDay("a"),
    thu: morningDay("b"), fri: morningDay("a"),
    sat: [slot("09:00", "09:30", "Music & movement", "activity", "physical"), slot("09:30", "10:00", "Show and tell", "activity", "language")],
  };
  const classes = [["cls-butterfly", "Butterfly Room"], ["cls-sunflower", "Sunflower Room"]];
  const batch = db.batch();
  for (const [classId, className] of classes) {
    batch.set(db.collection("timetables").doc(`${SCHOOL_ID}__${classId}`), {
      schoolId: SCHOOL_ID, classId, className, days: weekly, updatedAt: now, ...BY,
    });
  }

  const sportsDay = nextSchoolDay(addDays(TODAY_ISO, 2));
  batch.set(db.collection("timetableChanges").doc(`${SCHOOL_ID}__cls-butterfly__${sportsDay}`), {
    schoolId: SCHOOL_ID, classId: "cls-butterfly", className: "Butterfly Room", date: sportsDay,
    closed: false, reason: "Sports day",
    slots: [slot("09:00", "09:30", "Warm-up games", "play", "physical"), slot("09:30", "10:30", "Races & relays", "activity", "physical", "Parents welcome"), slot("10:30", "11:00", "Medals & snack", "meal")],
    updatedAt: now, ...BY,
  });
  const holiday = nextSchoolDay(addDays(TODAY_ISO, 8));
  batch.set(db.collection("timetableChanges").doc(`${SCHOOL_ID}__all__${holiday}`), {
    schoolId: SCHOOL_ID, classId: "", className: "", date: holiday, closed: true, reason: "School holiday", slots: [],
    updatedAt: now, ...BY,
  });

  // Tara Teacher leads Butterfly Room, so it comes first for her.
  batch.set(db.collection("teacherAllocations").doc("seed-alloc-tara-butterfly"), {
    schoolId: SCHOOL_ID, userId: "demo-teacher", teacherName: "Tara Teacher", teacherRole: "teacher",
    className: "Butterfly Room", classKey: "butterfly room", startTime: "", endTime: "", effectiveDate: "",
    notes: "", status: "Active", createdAt: now, createdBy: "demo-principal", updatedAt: now, updatedBy: "demo-principal",
  });
  await batch.commit();
  return { templates: classes.length, changes: 2 };
}

module.exports = { seedTimetables };
