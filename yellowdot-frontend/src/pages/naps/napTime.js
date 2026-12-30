/** Times of day for naps, always on the school's clock whatever the device says. */
import { SCHOOL_TIMEZONE } from "../../utils/schoolDate";

export const LONG_NAP_MINUTES = 120;
export const MOODS = [
  { value: "Refreshed", emoji: "😊" },
  { value: "Happy",     emoji: "😄" },
  { value: "Calm",      emoji: "😌" },
  { value: "Drowsy",    emoji: "😴" },
  { value: "Cranky",    emoji: "😠" },
];

const show  = new Intl.DateTimeFormat("en-IN", { timeZone: SCHOOL_TIMEZONE, hour: "numeric", minute: "2-digit", hour12: true });
const field = new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// Old records hold a bare UTC time of day rather than a full timestamp.
const instant = (value, day) => {
  const at = new Date(value);
  return isNaN(at) ? new Date(`${day}T${value}Z`) : at;
};

/** "1:15 pm" */
export function clockText(value, day) {
  const at = value ? instant(value, day) : NaN;
  return isNaN(at) ? "" : show.format(at);
}
/** "13:15", for a time field */
export function clockField(value, day) {
  const at = value ? instant(value, day) : NaN;
  return isNaN(at) ? "" : field.format(at);
}
/** A time field's "13:15" on a school day, as a timestamp. India keeps one offset all year. */
export const onDay = (day, hhmm) => new Date(`${day}T${hhmm}:00+05:30`).toISOString();

export function minutesSince(value, day, now) {
  const at = instant(value, day);
  return isNaN(at) ? 0 : Math.max(0, Math.floor((now - at) / 60000));
}
/** Minutes between two time fields; negative when they are the wrong way round. */
export function minutesBetween(from, to) {
  const [a, b] = [from, to].map(s => { const [h, m] = s.split(":").map(Number); return h * 60 + m; });
  return b - a;
}
/** "29 Dec", in the reader's language */
export const dayText = (day, lang) => new Date(`${day}T00:00:00Z`).toLocaleDateString(lang === "en" ? "en-IN" : `${lang}-IN`, { timeZone: "UTC", day: "numeric", month: "short" });
