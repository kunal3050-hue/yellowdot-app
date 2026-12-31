/**
 * milestoneScheduler.js — birthday milestones every morning, school day or not
 * ─────────────────────────────────────────────────────────────────────────────
 * Birthdays used to be checked only when a child was marked present, so a
 * birthday on a Sunday, a holiday or a sick day never appeared at all. Once a
 * day, from SEND_FROM in school time, every active child whose birthday it is
 * gets a "Happy Birthday!" entry in their Journey and their parents an alert.
 *
 * ── Once per child and year ──────────────────────────────────────────────────
 * milestoneService.checkBirthday() claims milestoneClaims/…__birthday_{year}
 * before writing, so a restart, a slow tick or a second
 * server never posts twice. `lastDone` only saves re-reading the students
 * every tick once today's pass has finished; it is not what prevents doubles.
 * A server that was down all morning still posts when it comes back, until
 * SEND_UNTIL.
 *
 * Same reasoning as medicationReminders.js for a timer in the process:
 * started from server.js, never by tests (they call runOnce).
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const milestones = require("./milestoneService");
const { jobFailed } = require("./errorMonitor");

const TICK_MS    = 15 * 60 * 1000;
const SEND_FROM  = "08:00";
const SEND_UNTIL = "20:00";

let timer = null;
let lastDone = "";   // the school date whose pass last completed

/** Children still at school. Status is "Active" unless someone changed it. */
function isActive(s) {
  return !s.status || String(s.status).toLowerCase() === "active";
}

/**
 * One pass. `now` and `check` are injectable so the rules can be tested
 * without a clock. Returns the birthday entries it created.
 */
async function runOnce({ now = new Date(), check = milestones.checkBirthday, force = false } = {}) {
  const hhmm = schoolHHMM(now);
  if (!force && (hhmm < SEND_FROM || hhmm >= SEND_UNTIL)) return [];
  const today = schoolToday(now);
  if (!force && lastDone === today) return [];

  const snap = await db.collection("students").get();
  const created = [];
  for (const doc of snap.docs) {
    const d = doc.data();
    if (!d.schoolId || !isActive(d)) continue;
    const dob = d.dob || d.dateOfBirth;
    if (!milestones.isBirthdayOn(dob, today)) continue;
    const student = {
      ...d, id: doc.id,
      name: d.studentName || d.name || `${d.firstName || ""} ${d.lastName || ""}`.trim(),
    };
    try {
      created.push(...await check({ studentId: doc.id, schoolId: d.schoolId, date: today, student }));
    } catch (err) {
      // One child's failure must not cost every later child their birthday.
      console.error(`[milestone-scheduler] birthday for ${doc.id} failed: ${err.message}`); jobFailed("milestone-scheduler", err);
    }
  }
  lastDone = today;
  if (created.length) console.log(`[milestone-scheduler] ${today}: ${created.length} birthday milestone(s)`);
  return created;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) {
    console.error("[milestone-scheduler] pass failed:", err.message); jobFailed("milestone-scheduler", err);
    return [];
  }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  // A deploy after SEND_FROM should not wait 15 minutes for the first pass.
  setTimeout(tick, 5000).unref?.();
  console.log(`[milestone-scheduler] armed — birthdays once a day from ${SEND_FROM}`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

/** Tests only: forget today's completed pass. */
function _reset() { lastDone = ""; }

module.exports = { start, stop, tick, runOnce, _reset, SEND_FROM, SEND_UNTIL, TICK_MS };
