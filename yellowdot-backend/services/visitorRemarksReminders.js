/**
 * visitorRemarksReminders.js — one nudge for visits left without remarks
 * ─────────────────────────────────────────────────────────────────────
 * A host is asked for remarks when their visitor signs out. If a visit is
 * still open on a later day, the host gets one more alert from SEND_FROM in
 * school time, covering everything they owe, and is not asked again. Nothing
 * is sent on a Sunday. After that the visit stays under Pending on the
 * Visitors page, where a leader can close it.
 *
 * Each visit is claimed (remarksRemindedAt) in a transaction before anyone is
 * told, so a restart or a second server never sends twice.
 *
 * Started from server.js, never by tests (they call runOnce).
 */

const { db } = require("../firebaseAdmin");
const { jobFailed } = require("./errorMonitor");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const staffNotif = require("./staffNotificationService");

const TICK_MS    = 15 * 60 * 1000;
const SEND_FROM  = "09:00";
const SEND_UNTIL = "19:00";

let timer = null;

async function claim(ref, now) {
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const v = snap.exists ? snap.data() : {};
    if (v.remarksState !== "pending" || v.remarksRemindedAt) return false;
    tx.update(ref, { remarksRemindedAt: now.toISOString() });
    return true;
  });
}

/** One pass; `now` and `notify` are injectable for tests. Returns what it sent. */
async function runOnce({ now = new Date(), notify = staffNotif.visitorRemarksReminder } = {}) {
  const hhmm = schoolHHMM(now);
  const today = schoolToday(now);
  const sunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0;
  if (sunday || hhmm < SEND_FROM || hhmm >= SEND_UNTIL) return [];

  const snap = await db.collection("visitorLog").where("remarksState", "==", "pending").get();
  const groups = new Map();   // school and host → { schoolId, hostUserId, visits }
  for (const doc of snap.docs) {
    const v = doc.data();
    if (v.remarksRemindedAt || !v.signedOutAt || schoolToday(new Date(v.signedOutAt)) >= today) continue;
    if (!(await claim(db.collection("visitorLog").doc(doc.id), now))) continue;
    const key = `${v.schoolId}__${v.hostUserId}`;
    if (!groups.has(key)) groups.set(key, { schoolId: v.schoolId, hostUserId: v.hostUserId, visits: [] });
    groups.get(key).visits.push({ id: doc.id, name: v.name });
  }
  const sent = [...groups.values()];
  for (const g of sent) await notify(g);
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) {
    console.error("[visitor-remarks] pass failed:", err.message); jobFailed("visitor-remarks", err);
    return [];
  }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  console.log(`[visitor-remarks] armed — once per visit, the next school day from ${SEND_FROM}, staff bell and push`);
  return timer;
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { start, stop, tick, runOnce };
