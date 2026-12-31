/**
 * lessonPlanService.js — Lesson Plans & Curriculum
 * ─────────────────────────────────────────────────────────────────────
 * Teachers plan each week in the app instead of a register on the desk.
 *
 * Three levels of plan, each for one class (or, for the year and month, the
 * whole school):
 *
 *   year   — the academic year (April to March): a theme and focus per month
 *   month  — a theme and what the children should work towards in each
 *            learning area
 *   week   — activities day by day (Monday to Saturday), picked from the
 *            activity library or written in; each is marked done in class.
 *            A week plan is always for one class, because "done" is.
 *
 * There is at most one plan per level, class and period: its id is built from
 * them, so two teachers saving at once write the same document instead of two.
 *
 * The activity library holds built-in activities (STARTER_ACTIVITIES, in this
 * file, read-only) and the school's own. Both are tagged by learning area and
 * age group. A planned activity copies the title, area and duration it needs,
 * so later edits to the library never rewrite a past week.
 *
 * Sharing: a week plan stays with staff until someone shares it; parents of
 * the class then see it in the parent app, with what has been done. Unsharing
 * hides it again.
 *
 * Who does what (routes/lessonPlanRoutes.js enforces the role half):
 *   anyone holding the page   month and week plans, mark done, share, add
 *                             activities and change or remove their own
 *   admin tier (canManage)    also year plans, deleting plans, and changing
 *                             or removing any school activity
 *
 * Collections
 *   lessonPlans/{schoolId}__{level}__{classId|all}__{period}
 *     schoolId, centerId, level, classId ("" = whole school), className,
 *     period ("2026" | "2026-12" | Monday "2026-12-21"), theme, goals, notes,
 *     year:  months: [{ month: "2026-04", theme, focus }]
 *     month: areaGoals: { [area]: text }
 *     week:  days: { mon..sat: [{ id, activityId, title, learningArea,
 *              durationMins, note, done, doneAt, doneBy, doneByName }] },
 *            shared, sharedAt, sharedByName
 *     createdAt/By/ByName, updatedAt/By/ByName
 *   curriculumActivities/{id}
 *     schoolId, title, learningArea, ageGroups[], durationMins, objective,
 *     materials, steps, createdAt/By/ByName, updatedAt/By/ByName
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const crypto = require("node:crypto");
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");

const plans      = () => db.collection("lessonPlans");
const activities = () => db.collection("curriculumActivities");
const nowISO = () => new Date().toISOString();

const LEVELS = ["year", "month", "week"];
const DAYS   = ["mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_LABELS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };

// NCF 2022 (Foundational Stage) domains, split the way preschool timetables are.
const LEARNING_AREAS = [
  { id: "language",        label: "Language & literacy",   emoji: "🗣️" },
  { id: "numeracy",        label: "Early maths",           emoji: "🔢" },
  { id: "evs",             label: "World around us (EVS)", emoji: "🌱" },
  { id: "physical",        label: "Physical & motor",      emoji: "🤸" },
  { id: "socio_emotional", label: "Social & emotional",    emoji: "🤝" },
  { id: "creative",        label: "Art & craft",           emoji: "🎨" },
  { id: "music",           label: "Music & movement",      emoji: "🎵" },
  { id: "sensory",         label: "Sensory play",          emoji: "🖐️" },
];
const AREA_IDS = LEARNING_AREAS.map(a => a.id);

const AGE_GROUPS = [
  { id: "playgroup", label: "Playgroup (2–3)" },
  { id: "nursery",   label: "Nursery (3–4)" },
  { id: "junior_kg", label: "Junior KG (4–5)" },
  { id: "senior_kg", label: "Senior KG (5–6)" },
];
const AGE_IDS = AGE_GROUPS.map(a => a.id);

const MAX_ITEMS_PER_DAY = 12;
const MAX_ACTIVITIES    = 500;
const DATE_RE  = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_RE  = /^\d{4}$/;

class LessonPlanError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "LessonPlanError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().replace(/[ \t]+/g, " ").slice(0, max) : "");
/** Keeps line breaks (steps, goals), trims each line. */
const longText = (v, max) => (typeof v === "string"
  ? v.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)
  : "");
const minutes = v => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 240) : 0;
};
const newId = () => crypto.randomBytes(6).toString("hex");

// ── Dates and periods ────────────────────────────────────────────────

function isRealDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The Monday of the week holding this date. */
function weekStart(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;          // Mon → 0 … Sun → 6
  return addDays(iso, -back);
}

