/**
 * names.js — the staff phone app's names for modules, areas and roles, in the
 * reader's language (staff.json → modules / areas / roles), falling back to
 * the English label the registry or sidebar gives.
 *
 * Plain functions over i18n.t, so tables and helpers can use them. A component
 * that shows them calls useTranslation("staff") so it re-renders when the
 * language (or the staff file) arrives.
 */
import i18n from "../i18n";
import { ROLE_LABELS } from "../config/permissions";

export const moduleName = (id, fallback) =>
  (id ? i18n.t(`staff:modules.${id}`, { defaultValue: fallback ?? id }) : fallback);

export const areaName = (id, fallback) =>
  (id ? i18n.t(`staff:areas.${id}`, { defaultValue: fallback ?? id }) : fallback);

export const roleName = (role) =>
  (role ? i18n.t(`staff:roles.${role}`, { defaultValue: ROLE_LABELS[role] || role }) : "");
