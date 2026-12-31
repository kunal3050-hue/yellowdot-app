/**
 * planGate.js — may a background job act for this school?
 *
 * enforceTenant covers requests. Jobs have none, so they ask here before
 * sending reminders for a module the school's package does not include.
 * If the school cannot be read the job carries on, like enforceTenant.
 */
const tenantSvc = require("./tenantService");
const { planLocks } = require("../platform/features/planAccess");

async function moduleOpen(schoolId, featureKey) {
  try {
    return !planLocks(await tenantSvc.getById(schoolId)).some(l => l.feature === featureKey);
  } catch (err) {
    console.error(`[plan-gate] ${schoolId}: ${err.message}`);
    return true;
  }
}

module.exports = { moduleOpen };