/** The academic year (April start) holding this date: "2026" for Apr 2026–Mar 2027. */
function academicYearOf(iso) {
  const y = Number(iso.slice(0, 4));
  return String(Number(iso.slice(5, 7)) >= 4 ? y : y - 1);
}

/** "2026" → ["2026-04", …, "2027-03"] */
function monthsOfYear(year) {
  const y = Number(year);
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((3 + i) % 12) + 1;
    return `${m >= 4 ? y : y + 1}-${String(m).padStart(2, "0")}`;
  });
}

/** The current periods at the school, for the pages to open on. */
function currentPeriods(today = schoolToday()) {
  return { today, week: weekStart(today), month: today.slice(0, 7), year: academicYearOf(today) };
}

/** Checks a period string for its level; returns it normalised. */
function cleanPeriod(level, period) {
  const p = typeof period === "string" ? period.trim() : "";
  if (level === "year" && YEAR_RE.test(p)) return p;
  if (level === "month" && MONTH_RE.test(p)) return p;
  if (level === "week" && isRealDate(p)) return weekStart(p);
  throw new LessonPlanError("That is not a valid period for this plan.", 400, "BAD_PERIOD");
}

const planId = (schoolId, level, classId, period) => `${schoolId}__${level}__${classId || "all"}__${period}`;

/** The weekday key of a date ("mon".."sat"), or "" for Sunday. */
function dayKeyOf(iso) {
  const i = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  return DAYS[i] || "";
}

// ── Built-in activity library ────────────────────────────────────────
// Short, practical activities for an Indian preschool. Read-only: a school
// that wants a different version copies one into its own library.

const PG = "playgroup", NU = "nursery", JK = "junior_kg", SK = "senior_kg";

