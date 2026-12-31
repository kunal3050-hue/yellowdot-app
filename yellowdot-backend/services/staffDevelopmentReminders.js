/**
 * staffDevelopmentReminders.js — training and interview reminders
 * ─────────────────────────────────────────────────────────────────────
 * Every TICK_MS between SEND_FROM and SEND_UNTIL (school time), for each
 * school with trainings or job openings:
 *
 *   - a required training expiring in 30 days, in 7 days, or expired in the
 *     last STALE_DAYS → the employee, once per record and stage
 *   - a training session tomorrow → the invited staff
 *   - an interview today, not yet past → the interviewer
 *   - Mondays: how many required trainings are missing, expired or running
 *     out → the training managers, once a week
 *
 * Only the stage a record is in now is sent: a school that adds a record
 * expiring next week gets the 7-day reminder, not the 30-day one as well.
 *
 * staffDevelopmentReminders/{key} is created in a transaction before anyone
 * is told, so a restart or a second server never sends twice. Same reasoning
 * as medicationReminders.js for a timer in the process. Started from
 * server.js, never by tests (they call runOnce).
 */

const { db } = require("../firebaseAdmin");
const { jobFailed } = require("./errorMonitor");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const training = require("./trainingService");
const hiring = require("./hiringService");
const staffNotif = require("./staffNotificationService");
const { moduleOpen } = require("./planGate");

const TICK_MS    = 30 * 60 * 1000;
const SEND_FROM  = "09:00";
const SEND_UNTIL = "18:00";
const STALE_DAYS = 30;

let timer = null;

/** "expired" | "7" | "30" | null for a record lasting until `expiresOn`. */
function stageFor(expiresOn, today) {
  if (!expiresOn) return null;
  if (expiresOn < today) return expiresOn >= training.addDays(today, -STALE_DAYS) ? "expired" : null;
  if (expiresOn <= training.addDays(today, 7)) return "7";
  return expiresOn <= training.addDays(today, 30) ? "30" : null;
}

async function claim(key, schoolId) {
  const ref = db.collection("staffDevelopmentReminders").doc(key);
  return db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, { schoolId, sentAt: new Date().toISOString() });
    return true;
  });
}

async function schools() {
  const [a, b] = await Promise.all([db.collection("trainings").get(), db.collection("jobOpenings").get()]);
  return [...new Set([...a.docs, ...b.docs].map(d => d.data().schoolId).filter(Boolean))];
}

/** One pass. `now` and `notify` are injectable for tests. Returns what it sent. */
async function runOnce({ now = new Date(), notify = staffNotif } = {}) {
  const today = schoolToday(now);
  const hhmm = schoolHHMM(now);
  if (hhmm < SEND_FROM || hhmm >= SEND_UNTIL) return [];
  const sent = [];
  for (const schoolId of await schools()) {
    try {
      if (!(await moduleOpen(schoolId, "STAFF_DEVELOPMENT"))) continue;
      const once = async (key, send) => {
        if (!(await claim(key, schoolId))) return;
        await send();
        sent.push(key);
      };

      const c = await training.compliance(schoolId, today);
      for (const row of c.rows) {
        // A renewal already sent in needs no chasing.
        const stage = row.recordId && row.userId && !row.waiting ? stageFor(row.expiresOn, today) : null;
        if (stage) await once(`${row.recordId}__${stage}`, () => notify.trainingExpiry({ schoolId, row, stage }));
      }

      const tomorrow = training.addDays(today, 1);
      for (const s of await training.listSessions(schoolId)) {
        if (s.status !== "scheduled" || s.date !== tomorrow) continue;
        await once(`${s.id}__${s.date}`, () => notify.trainingSession("tomorrow", { schoolId, session: s, staffIds: s.staffIds }));
      }

      for (const i of await hiring.upcomingInterviews(schoolId, today, today)) {
        if (!i.interviewerId || i.time <= hhmm) continue;
        await once(`${i.applicantId}_${i.id}__${i.date}`, () => notify.interviewToday({ schoolId, interview: i }));
      }

      const t = c.totals;
      const lacking = t.missing + t.expired;
      const monday = new Date(`${today}T00:00:00Z`).getUTCDay() === 1;
      if (monday && lacking + t.expiring > 0) {
        await once(`${schoolId}__week__${today}`, () => notify.trainingWeekly({ schoolId, lacking, expiring: t.expiring }));
      }
    } catch (err) {
      // One school's failure must not silence every later school.
      console.error(`[staff-development] ${schoolId} failed: ${err.message}`); jobFailed("staff-development", err);
    }
  }
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) {
    console.error("[staff-development] pass failed:", err.message); jobFailed("staff-development", err);
    return [];
  }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  setTimeout(tick, 20000).unref?.();
  console.log(`[staff-development] armed — every ${TICK_MS / 60000} min, training and interview reminders`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { start, stop, tick, runOnce, stageFor };
