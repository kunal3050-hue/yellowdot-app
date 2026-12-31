/**
 * enquiryFollowUps.js — the morning nudge for admissions follow-ups (module 37)
 * ─────────────────────────────────────────────────────────────────────
 * An enquiry is only worth something if somebody calls back on the day they
 * said they would. Once a day, from SEND_FROM in school time, each person
 * gets one staff alert counting the open enquiries assigned to them whose
 * follow-up date is today or already past. Enquiries assigned to nobody (or
 * to someone who no longer holds the Admissions page) go to everyone who
 * holds it, as one shared alert.
 *
 * ── Once per person and day ───────────────────────────────────────────
 * enquiryReminders/{schoolId}__{userId | _shared}__{date} is created in a
 * transaction before anyone is told, so a restart, a slow tick or a second
 * server never sends twice. A server that was down all morning still sends
 * when it comes back, until SEND_UNTIL.
 *
 * Same reasoning as medicationReminders.js for a timer in the process:
 * started from server.js, never by tests (they call runOnce).
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const staffNotif = require("./staffNotificationService");
const { moduleOpen } = require("./planGate");
const { OPEN_STAGES } = require("./enquiryService");
const { jobFailed } = require("./errorMonitor");

const TICK_MS    = 15 * 60 * 1000;
const SEND_FROM  = "09:00";
const SEND_UNTIL = "19:00";

const reminders = () => db.collection("enquiryReminders");
let timer = null;

async function claim(schoolId, who, date, counts) {
  const ref = reminders().doc(`${schoolId}__${who}__${date}`);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, { schoolId, who, date, ...counts, sentAt: new Date().toISOString() });
    return true;
  });
}

/**
 * One pass. `now`, `notify` and `holders` are injectable so the rules can be
 * tested without a clock or real role lookups. Returns the alerts it sent.
 */
async function runOnce({
  now = new Date(),
  notify = staffNotif.enquiryFollowUps,
  holders = schoolId => staffNotif.staffWith({ schoolId, routeKey: "admissions" }),
} = {}) {
  const hhmm = schoolHHMM(now);
  if (hhmm < SEND_FROM || hhmm >= SEND_UNTIL) return [];
  const today = schoolToday(now);

  const snap = await db.collection("enquiries").where("stage", "in", OPEN_STAGES).get();
  const bySchool = new Map();   // schoolId → [{ assigneeId, overdue }]
  for (const doc of snap.docs) {
    const e = doc.data();
    if (!e.schoolId || !e.nextFollowUpAt || e.nextFollowUpAt > today) continue;
    if (!bySchool.has(e.schoolId)) bySchool.set(e.schoolId, []);
    bySchool.get(e.schoolId).push({ assigneeId: e.assignedTo?.id || "", overdue: e.nextFollowUpAt < today });
  }

  const sent = [];
  for (const [schoolId, rows] of bySchool) {
    if (!(await moduleOpen(schoolId, "ADMISSIONS"))) continue;
    const allowed = new Set(await holders(schoolId));
    const groups = new Map();   // userId | "_shared" → { due, overdue }
    for (const r of rows) {
      const who = r.assigneeId && allowed.has(r.assigneeId) ? r.assigneeId : "_shared";
      const g = groups.get(who) || { due: 0, overdue: 0 };
      if (r.overdue) g.overdue += 1; else g.due += 1;
      groups.set(who, g);
    }
    for (const [who, counts] of groups) {
      const userIds = who === "_shared" ? [...allowed] : [who];
      if (!userIds.length) continue;
      if (!(await claim(schoolId, who, today, counts))) continue;
      const alert = { schoolId, userIds, ...counts };
      await notify(alert);
      sent.push(alert);
    }
  }
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) {
    console.error("[enquiry-follow-ups] pass failed:", err.message); jobFailed("enquiry-follow-ups", err);
    return [];
  }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  console.log(`[enquiry-follow-ups] armed — once a day from ${SEND_FROM}, staff bell`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { start, stop, tick, runOnce, SEND_FROM, SEND_UNTIL, TICK_MS };