const STARTER = [
  // Language & literacy
  ["lib-rhyme-circle", "Rhyme time circle", "language", [PG, NU], 15,
    "Listen to and join in with rhymes; notice words that sound alike.",
    "Picture cards for 3–4 rhymes",
    "Sit in a circle and sing a familiar rhyme with actions.\nSing it again slowly; pause before the rhyming word and let the children fill it in.\nShow a picture card and sing that rhyme together.\nEnd with each child choosing the next rhyme."],
  ["lib-sound-basket", "Letter sound basket", "language", [NU, JK], 20,
    "Hear the first sound of everyday words.",
    "A basket of 6–8 small objects that start with two different sounds",
    "Say the target sound and show its letter.\nTake out one object at a time; the children name it and say its first sound.\nSort the objects into two trays by first sound.\nLet each child find one more thing in the room that starts with the sound."],
  ["lib-picture-talk", "Picture talk", "language", [PG, NU, JK], 15,
    "Build vocabulary and speak in short sentences.",
    "A large picture of a busy scene (market, park, railway station)",
    "Show the picture and ask what the children can see.\nAsk 'what is happening?' and 'what might happen next?'.\nRepeat each answer back as a full sentence.\nCount how many new words the class used."],
  ["lib-story-sequence", "Story sequencing", "language", [JK, SK], 25,
    "Retell a story in order using first, then, next and last.",
    "Four picture cards from a story read aloud earlier",
    "Read or tell the story.\nMix up the cards and lay them out.\nIn small groups, put the cards in order and tell the story using first, then, next, last.\nGroups show and tell their sequence to the class."],
  // Early maths
  ["lib-count-collect", "Count and collect", "numeracy", [PG, NU], 15,
    "Count objects one by one up to 5 (playgroup) or 10 (nursery).",
    "Buttons, blocks or bottle caps; small bowls",
    "Call out a number and show it on your fingers.\nEach child counts that many objects into a bowl, touching each one.\nCheck together by counting aloud.\nChange the number and repeat."],
  ["lib-shape-hunt", "Shape hunt", "numeracy", [NU, JK], 20,
    "Recognise circles, squares, triangles and rectangles in the classroom.",
    "Large cut-out shapes",
    "Show and name each shape; trace it in the air.\nChildren walk around the room to find something with that shape.\nThey bring it, or point to it, and name the shape.\nMake a class chart of what was found."],
  ["lib-pattern-beads", "Pattern beads", "numeracy", [NU, JK, SK], 20,
    "Copy and extend simple AB and ABC patterns.",
    "Large beads in two or three colours; strings",
    "Make an AB pattern (red, blue, red, blue) and say it aloud.\nChildren copy it on their string.\nAsk 'what comes next?' and extend it.\nOlder children make an ABC pattern for a friend to continue."],
  ["lib-number-hopscotch", "Number hopscotch", "numeracy", [JK, SK], 20,
    "Recognise numerals 1–10 and count on.",
    "Chalk, a flat stone or beanbag",
    "Draw a hopscotch grid numbered 1–10.\nA child throws the stone and names the number it lands on.\nThey hop to it, counting aloud.\nAsk 'one more?' and 'one less?' at the landing square."],
  // World around us (EVS)
  ["lib-seed-sprout", "Watch a seed grow", "evs", [NU, JK, SK], 20,
    "Learn that plants need water, sunlight and care.",
    "Moong or rajma seeds, cotton, small cups, water",
    "Show the seeds and talk about where plants come from.\nEach child puts wet cotton and seeds in a cup and labels it.\nKeep the cups by the window; water a little each day.\nDraw what the seed looks like every two days."],
  ["lib-fruit-veg-sort", "Fruit and vegetable sort", "evs", [PG, NU, JK], 15,
    "Name common fruits and vegetables and sort them.",
    "Real or toy fruits and vegetables; two baskets",
    "Show each item; name it, its colour and how it tastes.\nChildren sort them into a fruit basket and a vegetable basket.\nTalk about which ones we eat raw and which are cooked.\nTaste a fruit together (check allergies first)."],
  ["lib-community-helpers", "Community helpers", "evs", [NU, JK, SK], 20,
    "Know the people who help us and what they do.",
    "Picture cards or simple costumes: doctor, postman, farmer, police, sweeper",
    "Show a card and ask who this is and how they help us.\nAct out each helper's work.\nPlay 'Who am I?': describe a helper and let the children guess.\nThank a helper in school (guard, didi) together."],
  ["lib-weather-chart", "Today's weather", "evs", [PG, NU, JK], 10,
    "Notice and describe the weather each day.",
    "A weather chart with sunny, cloudy, rainy and windy symbols",
    "Look out of the window together.\nAsk: is it hot or cold? Can you see the sun or clouds?\nA child moves the marker to today's weather.\nTalk about what we wear in this weather."],
  // Physical & motor
  ["lib-obstacle-course", "Obstacle course", "physical", [PG, NU, JK, SK], 25,
    "Build balance, coordination and confidence in moving.",
    "Mats, hoops, cones, a low bench, a tunnel or table",
    "Set up a short course: crawl, step through hoops, walk the bench, jump.\nShow the route once slowly.\nChildren go one at a time while others cheer.\nChange one station each round."],
  ["lib-playdough", "Playdough squeeze and roll", "physical", [PG, NU], 15,
    "Strengthen fingers and hands for holding a pencil later.",
    "Playdough (atta dough is fine), rollers, cutters",
    "Give each child a ball of dough.\nSqueeze, poke, pinch and roll it into a snake, then a ball.\nCut shapes with cutters.\nCount how many small balls each child can roll."],
  ["lib-tearing-paste", "Tear and paste", "physical", [PG, NU, JK], 20,
    "Use the pincer grip and two hands together.",
    "Old magazines or coloured paper, glue, an outline drawing",
    "Show how to tear paper into small bits with fingertips.\nChildren tear strips, then small pieces.\nThey paste the pieces inside the outline.\nDisplay the finished pictures."],
  ["lib-ball-games", "Throw and catch", "physical", [NU, JK, SK], 20,
    "Throw, catch and roll a ball with control.",
    "Soft balls, a basket",
    "Roll the ball to each child in a circle; they roll it back.\nMove on to two-handed throws and catches in pairs.\nThrow the ball into a basket from a line.\nMove the line back for those who are ready."],
  // Social & emotional
  ["lib-feelings-faces", "Feelings faces", "socio_emotional", [PG, NU, JK], 15,
    "Name feelings and say how we feel.",
    "Cards with happy, sad, angry, scared and surprised faces; a mirror",
    "Show each face; make it together in the mirror.\nAsk when we feel like that.\nEach child picks the card that shows how they feel today.\nTalk about what helps when we feel sad or angry."],
  ["lib-sharing-circle", "Sharing circle", "socio_emotional", [NU, JK, SK], 15,
    "Take turns to speak and listen to friends.",
    "A 'talking object' (soft toy or ball)",
    "Sit in a circle; only the child holding the toy speaks.\nAsk a simple question: what did you eat today? what is your favourite toy?\nPass the toy around.\nThank each friend for sharing."],
  ["lib-helper-roles", "Class helpers", "socio_emotional", [PG, NU, JK, SK], 10,
    "Take responsibility and help others.",
    "A helper chart with picture jobs: line leader, plant waterer, snack helper",
    "Show the helper chart and explain each job.\nChoose helpers for the day.\nHelpers do their job with support.\nAt the end of the day, thank the helpers together."],
  // Art & craft
  ["lib-finger-painting", "Finger painting", "creative", [PG, NU], 20,
    "Explore colour and texture freely.",
    "Washable paints, chart paper, aprons, wet cloths",
    "Give each child two colours.\nLet them paint with fingers and palms.\nAsk what happens when the colours mix.\nDisplay the paintings with each child's name."],
  ["lib-leaf-printing", "Leaf printing", "creative", [NU, JK, SK], 25,
    "Notice shapes in nature and make prints.",
    "Fresh leaves of different shapes, paint, paper",
    "Collect leaves on a short walk.\nPaint the back of a leaf and press it on paper.\nTry different colours and leaf shapes.\nTalk about whose leaf is biggest, smallest, longest."],
  ["lib-paper-plate-mask", "Paper plate animal mask", "creative", [NU, JK, SK], 30,
    "Make a mask and use it to act out a story.",
    "Paper plates, crayons, wool, glue, elastic",
    "Choose an animal from this week's story.\nColour the plate and stick on ears and whiskers.\nAdult cuts eye holes and adds elastic.\nAct out the story wearing the masks."],
  // Music & movement
  ["lib-freeze-dance", "Freeze dance", "music", [PG, NU, JK, SK], 10,
    "Listen carefully and control movement.",
    "Music player",
    "Play music; everyone dances.\nStop the music; everyone freezes like a statue.\nAdd moves: dance like an elephant, a butterfly, a train.\nEnd with slow music and slow movement to calm down."],
  ["lib-rhythm-instruments", "Rhythm band", "music", [NU, JK, SK], 20,
    "Keep a steady beat and play loud and soft.",
    "Shakers, small drums, steel plates and spoons",
    "Hand out instruments.\nClap a beat; children copy it on their instruments.\nPlay loud, then soft; fast, then slow.\nPlay along to a favourite song."],
  ["lib-action-songs", "Action songs", "music", [PG, NU], 10,
    "Move body parts to words and music.",
    "None",
    "Sing an action song (head, shoulders, knees and toes; or a Hindi action song).\nDo the actions slowly first.\nSpeed up as the children get it.\nLet a child lead the actions."],
  // Sensory play
  ["lib-sand-tray", "Sand tray treasure hunt", "sensory", [PG, NU], 15,
    "Explore texture and find hidden objects by touch.",
    "A tray of sand or rice, small toys, scoops",
    "Hide small toys in the tray.\nChildren dig with hands and scoops to find them.\nName each toy found.\nAsk: is the sand soft or rough? dry or wet?"],
  ["lib-feely-bag", "Feely bag", "sensory", [PG, NU, JK], 15,
    "Describe objects by touch: soft, hard, smooth, rough.",
    "A cloth bag; a spoon, sponge, ball, brush, stone",
    "Put one object in the bag.\nA child feels it without looking and describes it.\nThe class guesses what it is.\nTake it out and check."],
  ["lib-water-play", "Sink or float", "sensory", [NU, JK, SK], 20,
    "Predict and test which things sink and which float.",
    "A tub of water; a leaf, stone, spoon, cork, sponge, coin",
    "Show each object and ask: will it sink or float?\nPut it in the water and watch.\nSort them into a sink tray and a float tray.\nTalk about why some things float."],
];

