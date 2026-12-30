/**
 * schoolRulesService.js — what the Attendance Rules, Care & Hygiene and Parent App settings do
 * ─────────────────────────────────────────────────────────────────────────────
 * The Settings page saves these per school through settingsService; this is the
 * one place they are read. Every control on those tabs has its effect here:
 *
 *   attendance.lateMarking + lateAfter   a gate or QR check-in after that time
 *                                        goes on the register as Late
 *   attendance.minAttendancePercent      which children the attendance reports
 *                                        count as below the minimum
 *   care.everyoneCanCorrect              whoever can open Care & Hygiene may correct
 *                                        and remove entries, not only the roles
 *                                        with its "edit" tick
 *   parent.showAttendance / showFoodMenu / showNapLog
 *                                        whether parents are sent that record
 *
 * A setting the school has never saved keeps the behaviour from before it
 * existed: nobody is marked Late, the minimum is 75%, parents see everything,
 * and correcting care entries needs the "edit" tick.
 */

const { db } = require("../firebaseAdmin");
const settingsSvc = require("./settingsService");
const settingsStore = require("./schoolSettingsStore");
const { schoolHHMM } = require("./medicationReminders");

const DEFAULT_MIN_ATTENDANCE = 75;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const isOn  = v => v === true || v === "true";
const isOff = v => v === false || v === "false";

async function getAttendanceRules(schoolId) {
  const { attendance = {} } = await settingsSvc.getAllSettings(schoolId);
  const pct = Number(attendance.minAttendancePercent);
  return {
    lateAfter: isOn(attendance.lateMarking) && TIME_RE.test(attendance.lateAfter || "") ? attendance.lateAfter : "",
    minAttendance: pct > 0 && pct <= 100 ? pct : DEFAULT_MIN_ATTENDANCE,
  };
}

/**
 * "Late" or "Present" for a child arriving at `at`. A child whose batch starts
 * after the late time is expected later, so that time does not apply to them.
 * Never throws: if the rule cannot be read the child is still checked in.
 */
async function arrivalStatus({ schoolId, studentId, at = new Date() }) {
  try {
    const { lateAfter } = await getAttendanceRules(schoolId);
    if (!lateAfter || schoolHHMM(at) <= lateAfter) return "Present";

    const student = await db.collection("students").doc(studentId).get();
    const batchId = student.exists ? student.data().batchId : "";
    if (batchId) {
      const batch = await db.collection("batches").doc(batchId).get();
      if (batch.exists && batch.data().schoolId === schoolId && (batch.data().startTime || "") > lateAfter) return "Present";
    }
    return "Late";
  } catch (err) {
    console.error(`[school-rules] late rule not applied for ${studentId}: ${err.message}`);
    return "Present";
  }
}

/** Which of the optional records this school lets parents see. */
async function getParentViews(schoolId) {
  const { parent = {} } = await settingsSvc.getAllSettings(schoolId);
  return {
    attendance: !isOff(parent.showAttendance),
    foodMenu:   !isOff(parent.showFoodMenu),
    naps:       !isOff(parent.showNapLog),
  };
}

/** Whether everyone who can open Care & Hygiene may correct and remove entries. */
async function everyoneCanCorrectCare(schoolId) {
  const care = await settingsStore.readSection(schoolId, "care");
  return isOn(care?.everyoneCanCorrect);
}

module.exports = { getAttendanceRules, arrivalStatus, getParentViews, everyoneCanCorrectCare, DEFAULT_MIN_ATTENDANCE };
