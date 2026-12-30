/** What can be logged. The ids are stored; yellowdot-backend/services/careService.js holds the same list. */
export const CARE_TYPES = [
  { id: "Urine",          emoji: "💦" },
  { id: "Motion",         emoji: "💩" },
  { id: "Both",           emoji: "💦💩" },
  { id: "Diaper Change",  emoji: "🚼" },
  { id: "Toilet Visit",   emoji: "🚽" },
  { id: "Accident",       emoji: "⚠️" },
  { id: "Water Refilled", emoji: "🥤" },
];
export const careEmoji = type => CARE_TYPES.find(c => c.id === type)?.emoji || "🩺";

/** Entries made with one tap, and still alike, are one line of the log. */
export function groupEntries(records) {
  const groups = new Map();
  for (const r of records) {
    const key = r.batchId ? [r.batchId, r.type, r.loggedAt, r.notes].join("|") : r.logId;
    groups.set(key, [...(groups.get(key) || []), r]);
  }
  return [...groups].map(([key, entries]) => ({ key, entries }));
}