const STARTER_ACTIVITIES = STARTER.map(([id, title, learningArea, ageGroups, durationMins, objective, materials, steps]) => ({
  id, title, learningArea, ageGroups, durationMins, objective, materials, steps, builtIn: true,
}));
const STARTER_BY_ID = Object.fromEntries(STARTER_ACTIVITIES.map(a => [a.id, a]));

// ── Classes and children ─────────────────────────────────────────────

async function listClasses(schoolId) {
  const snap = await db.collection("classes").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(c => (c.status || "Active") === "Active")
    .map(c => ({ id: c.id, name: c.name || c.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function classById(classId, schoolId) {
  if (!classId) return null;
  const doc = await db.collection("classes").doc(String(classId)).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) return null;
  return { id: doc.id, name: doc.data().name || doc.id };
}

/** The school's active children in a class (older children carry only the class name). */
async function childrenOfClass(cls, schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(s => (s.status || "Active") === "Active")
    .filter(s => (s.classId ? s.classId === cls.id : (s.class || "") === cls.name))
    .map(s => ({ studentId: s.studentId || s.id, studentName: s.studentName || "" }));
}

/** A linked child as plans read it: id, name, class. Tolerates docs keyed by studentId. */
async function childById(studentId, schoolId) {
  const id = String(studentId || "");
  if (!id) return null;
  let snap = await db.collection("students").doc(id).get();
  let data = snap.exists ? snap.data() : null;
  if (!data) {
    const q = await db.collection("students").where("studentId", "==", id).limit(1).get();
    data = q.docs[0]?.data() || null;
  }
  if (!data || data.schoolId !== schoolId) return null;
  return { studentId: data.studentId || id, studentName: data.studentName || "", classId: data.classId || "", className: data.class || "" };
}

// ── Activity library ─────────────────────────────────────────────────

function toActivity(id, d) {
  return {
    id,
    title: d.title || "",
    learningArea: d.learningArea || "",
    ageGroups: d.ageGroups || [],
    durationMins: d.durationMins || 0,
    objective: d.objective || "",
    materials: d.materials || "",
    steps: d.steps || "",
    builtIn: false,
    createdBy: d.createdBy || "",
    createdByName: d.createdByName || "",
    updatedAt: d.updatedAt || d.createdAt || "",
  };
}

async function schoolActivities(schoolId) {
  const snap = await activities().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => toActivity(d.id, d.data()));
}

/** Built-in and school activities, the school's first, each group by title. */
async function listActivities(schoolId) {
  const own = (await schoolActivities(schoolId)).sort((a, b) => a.title.localeCompare(b.title));
  return [...own, ...STARTER_ACTIVITIES];
}

async function findActivity(id, schoolId) {
  if (STARTER_BY_ID[id]) return STARTER_BY_ID[id];
  if (!id) return null;
  const doc = await activities().doc(String(id)).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) return null;
  return toActivity(doc.id, doc.data());
}

function cleanActivity(input) {
  const out = {
    title: text(input.title, 120),
    learningArea: AREA_IDS.includes(input.learningArea) ? input.learningArea : "",
    ageGroups: Array.isArray(input.ageGroups) ? [...new Set(input.ageGroups.filter(a => AGE_IDS.includes(a)))] : [],
    durationMins: minutes(input.durationMins),
    objective: longText(input.objective, 500),
    materials: longText(input.materials, 500),
    steps: longText(input.steps, 3000),
  };
  if (!out.title) throw new LessonPlanError("Give the activity a name.", 400, "NEEDS_TITLE");
  if (!out.learningArea) throw new LessonPlanError("Choose a learning area.", 400, "BAD_AREA");
  if (!out.ageGroups.length) throw new LessonPlanError("Choose at least one age group.", 400, "BAD_AGE");
  return out;
}

async function createActivity(input, { schoolId, actor }) {
  const existing = await activities().where("schoolId", "==", schoolId).get();
  if (existing.size >= MAX_ACTIVITIES) throw new LessonPlanError("The activity library is full.", 400, "LIBRARY_FULL");
  const now = nowISO();
  const ref = activities().doc();
  const data = { ...cleanActivity(input || {}), schoolId, createdAt: now, createdBy: actor.id, createdByName: actor.name, updatedAt: now, updatedBy: actor.id, updatedByName: actor.name };
  await ref.set(data);
  return toActivity(ref.id, data);
}

async function ownActivity(id, schoolId, actor, canManage) {
  if (STARTER_BY_ID[id]) throw new LessonPlanError("Built-in activities cannot be changed. Copy it to your library first.", 403, "BUILT_IN");
  const doc = await activities().doc(String(id)).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new LessonPlanError("Activity not found.", 404, "NOT_FOUND");
  if (!canManage && doc.data().createdBy !== actor.id) {
    throw new LessonPlanError("Only the person who added this activity, or the principal, can change it.", 403, "NOT_OWNER");
  }
  return doc;
}

/** Write an activity under a known id unless it is there already. Returns the id. */
async function addOnce(id, input, { schoolId, actor }) {
  if ((await activities().doc(id).get()).exists) return id;
  const existing = await activities().where("schoolId", "==", schoolId).get();
  if (existing.size >= MAX_ACTIVITIES) throw new LessonPlanError("The activity library is full.", 400, "LIBRARY_FULL");
  const now = nowISO();
  await activities().doc(id).set({ ...cleanActivity(input), schoolId, createdAt: now, createdBy: actor.id, createdByName: actor.name, updatedAt: now, updatedBy: actor.id, updatedByName: actor.name });
  return id;
}

async function updateActivity(id, input, { schoolId, actor, canManage }) {
  const doc = await ownActivity(id, schoolId, actor, canManage);
  const data = { ...cleanActivity(input || {}), updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name };
  await activities().doc(doc.id).update(data);
  return toActivity(doc.id, { ...doc.data(), ...data });
}

async function removeActivity(id, { schoolId, actor, canManage }) {
  const doc = await ownActivity(id, schoolId, actor, canManage);
  await activities().doc(doc.id).delete();
  return { deleted: true, id };
}

// ── Plans ────────────────────────────────────────────────────────────

function emptyDays() {
  return Object.fromEntries(DAYS.map(d => [d, []]));
}

function toPlan(id, d) {
  const base = {
    id,
    level: d.level,
    classId: d.classId || "",
    className: d.classId ? (d.className || "") : "Whole school",
    period: d.period,
    theme: d.theme || "",
    goals: d.goals || "",
    notes: d.notes || "",
    createdAt: d.createdAt || "",
    createdByName: d.createdByName || "",
    updatedAt: d.updatedAt || d.createdAt || "",
    updatedByName: d.updatedByName || "",
  };
  if (d.level === "year") base.months = monthsOfYear(d.period).map(m => {
    const row = (d.months || []).find(x => x.month === m) || {};
    return { month: m, theme: row.theme || "", focus: row.focus || "" };
  });
  if (d.level === "month") base.areaGoals = Object.fromEntries(AREA_IDS.map(a => [a, d.areaGoals?.[a] || ""]));
  if (d.level === "week") {
    base.days = { ...emptyDays(), ...(d.days || {}) };
    base.shared = !!d.shared;
    base.sharedAt = d.sharedAt || "";
    base.sharedByName = d.sharedByName || "";
    const items = DAYS.flatMap(k => base.days[k]);
    base.counts = { total: items.length, done: items.filter(i => i.done).length };
  }
  return base;
}

async function getPlanDoc(id, schoolId) {
  const doc = await plans().doc(String(id)).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new LessonPlanError("Plan not found.", 404, "NOT_FOUND");
  return doc;
}

async function getPlan(id, schoolId) {
  const doc = await getPlanDoc(id, schoolId);
  return toPlan(doc.id, doc.data());
}

/**
 * The school's plans for one level and period, every class. With a week, the
 * month and year plans that frame it come along, so the page can show the theme.
 */
async function listPlans(schoolId, { level, period }) {
  if (!LEVELS.includes(level)) throw new LessonPlanError("Choose year, month or week.", 400, "BAD_LEVEL");
  const p = cleanPeriod(level, period);
  const snap = await plans().where("schoolId", "==", schoolId).where("level", "==", level).where("period", "==", p).get();
  const list = snap.docs.map(d => toPlan(d.id, d.data())).sort((a, b) => a.className.localeCompare(b.className));
  return { level, period: p, plans: list };
}

/** The month and year plans that frame a week for a class: class plan first, else the whole-school one. */
async function framingFor(schoolId, classId, weekPeriod) {
  const month = weekPeriod.slice(0, 7);
  const year = academicYearOf(weekPeriod);
  const read = async (level, period) => {
    for (const cid of [classId, ""]) {
      if (cid === undefined) continue;
      const doc = await plans().doc(planId(schoolId, level, cid, period)).get();
      if (doc.exists) return toPlan(doc.id, doc.data());
    }
    return null;
  };
  const [monthPlan, yearPlan] = await Promise.all([read("month", month), read("year", year)]);
  const yearMonth = yearPlan?.months?.find(m => m.month === month) || null;
  return {
    monthTheme: monthPlan?.theme || yearMonth?.theme || "",
    monthGoals: monthPlan?.goals || yearMonth?.focus || "",
    month, year,
  };
}

function cleanItem(raw, existing) {
  const area = AREA_IDS.includes(raw?.learningArea) ? raw.learningArea : "";
  const title = text(raw?.title, 120);
  if (!title) return null;
  const keep = existing && existing.id === raw.id ? existing : null;
  return {
    id: keep ? keep.id : newId(),
    activityId: typeof raw.activityId === "string" ? raw.activityId.slice(0, 60) : "",
    title,
    learningArea: area,
    durationMins: minutes(raw.durationMins),
    note: longText(raw.note, 500),
    // Done is set only through markDone, so an edit never undoes a tick
    // someone else made in class meanwhile.
    done: keep ? !!keep.done : false,
    doneAt: keep ? keep.doneAt || "" : "",
    doneBy: keep ? keep.doneBy || "" : "",
    doneByName: keep ? keep.doneByName || "" : "",
  };
}

function cleanDays(input, existingDays = {}) {
  const out = emptyDays();
  for (const day of DAYS) {
    const list = Array.isArray(input?.[day]) ? input[day] : [];
    if (list.length > MAX_ITEMS_PER_DAY) {
      throw new LessonPlanError(`At most ${MAX_ITEMS_PER_DAY} activities a day.`, 400, "TOO_MANY");
    }
    const prev = Object.fromEntries((existingDays[day] || []).map(i => [i.id, i]));
    out[day] = list.map(raw => cleanItem(raw, prev[raw?.id])).filter(Boolean);
  }
  return out;
}

/**
 * Create or replace the plan for (level, class, period). Year plans need the
 * admin tier; week plans need a class. A caller that is not a school passes
 * its own `classes` (a franchise head office plans by age group).
 */
async function savePlan(input, { schoolId, centerId, actor, canManage, classes }) {
  const level = input?.level;
  if (!LEVELS.includes(level)) throw new LessonPlanError("Choose year, month or week.", 400, "BAD_LEVEL");
  if (level === "year" && !canManage) throw new LessonPlanError("Only the principal or centre admin can change the year plan.", 403, "MANAGE_ONLY");
  const period = cleanPeriod(level, input.period);
  const classId = typeof input.classId === "string" ? input.classId : "";
  if (level === "week" && !classId) throw new LessonPlanError("A week plan is for one class.", 400, "NEEDS_CLASS");
  let cls = null;
  if (classId) {
    cls = classes ? classes.find(c => c.id === classId) : await classById(classId, schoolId);
    if (!cls) throw new LessonPlanError("Class not found.", 404, "BAD_CLASS");
  }

  const id = planId(schoolId, level, classId, period);
  const ref = plans().doc(id);
  const now = nowISO();
  const saved = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const prev = snap.exists ? snap.data() : null;
    const data = {
      schoolId, centerId: prev?.centerId ?? centerId ?? "",
      level, classId, className: cls ? cls.name : "", period,
      theme: text(input.theme, 120),
      goals: longText(input.goals, 2000),
      notes: longText(input.notes, 2000),
      createdAt: prev?.createdAt || now, createdBy: prev?.createdBy || actor.id, createdByName: prev?.createdByName || actor.name,
      updatedAt: now, updatedBy: actor.id, updatedByName: actor.name,
    };
    if (level === "year") {
      const valid = new Set(monthsOfYear(period));
      data.months = (Array.isArray(input.months) ? input.months : [])
        .filter(m => valid.has(m?.month))
        .map(m => ({ month: m.month, theme: text(m.theme, 120), focus: longText(m.focus, 600) }));
    }
    if (level === "month") {
      data.areaGoals = Object.fromEntries(AREA_IDS.map(a => [a, longText(input.areaGoals?.[a], 600)]));
    }
    if (level === "week") {
      data.days = cleanDays(input.days, prev?.days);
      data.shared = !!prev?.shared;
      data.sharedAt = prev?.sharedAt || "";
      data.sharedBy = prev?.sharedBy || "";
      data.sharedByName = prev?.sharedByName || "";
    }
    tx.set(ref, data);
    return data;
  });
  return toPlan(id, saved);
}

