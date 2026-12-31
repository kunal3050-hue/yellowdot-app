/**
 * dayBeforeReminders.js — tomorrow's event or parent-teacher meeting
 * ─────────────────────────────────────────────────────────────────────
 * Once a day between SEND_FROM and SEND_UNTIL (school time) parents are told
 * about what is on tomorrow: every event shown in the parent app, to the
 * classes it is for, and each booked meeting slot, to that child's parents.
 * Goes through notificationService, so it is a bell item and a push, and a
 * WhatsApp message where the school has those on.
 *
 * dayBeforeReminders/{kind}__{id}__{studentId}__{date} is created before
 * sending, so a restart or a second server never repeats one; an event moved
 * to another day is reminded again. Started from server.js, never by tests.
 */
const { db } = require("../firebaseAdmin");
const { jobFailed } = require("./errorMonitor");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const notif = require("./notificationService");
const { moduleOpen } = require("./planGate");
const { text } = require("./notificationText");

const TICK_MS    = 30 * 60 * 1000;
const SEND_FROM  = "10:00";
const SEND_UNTIL = "19:00";

let timer = null;

const nextDay = iso => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

async function claim(kind, id, studentId, date, schoolId) {
  try {
    await db.collection("dayBeforeReminders").doc(`${kind}__${id}__${studentId}__${date}`)
      .create({ kind, refId: id, studentId, date, schoolId, claimedAt: new Date().toISOString() });
    return true;
  } catch (err) {
    if (err.code === 6 || /already exists/i.test(err.message)) return false;
    throw err;
  }
}

async function activeStudents(schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => ({ ...d.data(), studentId: d.data().studentId || d.id }))
    .filter(s => String(s.status || "Active").toLowerCase() === "active");
}

/** One pass. `now` and `notify` are injectable for tests. Returns [{ kind, id, studentId }]. */
async function runOnce({ now = new Date(), notify = notif.fireForStudent } = {}) {
  const hhmm = schoolHHMM(now);
  if (hhmm < SEND_FROM || hhmm >= SEND_UNTIL) return [];
  const date = nextDay(schoolToday(now));
  const [events, ptms] = await Promise.all([
    db.collection("events").where("eventDate", "==", date).get(),
    db.collection("ptms").where("meetingDate", "==", date).get(),
  ]);
  const students = new Map();
  const of = async schoolId => {
    if (!students.has(schoolId)) students.set(schoolId, await activeStudents(schoolId));
    return students.get(schoolId);
  };
  const sent = [];
  const tell = async (kind, id, student, schoolId, payload) => {
    try {
      if (!(await claim(kind, id, student.studentId, date, schoolId))) return;
      await notify(student.studentId, schoolId, { childId: student.studentId, ...payload });
      sent.push({ kind, id, studentId: student.studentId });
    } catch (err) {
      console.error(`[day-before] ${kind} ${id} ${student.studentId}: ${err.message}`); jobFailed("day-before", err);
    }
  };

  for (const doc of events.docs) {
    const e = { id: doc.id, ...doc.data() };
    if (!e.schoolId || e.pushToParentApp === false || !(await moduleOpen(e.schoolId, "EVENTS"))) continue;
    for (const s of await of(e.schoolId)) {
      if (e.appliesTo === "selected" && !(e.classIds || []).includes(s.classId)) continue;
      await tell("event", e.id, s, e.schoolId, {
        type: notif.TYPES.EVENT_REMINDER,
        // Brothers and sisters: one WhatsApp per phone for the same event.
        onceKey: `event_${e.id}_${date}`,
        ...text("eventReminder", { title: e.title, date, time: e.startTime, venue: e.venue, _variant: e.startTime ? "time" : undefined }),
        deepLink: "/parent-events",
      });
    }
  }

  for (const doc of ptms.docs) {
    const p = { id: doc.id, ...doc.data() };
    if (!p.schoolId || !(await moduleOpen(p.schoolId, "PTM"))) continue;
    const bookings = await db.collection("ptmBookings").where("ptmId", "==", p.id).get();
    const byId = new Map((await of(p.schoolId)).map(s => [s.studentId, s]));
    for (const b of bookings.docs.map(d => d.data())) {
      const student = byId.get(b.studentId);
      if (b.status !== "confirmed" || !student) continue;
      const slot = b.slotId ? await db.collection("ptmSlots").doc(b.slotId).get() : null;
      const time = slot?.exists ? slot.data().startTime : "";
      await tell("ptm", p.id, student, p.schoolId, {
        type: notif.TYPES.PTM_REMINDER,
        ...text("ptmReminder", {
          name: String(student.studentName || "your child").split(" ")[0], title: p.title, date, time, _variant: time ? "time" : undefined,
        }),
        deepLink: "/parent-ptm",
      });
    }
  }
  if (sent.length) console.log(`[day-before] ${date}: ${sent.length} reminder(s)`);
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) { console.error("[day-before] pass failed:", err.message); jobFailed("day-before", err); return []; }
}
function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  timer.unref?.();
  setTimeout(tick, 30000).unref?.();
  console.log(`[day-before] armed — events and meetings, from ${SEND_FROM} the day before`);
  return timer;
}
function stop() { if (timer) { clearInterval(timer); timer = null; } }

module.exports = { start, stop, tick, runOnce, SEND_FROM, SEND_UNTIL };
