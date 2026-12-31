/**
 * staffChecklistScheduler.js — make today's checklist runs, chase late ones
 * ─────────────────────────────────────────────────────────────────────
 * Every TICK_MS, for each school with an active checklist:
 *
 *   1. make the runs owed today (staffChecklistService.ensureRuns), so a
 *      list exists to be chased even if nobody has opened the app yet;
 *   2. for each open run past its due time:
 *        overdue    from OVERDUE_AFTER_MIN after it: tell the assignees
 *        escalated  from ESCALATE_AFTER_MIN after it: tell the managers
 *                   (everyone holding staff-checklists-manage), one alert
 *                   per school and pass listing what is still open
 *      until STALE_AFTER_MIN: a server that was down does not ring about
 *      yesterday's lists when it comes back.
 *
 * staffChecklistReminders/{runId}__{stage} is created in a transaction
 * before anyone is told, so a restart or a second server never rings twice
 * for the same run and stage. Same reasoning as medicationReminders.js for
 * a timer in the process. Started from server.js, never by tests.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const svc = require("./staffChecklistService");
const staffNotif = require("./staffNotificationService");
const { moduleOpen } = require("./planGate");
const { jobFailed } = require("./errorMonitor");

const TICK_MS            = 5 * 60 * 1000;
const OVERDUE_AFTER_MIN  = 15;
const ESCALATE_AFTER_MIN = 60;
const STALE_AFTER_MIN    = 24 * 60;

let timer = null;
const reminders = () => db.collection("staffChecklistReminders");

/** Which reminders a run due at `dueAt` is owed at `now`. */
function stagesFor(dueAt, now) {
  const late = (now.getTime() - new Date(dueAt).getTime()) / 60000;
  if (late < OVERDUE_AFTER_MIN || late >= STALE_AFTER_MIN) return [];
  return late >= ESCALATE_AFTER_MIN ? ["overdue", "escalated"] : ["overdue"];
}

async function claim(runId, stage, run) {
  const ref = reminders().doc(`${runId}__${stage}`);
  return db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, { runId, stage, schoolId: run.schoolId, title: run.title, sentAt: new Date().toISOString() });
    return true;
  });
}

/**
 * One pass. `now` and `notify` are injectable so the rules can be tested
 * without a clock. Returns what it sent.
 */
async function runOnce({ now = new Date(), notify = staffNotif } = {}) {
  const sent = [];
  const schools = await svc.schoolsWithChecklists();
  for (const schoolId of schools) {
    try {
      if (!(await moduleOpen(schoolId, "STAFF_CHECKLISTS"))) continue;
      await svc.ensureRuns(schoolId, schoolToday(now), { force: true });
      const late = await svc.overdueRuns(schoolId, now);
      const escalate = [];
      for (const run of late) {
        for (const stage of stagesFor(run.dueAt, now)) {
          if (!(await claim(run.id, stage, run))) continue;
          if (stage === "overdue") {
            await notify.checklistOverdue(run);
            sent.push({ runId: run.id, stage });
          } else {
            escalate.push(run);
          }
        }
      }
      if (escalate.length) {
        await notify.checklistEscalated({ schoolId, runs: escalate });
        escalate.forEach(r => sent.push({ runId: r.id, stage: "escalated" }));
      }
    } catch (err) {
      // One school's failure must not silence every later school.
      console.error(`[checklist-scheduler] ${schoolId} failed: ${err.message}`); jobFailed("checklist-scheduler", err);
    }
  }
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) {
    console.error("[checklist-scheduler] pass failed:", err.message); jobFailed("checklist-scheduler", err);
    return [];
  }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  setTimeout(tick, 10000).unref?.();
  console.log(`[checklist-scheduler] armed — every ${TICK_MS / 60000} min, runs + overdue alerts`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { start, stop, tick, runOnce, stagesFor, TICK_MS, OVERDUE_AFTER_MIN, ESCALATE_AFTER_MIN, STALE_AFTER_MIN };
