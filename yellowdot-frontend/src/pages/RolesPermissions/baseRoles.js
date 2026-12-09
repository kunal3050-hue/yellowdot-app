/**
 * Built-in roles a custom role can be "based on".
 *
 * A person given a custom role signs in as its base role — that is what
 * every role-name check on the server sees — while what they can open comes
 * from the custom role's own permissions. The base is fixed once chosen
 * (the server refuses to change it), because logins store it.
 *
 * Mirrors roleService.BASE_ROLES on the backend.
 */
export const BASE_ROLES = [
  { value: "admin",        label: "Principal" },
  { value: "center_owner", label: "Centre Owner" },
  { value: "center_admin", label: "Centre Admin" },
  { value: "teacher",      label: "Teacher" },
  { value: "accountant",   label: "Accountant" },
  { value: "reception",    label: "Reception" },
];

export const baseRoleLabel = id => BASE_ROLES.find(b => b.value === id)?.label || id || "";

/** The natural base for a copy of `role`: itself if built-in, else its own base. */
export function defaultBaseFor(role) {
  if (!role) return "";
  if (role.isSystem) return BASE_ROLES.some(b => b.value === role.roleId) ? role.roleId : "";
  return role.baseRole || "";
}

export const BASE_ROLE_HINT =
  "People with this role sign in as this built-in role; what they can open comes from this role's own permissions. It can't be changed later.";
