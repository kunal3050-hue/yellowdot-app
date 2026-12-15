/**
 * planLimits.js — how many students and cameras a school has, against its plan
 *
 * Two different kinds of limit, on purpose:
 *   Students — going over the plan's included number is allowed and charged
 *              per student. Admission is only refused when an operator has set
 *              an explicit maxStudents on the school.
 *   Cameras  — refused past the number sold, because each one costs money to
 *              stream. An operator raises cameraAllowance once it is agreed.
 *
 * Schools that are not on a plan are never limited.
 */

const studentSvc = require("./studentService");
const cctvSvc    = require("./cctvService");
const { PLAN_BY_ID, isEnrolled, centreCount, cameraAllowance, quote } = require("../platform/features/plans");

const schoolIdOf = tenant => tenant.tenantId || tenant.id;

async function countStudents(tenant) {
  return (await studentSvc.getAll({ schoolId: schoolIdOf(tenant), status: "Active" })).length;
}

async function countCameras(tenant) {
  return (await cctvSvc.getAll({ schoolId: schoolIdOf(tenant) })).length;
}

/** Null when a student may be added; otherwise the reason. */
async function studentLimitFor(tenant) {
  if (!isEnrolled(tenant) || !tenant.maxStudents) return null;
  if (await countStudents(tenant) < tenant.maxStudents) return null;
  const message = `Your school has reached its limit of ${tenant.maxStudents} students. Contact KUE BOXS Care to raise it.`;
  return { code: "STUDENT_LIMIT_REACHED", message, error: message };
}

/** Null when a camera may be added; otherwise the reason. */
async function cameraLimitFor(tenant) {
  if (!isEnrolled(tenant)) return null;
  const allowance = cameraAllowance(tenant);
  if (await countCameras(tenant) < allowance) return null;
  const message = `Your plan covers ${allowance} cameras. Contact KUE BOXS Care to add more.`;
  return { code: "CAMERA_LIMIT_REACHED", message, error: message };
}

/** Usage and the monthly charge, for the operator console. */
async function planUsage(tenant) {
  const [students, cameras] = await Promise.all([countStudents(tenant), countCameras(tenant)]);
  const enrolled = isEnrolled(tenant);
  const plan     = PLAN_BY_ID[tenant.subscriptionPlan];
  return {
    enrolled,
    students: { used: students, included: enrolled && plan ? plan.students * centreCount(tenant) : null },
    cameras:  { used: cameras,  allowance: enrolled ? cameraAllowance(tenant) : null },
    quote:    quote(tenant, { students }),
  };
}

module.exports = { studentLimitFor, cameraLimitFor, planUsage };
