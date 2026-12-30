/**
 * incidentMeta.js — what the incident screens share: the stored words, which
 * view a report belongs to, what it needs next, and its dates in the reader's
 * language. No data access.
 */
import { translateValue } from "../../i18n/values";
import { formatTime } from "../../i18n/format";
import { clock, dayName } from "../../staffMobile/visitorWords";
import { SCHOOL_TIMEZONE, schoolDaysAgo, schoolToday } from "../../utils/schoolDate";

/** Most common first: the form shows the first few and keeps the rest behind "More". */
export const TYPES = [
  "Minor Fall", "Bump", "Scratch", "Bite Incident", "Injury", "Allergy Reaction",
  "Conflict Between Children", "Medical Incident", "Lost Child Protocol", "Other",
];
export const LOCATIONS = ["Classroom", "Playground", "Washroom", "Dining Area", "Corridor", "School Bus", "Other"];
export const SEVERITIES = ["low", "medium", "high", "critical"];
/** In order: a report moves along these. */
export const STATUSES = ["open", "under_review", "resolved", "closed"];

export const isSerious = severity => severity === "high" || severity === "critical";
export const needsAction = i => i.status === "open" || i.status === "under_review";
export const waitsForParent = i => !!i.acknowledgementRequired && !i.acknowledged && i.status !== "closed";

/** The views, which are also the counts. A report can be in more than one. */
export const VIEWS = {
  action:   needsAction,
  parent:   waitsForParent,
  resolved: i => i.status === "resolved" || i.status === "closed",
  all:      () => true,
};

/** The one step each status leads to, and the way back (or past a step). */
export const NEXT = { open: "under_review", under_review: "resolved", resolved: "closed" };
export const OTHER = { open: "resolved", under_review: "open", resolved: "open", closed: "open" };

const when = i => `${i.incidentDate || ""}${i.incidentTime || ""}`;
const newestFirst = (a, b) => when(b).localeCompare(when(a));
/** Work to do lists the most serious first; everything else, the newest. */
export function sortReports(list, view) {
  return [...list].sort((a, b) => (view === "action" && SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity)) || newestFirst(a, b));
}

export const typeName = i => translateValue("incidentType", i.incidentType);
export const placeName = i => (i.location === "Other" ? i.locationOther : translateValue("location", i.location));
export const severityName = (t, s) => t(`incidents.severities.${s}`, { defaultValue: s });
export const statusName = (t, s) => t(`incidents.statuses.${s}`, { defaultValue: s });

function dayWord(t, ymd) {
  if (!ymd) return "";
  if (ymd === schoolToday()) return t("common:time.today");
  if (ymd === schoolDaysAgo(1)) return t("common:time.yesterday");
  return ymd.slice(0, 4) === schoolToday().slice(0, 4) ? dayName(ymd) : `${dayName(ymd)} ${ymd.slice(0, 4)}`;
}
/** "Today, 2:05 pm" from the stored date and "14:05". */
export function whenText(t, date, time) {
  const at = time ? formatTime(`2000-01-01T${time}`, { hour: "numeric", minute: "2-digit", hour12: true }) : "";
  return [dayWord(t, date), at].filter(Boolean).join(", ");
}
/** The same for a moment the server recorded. */
export const momentText = (t, iso) => (iso ? `${dayWord(t, schoolToday(new Date(iso)))}, ${clock(iso)}` : "");

/** The clock at the school, as a time field stores it. */
export const timeNow = () => new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
