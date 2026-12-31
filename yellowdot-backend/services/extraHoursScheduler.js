/**
 * extraHoursScheduler.js — sweeps daycare check-outs into extra-hours charges
 *
 * attendanceService.checkOut already scans the child at check-out. This pass
 * catches every other way a check-out time lands (bulk marking, edits made
 * later) by re-scanning today and yesterday every 30 minutes for each school
 * that switched the rule on. scanDay is idempotent, so the overlap is free;
 * only charges that are new on a pass push the parent.
 */

const { schoolToday, schoolDaysAgo } = require("../utils/schoolDate");
const svc = require("./extraHoursService");
const { moduleOpen } = require("./planGate");
const { jobFailed } = require("./errorMonitor");

const TICK_MS = 30 * 60 * 1000;
let timer = null;

async function runOnce({ now = new Date() } = {}) {
  const out = [];
  for (const schoolId of await svc.enabledSchools()) {
    try {
      if (!(await moduleOpen(schoolId, "EXTRA_HOURS"))) continue;   // not in the school's package
      for (const day of [schoolDaysAgo(1, now), schoolToday(now)]) {
        const r = await svc.scanDay(schoolId, day);
        svc.notifyNew(schoolId, r.created || []);
        out.push({ schoolId, day, created: (r.created || []).length });
      }
    } catch (err) {
      console.error(`[extra-hours-scheduler] ${schoolId} failed: ${err.message}`); jobFailed("extra-hours-scheduler", err);
    }
  }
  return out;
}

async function tick() {
  try { return await runOnce(); }
  catch (err) { console.error("[extra-hours-scheduler] pass failed:", err.message); jobFailed("extra-hours-scheduler", err); return []; }
}

function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  if (typeof timer.unref === "function") timer.unref();
  setTimeout(tick, 15000).unref?.();
  console.log(`[extra-hours-scheduler] armed — every ${TICK_MS / 60000} min`);
  return timer;
}

function stop() { if (timer) { clearInterval(timer); timer = null; } }

module.exports = { start, stop, tick, runOnce, TICK_MS };
