/**
 * homeActivityReminders.js — one gentle nudge at the weekend
 * ─────────────────────────────────────────────────────────────────────
 * On Saturday and Sunday from SEND_FROM (school time), families who were sent
 * home activities this week and have marked none done get one reminder.
 *
 * Only activities sent before today count, so a class sent on Saturday is
 * reminded on Sunday, not an hour later.
 *
 * homeActivityReminders/{schoolId}__{studentId}__{week} is created before
 * sending: a restart, a second server or the second weekend day finds it and
 * sends nothing. Started from server.js, never by tests (they call runOnce).
 */

const { db } = require("../firebaseAdmin");
const { jobFailed } = require("./errorMonitor");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const lessons = require("./lessonPlanService");
const notif = require("./notificationService");
const { moduleOpen } = require("./planGate");
const { text } = require("./notificationText");

const TICK_MS    = 30 * 60 * 1000;
const SEND_FROM  = "10:00";
const SEND_UNTIL = "19:00";

let timer = null;
let lastDone = "";

const isWeekend = iso => [0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());

async function claim(schoolId, studentId, week) {
  const ref = db.collection("homeActivityReminders").doc(`${schoolId}__${studentId}__${week}`);
  try {
    await ref.create({ schoolId, studentId, week, claimedAt: new Date().toISOString() });
    return true;
  } catch (err) {
    if (err.code === 6 || /ALREADY_EXISTS|already exists/i.test(err.message)) return false;
    throw err;
  }
}

async function defaultSend(child, schoolId, { week, count }) {
  return notif.fireForStudent(child.studentId, schoolId, {
    type: notif.TYPES.HOME_ACTIVITY_REMINDER,
    childId: child.studentId,
    ...text("homeActivityReminder", { name: (child.studentName || "your child").split(" ")[0], count }),
    deepLink: `/parent-home-activities?week=${encodeURIComponent(week)}&child=${encodeURIComponent(child.studentId)}`,
  });
}

/** One pass. `now`, `send` and `force` are injectable for tests. Returns [{ studentId, count }]. */
async function runOnce({ now = new Date(), send = defaultSend, force = false } = {}) {
  const today = schoolToday(now);
  const hhmm = schoolHHMM(now);
  if (!isWeekend(today)) return [];
  if (!force && (hhmm < SEND_FROM || hhmm >= SEND_UNTIL || lastDone === today)) return [];

  const week = lessons.weekStart(today);
  const [actSnap, ansSnap] = await Promise.all([
    db.collection("homeActivities").where("week", "==", week).get(),
    db.collection("homeActivityResponses").where("week", "==", week).get(),
  ]);
  const answered = new Set(ansSnap.docs.map(d => `${d.data().schoolId}__${d.data().studentId}`));
  const classes = new Map();
  for (const d of actSnap.docs) {
    const a = d.data();
    if (a.status !== "sent" || schoolToday(new Date(a.sentAt)) >= today) continue;
    const key = `${a.schoolId}__${a.classId}`;
    const c = classes.get(key) || { schoolId: a.schoolId, id: a.classId, name: a.className, count: 0 };
    c.count++;
    classes.set(key, c);
  }

  const sent = [];
  for (const cls of classes.values()) {
    try {
      if (!(await moduleOpen(cls.schoolId, "HOME_ACTIVITIES"))) continue;
      for (const child of await lessons.childrenOfClass(cls, cls.schoolId)) {
        if (answered.has(`${cls.schoolId}__${child.studentId}`)) continue;
        try {
          if (!(await claim(cls.schoolId, child.studentId, week))) continue;
          await send(child, cls.schoolId, { week, count: cls.count });
          sent.push({ studentId: child.studentId, count: cls.count });
        } catch (err) {
          // One child's failure must not cost every later child their reminder.
          console.error(`[home-activities] ${child.studentId} failed: ${err.message}`); jobFailed("home-activities", err);
        }
      }
    } catch (err) {
      console.error(`[home-activities] class ${cls.id} skipped: ${err.message}`); jobFailed("home-activities", err);
    }
  }
  lastDone = today;
  if (sent.length) console.log(`[home-activities] ${today}: ${sent.length} reminder(s)`);
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) { console.error("[home-activities] pass failed:", err.message); jobFailed("home-activities", err); return []; }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  setTimeout(tick, 25000).unref?.();
  console.log(`[home-activities] armed — weekends from ${SEND_FROM}`);
  return timer;
}

function stop() { if (timer) { clearInterval(timer); timer = null; } }
function _reset() { lastDone = ""; }

module.exports = { start, stop, tick, runOnce, _reset, SEND_FROM, SEND_UNTIL };
