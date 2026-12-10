/**
 * Default Staff HR access for the built-in roles.
 *
 * Each HR area has a "self" module (my attendance / leave / payslips /
 * reviews) and a "manage" module (everyone's). Until this existed no built-in
 * role held any of them, so only developer and super_admin could open
 * Attendance, Leave, Payroll or Performance — the self-service pages included.
 *
 *   Owner, Principal  manage all four
 *   Centre admin      manage attendance, leave, performance; own payslips only
 *   Accountant        manage payroll; own attendance, leave, reviews
 *   Teacher, Reception their own records only
 *
 * Anyone who manages an area also gets its self module: the hub and several
 * tabs are keyed on it.
 *
 * Used in three places, which must agree (a module granted in only one of
 * them is invisible locally or in new schools):
 *   • services/roleService.js  SYSTEM_ROLES, for new schools
 *   • scripts/seedEmulator.js  the local demo school
 *   • scripts/grantHrDefaults.js  add-only top-up of existing role documents
 */

const SELF = ["staff_attendance", "staff_leave", "staff_payroll", "staff_performance"];

const grant = (...mods) => Object.fromEntries(mods.map(m => [m, { view: true }]));
const selfAll = () => grant(...SELF);

const HR_ROLE_DEFAULTS = {
  admin:        { ...selfAll(), ...grant("staff_attendance_manage", "staff_leave_manage", "staff_payroll_manage", "staff_performance_manage") },
  center_owner: { ...selfAll(), ...grant("staff_attendance_manage", "staff_leave_manage", "staff_payroll_manage", "staff_performance_manage") },
  center_admin: { ...selfAll(), ...grant("staff_attendance_manage", "staff_leave_manage", "staff_performance_manage") },
  accountant:   { ...selfAll(), ...grant("staff_payroll_manage") },
  teacher:      selfAll(),
  reception:    selfAll(),
};

/** permissions with this role's HR defaults merged in (add-only). */
function withHrDefaults(roleId, permissions = {}) {
  const out = { ...permissions };
  for (const [mod, actions] of Object.entries(HR_ROLE_DEFAULTS[roleId] || {})) {
    out[mod] = { ...(out[mod] || {}), ...actions };
  }
  return out;
}

module.exports = { HR_ROLE_DEFAULTS, withHrDefaults };
