/**
 * medicationReminders.js — tell staff when a medicine dose falls due
 * ─────────────────────────────────────────────────────────────────────
 * A parent's request only keeps a child safe if someone remembers to give
 * the dose. Every few minutes this checks each active request covering
 * today and rings the staff bell (everyone holding the "medication" module
 * in that centre):
 *
 *   due      from DUE_LEAD_MIN before the dose time, while still not overdue
 *   overdue  from OVERDUE_AFTER_MIN after it, if still not recorded, until
 *            STALE_AFTER_MIN (a server that was down all afternoon does
 *            not ring about this morning's doses when it comes back)
 *
 * A dose already recorded (given or not given) is never reminded.
 *
 * ── Once per dose and stage ───────────────────────────────────────────
 * medicationReminders/{doseId}__{due|overdue} is created in a transaction
 * before anyone is told, so a restart, a slow tick or a second server can
 * never ring twice for the same dose. A dose first seen when already
 * overdue gets only the overdue reminder.
 *
 * Doses due at the same time in the same centre go out as one alert.
 *
 * ── Why a timer in the process ────────────────────────────────────────
 * Same reasoning as billingScheduler.js: one container, one runner, ships
 * and rolls back with the code. Started from server.js, never by tests.
 */

const { db } = require("../firebaseAdmin");
const { jobFailed } = require("./errorMonitor");
const { schoolToday, SCHOOL_TIMEZONE } = require("../utils/schoolDate");
const medication = require("./medicationService");
const staffNotif = require("./staffNotificationService");

const TICK_MS           = 3 * 60 * 1000;
const DUE_LEAD_MIN      = 5;
const OVERDUE_AFTER_MIN = 30;
const STALE_AFTER_MIN   = 180;

const reminders = () => db.collection("medicationReminders");

let timer = null;

/** "HH:mm" in school time for an instant. */
function schoolHHMM(d, timeZone = SCHOOL_TIMEZONE) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}
const minutes = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

/** Which reminder a dose at `time` is owed at `nowHHMM`, or null. */
function stageFor(time, nowHHMM) {
  const late = minutes(nowHHMM) - minutes(time);
  if (late >= OVERDUE_AFTER_MIN) return late < STALE_AFTER_MIN ? "overdue" : null;
  if (late >= -DUE_LEAD_MIN) return "due";
  return null;
}

/** Claim a reminder; true only for the one caller that created it. */
async function claim(doseId, stage, dose) {
  const ref = reminders().doc(`${doseId}__${stage}`);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, { doseId, stage, ...dose, sentAt: new Date().toISOString() });
    return true;
  });
}

/**
 * One pass. Exported with `now` and `notify` injectable so the rules can be
 * tested without waiting for a clock. Returns the alerts it sent.
 */
async function runOnce({ now = new Date(), notify = staffNotif.medicationReminder } = {}) {
  const today   = schoolToday(now);
  const nowHHMM = schoolHHMM(now);

  const snap = await db.collection("medicationRequests").where("status", "==", "active").get();
  const groups = new Map();   // schoolId|centerId|time|stage → { ..., doses: [] }

  for (const doc of snap.docs) {
    const req = { id: doc.id, ...doc.data() };
    if (!medication.coversDate(req, today)) continue;
    for (const time of req.times || []) {
      const stage = stageFor(time, nowHHMM);
      if (!stage) continue;
      const doseId = medication.doseId(req.id, today, time);
      if ((await db.collection("medicationDoses").doc(doseId).get()).exists) continue;
      const dose = {
        schoolId: req.schoolId, centerId: req.centerId || "", requestId: req.id, date: today, time,
        studentName: req.studentName || "", medicineName: req.medicineName || "", dosage: req.dosage || "",
      };
      if (!(await claim(doseId, stage, dose))) continue;
      const key = [dose.schoolId, dose.centerId, time, stage].join("|");
      if (!groups.has(key)) groups.set(key, { schoolId: dose.schoolId, centerId: dose.centerId, time, stage, doses: [] });
      groups.get(key).doses.push(dose);
    }
  }

  const sent = [...groups.values()];
  for (const g of sent) await notify(g);
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) {
    // A failed pass must not take the timer with it.
    console.error("[medication-reminders] pass failed:", err.message); jobFailed("medication-reminders", err);
    return [];
  }
}

/** Start the timer; a second call is ignored. unref() so it never holds shutdown. */
function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  console.log(`[medication-reminders] armed — every ${TICK_MS / 60000} min, staff bell and phone push`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { start, stop, tick, runOnce, stageFor, schoolHHMM, TICK_MS, DUE_LEAD_MIN, OVERDUE_AFTER_MIN, STALE_AFTER_MIN };