async function removePlan(id, { schoolId }) {
  const doc = await getPlanDoc(id, schoolId);
  await plans().doc(doc.id).delete();
  return { deleted: true, id };
}

/** Tick or untick one activity of a week plan. */
async function markDone(id, itemId, { done }, { schoolId, actor }) {
  const ref = plans().doc(String(id));
  const saved = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw new LessonPlanError("Plan not found.", 404, "NOT_FOUND");
    const d = snap.data();
    if (d.level !== "week") throw new LessonPlanError("Only week plans have activities to mark.", 400, "NOT_WEEK");
    const days = { ...emptyDays(), ...(d.days || {}) };
    let found = false;
    for (const day of DAYS) {
      days[day] = (days[day] || []).map(item => {
        if (item.id !== itemId) return item;
        found = true;
        return done
          ? { ...item, done: true, doneAt: nowISO(), doneBy: actor.id, doneByName: actor.name }
          : { ...item, done: false, doneAt: "", doneBy: "", doneByName: "" };
      });
    }
    if (!found) throw new LessonPlanError("That activity is no longer in the plan.", 404, "NO_ITEM");
    tx.update(ref, { days, updatedAt: nowISO() });
    return { ...d, days };
  });
  return toPlan(id, saved);
}

/** Share a week plan with the class's parents, or take it back. Returns the children to tell. */
async function setShared(id, shared, { schoolId, actor }) {
  const doc = await getPlanDoc(id, schoolId);
  const d = doc.data();
  if (d.level !== "week") throw new LessonPlanError("Only week plans are shared with parents.", 400, "NOT_WEEK");
  const items = DAYS.flatMap(k => d.days?.[k] || []);
  if (shared && !items.length) throw new LessonPlanError("Add at least one activity before sharing.", 400, "EMPTY");
  const firstShare = shared && !d.shared && !d.sharedAt;
  const patch = shared
    ? { shared: true, sharedAt: nowISO(), sharedBy: actor.id, sharedByName: actor.name }
    : { shared: false };
  await plans().doc(doc.id).update(patch);
  const plan = toPlan(doc.id, { ...d, ...patch });
  const children = firstShare ? await childrenOfClass({ id: d.classId, name: d.className }, schoolId) : [];
  return { plan, children };
}

