/**
 * reelIdeaReminders.js — a Monday nudge when a school has a reel ready to make
 * ─────────────────────────────────────────────────────────────────────
 * Every Monday from SEND_FROM to SEND_UNTIL (school time), for each school
 * with staff, look at Reel Maker's ideas (reelSuggestionService.suggestions:
 * consent is taken from the admission form, so only photos with a child whose
 * parent said no in the app are held back). If there is a fresh one, tell
 * everyone who can open Reel Maker, on the bell and on their phone:
 *
 *   - an event or festival idea from the last 7 days, newest first; else
 *   - this week's photos, when there are at least WEEK_MIN of them.
 *
 * Nothing is sent when there is no fresh idea, or when the school already
 * made a reel in the last RECENT_REEL_DAYS days.
 *
 * reelIdeaReminders/{schoolId}__{monday} is created in a transaction before
 * anyone is told, so a restart or a second server never sends twice in a
 * week. A server that was down on Monday morning still sends when it comes
 * back, until SEND_UNTIL; after that the week is skipped, never sent late.
 * Same reasoning as medicationReminders.js for a timer in the process.
 * Started from server.js, never by tests (they call runOnce).
 */

const { db } = require("../firebaseAdmin");
const { jobFailed } = require("./errorMonitor");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const ideas = require("./reelSuggestionService");
const staffNotif = require("./staffNotificationService");
const { moduleOpen } = require("./planGate");

const TICK_MS          = 30 * 60 * 1000;
const SEND_FROM        = "10:00";
const SEND_UNTIL       = "18:00";
const WEEK_MIN         = 3;
const RECENT_REEL_DAYS = 3;

let timer = null;
const claims = () => db.collection("reelIdeaReminders");

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isMonday = iso => new Date(`${iso}T00:00:00Z`).getUTCDay() === 1;

/**
 * Schools with active staff: there is someone to tell. Listed once per school
 * day, since the timer runs every half hour through Monday.
 */
let schoolCache = { day: "", ids: [] };
async function schoolsWithStaff(day) {
  if (schoolCache.day === day) return schoolCache.ids;
  const snap = await db.collection("users").get();
  const ids = new Set();
  snap.docs.forEach(d => {
    const u = d.data();
    if (u.schoolId && u.role && u.role !== "parent" && u.role !== "unknown" && (u.status || "active") === "active") ids.add(u.schoolId);
  });
  schoolCache = { day, ids: [...ids] };
  return schoolCache.ids;
}

/** The idea worth a push this week, or null. */
function pickIdea(list, today) {
  const weekAgo = addDays(today, -6);
  const recent = list
    .filter(s => (s.kind === "event" || s.kind === "festival") && s.to >= weekAgo && s.items.length >= 2)
    .sort((a, b) => b.to.localeCompare(a.to));
  if (recent.length) return recent[0];
  const week = list.find(s => s.kind === "week");
  return week && week.items.length >= WEEK_MIN ? week : null;
}

async function madeReelRecently(schoolId, now) {
  const since = new Date(now.getTime() - RECENT_REEL_DAYS * 86400000).toISOString();
  const snap = await db.collection("reels").where("schoolId", "==", schoolId).get();
  return snap.docs.some(d => {
    const r = d.data();
    return r.status === "ready" && String(r.createdAt || "") >= since;
  });
}

async function claim(schoolId, monday, idea) {
  const ref = claims().doc(`${schoolId}__${monday}`);
  return db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, { schoolId, week: monday, ideaId: idea.id, kind: idea.kind, count: idea.items.length, sentAt: new Date().toISOString() });
    return true;
  });
}

/**
 * One pass. `now`, `notify` and `force` (ignore the day and the hours) are
 * injectable so the rules can be tested without a clock. Returns what it sent.
 */
async function runOnce({ now = new Date(), notify = staffNotif, force = false } = {}) {
  const today = schoolToday(now);
  if (!force) {
    if (!isMonday(today)) return [];
    const hhmm = schoolHHMM(now);
    if (hhmm < SEND_FROM || hhmm >= SEND_UNTIL) return [];
  }
  const sent = [];
  for (const schoolId of await schoolsWithStaff(today)) {
    try {
      if ((await claims().doc(`${schoolId}__${today}`).get()).exists) continue;
      if (!(await moduleOpen(schoolId, "REEL_MAKER"))) continue;
      const { suggestions } = await ideas.suggestions(schoolId, { today });
      const idea = pickIdea(suggestions, today);
      if (!idea) continue;
      if (await madeReelRecently(schoolId, now)) continue;
      if (!(await claim(schoolId, today, idea))) continue;
      const to = await notify.reelIdeas({ schoolId, idea });
      sent.push({ schoolId, ideaId: idea.id, to });
    } catch (err) {
      // One school's failure must not silence every later school.
      console.error(`[reel-ideas] ${schoolId} failed: ${err.message}`); jobFailed("reel-ideas", err);
    }
  }
  if (sent.length) console.log(`[reel-ideas] ${today}: reminded ${sent.length} school(s)`);
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) {
    console.error("[reel-ideas] pass failed:", err.message); jobFailed("reel-ideas", err);
    return [];
  }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  setTimeout(tick, 20000).unref?.();
  console.log(`[reel-ideas] armed — Mondays ${SEND_FROM}–${SEND_UNTIL} school time`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { start, stop, tick, runOnce, pickIdea, isMonday, _clearSchoolCache: () => { schoolCache = { day: "", ids: [] }; }, TICK_MS, SEND_FROM, SEND_UNTIL, WEEK_MIN, RECENT_REEL_DAYS };
