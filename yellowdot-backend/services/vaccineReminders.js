/**
 * vaccineReminders.js — tell parents when a vaccine falls due
 * ─────────────────────────────────────────────────────────────────────
 * Once a day, from SEND_FROM in school time, every active child's doses that
 * are not recorded are checked against the school's schedule:
 *
 *   soon      up to DUE_SOON_DAYS before the due date        — once
 *   due       on the due date (or the first pass after it)   — once
 *   overdue   once a week while overdue, for OVERDUE_WEEKS weeks
 *
 * Doses due long before (a child who joined at four with no records) are not
 * pushed: the school's overdue list and the parent's page show them instead.
 * A dose the parent reported, skipped or the school recorded is never pushed.
 *
 * Each child gets at most one alert per kind per day, naming every dose in it.
 *
 * ── Once per dose and kind ──────────────────────────────────────────
 * vaccineReminderClaims/{schoolId}__{studentId}__{code}__{kind} is created
 * before sending; a second server or a restart finds it and sends nothing.
 *
 * Started from server.js, never by tests (they call runOnce).
 */

const { db } = require("../firebaseAdmin");
const { jobFailed } = require("./errorMonitor");
const { schoolToday } = require("../utils/schoolDate");
const { schoolHHMM } = require("./medicationReminders");
const sched = require("./vaccineSchedule");
const svc = require("./vaccinationService");
const notif = require("./notificationService");
const { moduleOpen } = require("./planGate");
const { text } = require("./notificationText");

const TICK_MS       = 15 * 60 * 1000;
const SEND_FROM     = "09:00";
const SEND_UNTIL    = "20:00";
const OVERDUE_WEEKS = 12;

let timer = null;
let lastDone = "";

/** Which reminder a dose due on `dueDate` is owed today, or null. */
function kindFor(dueDate, today) {
  if (!dueDate) return null;
  const d = sched.daysBetween(dueDate, today);       // > 0: past the due date
  if (d < -sched.DUE_SOON_DAYS) return null;
  if (d < 0) return "soon";
  if (d <= sched.OVERDUE_AFTER_DAYS) return "due";
  const week = Math.floor((d - sched.OVERDUE_AFTER_DAYS - 1) / 7);
  return week < OVERDUE_WEEKS ? `overdue_${week}` : null;
}

async function claim(schoolId, studentId, code, kind) {
  const ref = db.collection("vaccineReminderClaims").doc(`${schoolId}__${studentId}__${code}__${kind}`);
  try {
    await ref.create({ schoolId, studentId, code, kind, claimedAt: new Date().toISOString() });
    return true;
  } catch (err) {
    if (err.code === 6 || /ALREADY_EXISTS|already exists/i.test(err.message)) return false;
    throw err;
  }
}

const TEMPLATE = { soon: "vaccineSoon", due: "vaccineDue", overdue: "vaccineOverdue" };
const TYPE_OF = { soon: "VACCINE_DUE", due: "VACCINE_DUE", overdue: "VACCINE_OVERDUE" };

async function defaultSend(student, schoolId, group, doses) {
  const first = doses[0];
  return notif.fireForStudent(student.studentId, schoolId, {
    type: notif.TYPES[TYPE_OF[group]],
    childId: student.studentId,
    ...text(TEMPLATE[group], {
      name: student.studentName, vaccines: doses.map(d => d.name).join(", "),
      dueDate: first.dueDate, count: doses.length,
    }),
    deepLink: "/parent-health",
  });
}

/**
 * One pass. `now` and `send` are injectable for tests. Returns the alerts
 * sent: [{ studentId, group, codes }].
 */
async function runOnce({ now = new Date(), send = defaultSend, force = false } = {}) {
  const hhmm = schoolHHMM(now);
  if (!force && (hhmm < SEND_FROM || hhmm >= SEND_UNTIL)) return [];
  const today = schoolToday(now);
  if (!force && lastDone === today) return [];

  const snap = await db.collection("students").get();
  const bySchool = new Map();
  for (const doc of snap.docs) {
    const d = doc.data();
    if (!d.schoolId || String(d.status || "Active").toLowerCase() !== "active") continue;
    const dob = sched.normaliseDob(d.dob || d.dateOfBirth);
    if (!dob) continue;
    if (!bySchool.has(d.schoolId)) bySchool.set(d.schoolId, []);
    bySchool.get(d.schoolId).push({
      studentId: d.studentId || doc.id, studentName: d.studentName || d.name || "", dob,
    });
  }

  const sent = [];
  for (const [schoolId, kids] of bySchool) {
    if (!(await moduleOpen(schoolId, "VACCINATION"))) continue;
    let schedule, recs;
    try {
      [schedule, recs] = await Promise.all([svc.scheduleFor(schoolId), svc.recordsOfSchool(schoolId)]);
    } catch (err) {
      console.error(`[vaccine-reminders] school ${schoolId} skipped: ${err.message}`); jobFailed("vaccine-reminders", err);
      continue;
    }
    const recsBy = new Map();
    for (const r of recs) { if (!recsBy.has(r.studentId)) recsBy.set(r.studentId, []); recsBy.get(r.studentId).push(r); }

    for (const kid of kids) {
      try {
        const mine = recsBy.get(kid.studentId) || [];
        const rows = svc.vaccineRows(kid, schedule, mine, today);
        // No card entered yet: past doses are unknown, so no "overdue" pushes
        // (the school asks those parents for the card instead).
        const cardEntered = svc.hasCard(mine);
        const groups = { soon: [], due: [], overdue: [] };
        for (const row of rows) {
          if (!["upcoming", "due", "overdue"].includes(row.status)) continue;
          const kind = kindFor(row.dueDate, today);
          if (!kind) continue;
          if (!cardEntered && kind.startsWith("overdue")) continue;
          if (!(await claim(schoolId, kid.studentId, row.code, kind))) continue;
          groups[kind.startsWith("overdue") ? "overdue" : kind].push(row);
        }
        for (const [group, doses] of Object.entries(groups)) {
          if (!doses.length) continue;
          await send(kid, schoolId, group, doses);
          sent.push({ studentId: kid.studentId, group, codes: doses.map(d => d.code) });
        }
      } catch (err) {
        // One child's failure must not cost every later child their reminder.
        console.error(`[vaccine-reminders] ${kid.studentId} failed: ${err.message}`); jobFailed("vaccine-reminders", err);
      }
    }
  }
  lastDone = today;
  if (sent.length) console.log(`[vaccine-reminders] ${today}: ${sent.length} alert(s)`);
  return sent;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) { console.error("[vaccine-reminders] pass failed:", err.message); jobFailed("vaccine-reminders", err); return []; }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  setTimeout(tick, 8000).unref?.();
  console.log(`[vaccine-reminders] armed — once a day from ${SEND_FROM}`);
  return timer;
}

function stop() { if (timer) { clearInterval(timer); timer = null; } }
function _reset() { lastDone = ""; }

module.exports = { start, stop, tick, runOnce, kindFor, claim, _reset, SEND_FROM, SEND_UNTIL, OVERDUE_WEEKS };