/**
 * Copy a week plan to another week and/or other classes. Activities come
 * across unticked; a target week that already has a plan is skipped unless
 * `replace` is set.
 */
async function copyWeek(id, input, ctx) {
  const src = await getPlan(id, ctx.schoolId);
  if (src.level !== "week") throw new LessonPlanError("Only week plans can be copied.", 400, "NOT_WEEK");
  const toPeriod = input?.toPeriod ? cleanPeriod("week", input.toPeriod) : src.period;
  const classIds = Array.isArray(input?.toClassIds) && input.toClassIds.length ? [...new Set(input.toClassIds.map(String))] : [src.classId];
  const copied = [], skipped = [];
  for (const classId of classIds) {
    if (classId === src.classId && toPeriod === src.period) { skipped.push({ classId, reason: "same" }); continue; }
    const target = await plans().doc(planId(ctx.schoolId, "week", classId, toPeriod)).get();
    if (target.exists && !input?.replace && DAYS.some(k => (target.data().days?.[k] || []).length)) {
      skipped.push({ classId, reason: "exists" });
      continue;
    }
    const days = Object.fromEntries(DAYS.map(k => [k, src.days[k].map(({ id: _id, done: _d, doneAt: _a, doneBy: _b, doneByName: _n, ...rest }) => rest)]));
    copied.push(await savePlan({ level: "week", classId, period: toPeriod, theme: src.theme, goals: src.goals, notes: src.notes, days }, ctx));
  }
  return { copied, skipped };
}

