/**
 * i18n/values.js — translate a value stored as an English word.
 *
 * Some things a parent sees are words saved in the school's data rather than
 * text in the app: a meal type ("Breakfast"), a status ("Ate"), a mood
 * ("Happy"). Known words are translated from parent.json → values.<category>;
 * anything else (a school's own meal name, a free-text note) is shown exactly
 * as it was typed.
 */
import i18n from "./index";

const slug = raw => String(raw).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export function translateValue(category, raw) {
  if (raw === null || raw === undefined || raw === "") return raw;
  return i18n.t(`parent:values.${category}.${slug(raw)}`, { defaultValue: String(raw) });
}

/** "1h 20m" / "45m" in the reader's language. */
export function formatDuration(totalMinutes) {
  const m = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const h = Math.floor(m / 60), r = m % 60;
  if (h && r) return i18n.t("common:time.durationHM", { h, m: r });
  if (h)      return i18n.t("common:time.durationH", { h });
  return i18n.t("common:time.durationM", { m: r });
}

/**
 * A label from a table shared with the staff screens (learning areas, ratings,
 * age groups, weekdays): translated by its id, else the table's English label.
 */
export function labelFor(category, id, fallback) {
  if (!id) return fallback;
  return i18n.t(`parent:values.${category}.${id}`, { defaultValue: fallback ?? String(id) });
}