// ── Parents ──────────────────────────────────────────────────────────

/**
 * What a parent sees for a week: the shared week plan of the child's class,
 * each activity with its objective from the library, and the month's theme.
 * Nothing about who ticked what.
 */
async function forParent(child, schoolId, weekInput) {
  const week = weekInput ? cleanPeriod("week", weekInput) : weekStart(schoolToday());
  let classId = child.classId;
  if (!classId && child.className) {
    const all = await listClasses(schoolId);
    classId = all.find(c => c.name === child.className)?.id || "";
  }
  const framing = await framingFor(schoolId, classId, week);
  const nav = { week, prevWeek: addDays(week, -7), nextWeek: addDays(week, 7), today: schoolToday() };
  if (!classId) return { ...nav, ...framing, plan: null };
  const doc = await plans().doc(planId(schoolId, "week", classId, week)).get();
  if (!doc.exists || !doc.data().shared) return { ...nav, ...framing, plan: null };
  const d = toPlan(doc.id, doc.data());
  const own = Object.fromEntries((await schoolActivities(schoolId)).map(a => [a.id, a]));
  const objectiveOf = id => (STARTER_BY_ID[id] || own[id])?.objective || "";
  const days = Object.fromEntries(DAYS.map(k => [k, d.days[k].map(i => ({
    id: i.id, title: i.title, learningArea: i.learningArea, durationMins: i.durationMins,
    note: i.note, done: !!i.done, objective: objectiveOf(i.activityId),
  }))]));
  return {
    ...nav, ...framing,
    plan: { id: d.id, className: d.className, theme: d.theme, goals: d.goals, days, counts: d.counts, sharedAt: d.sharedAt },
  };
}

module.exports = {
  LessonPlanError,
  LEVELS, DAYS, DAY_LABELS, LEARNING_AREAS, AGE_GROUPS, STARTER_ACTIVITIES, MAX_ITEMS_PER_DAY,
  weekStart, academicYearOf, monthsOfYear, currentPeriods, cleanPeriod, planId, dayKeyOf, addDays,
  listClasses, childById, childrenOfClass,
  isBuiltIn: id => !!STARTER_BY_ID[id],
  listActivities, findActivity, createActivity, addOnce, updateActivity, removeActivity,
  listPlans, getPlan, framingFor, savePlan, removePlan, markDone, setShared, copyWeek,
  forParent,
};
