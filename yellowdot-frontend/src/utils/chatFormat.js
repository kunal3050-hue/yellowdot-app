/**
 * chatFormat.js — display helpers shared by the parent and staff chat screens.
 * Times are shown in school time (IST), whatever the device's zone.
 */
const TZ = "Asia/Kolkata";
const dayKey = d => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d); // YYYY-MM-DD

/**
 * The words and locale the labels are written in. Staff screens use these
 * English defaults; the parent app passes its own language's.
 */
const EN = { locale: "en-IN", today: "Today", yesterday: "Yesterday" };

/** "Today" | "Yesterday" | "Mon, 14 Dec" | "14 Dec 2025" */
export function chatDayLabel(iso, now = new Date(), words = EN) {
  if (!iso) return "";
  const d = new Date(iso);
  const k = dayKey(d);
  if (k === dayKey(now)) return words.today;
  if (k === dayKey(new Date(now.getTime() - 86_400_000))) return words.yesterday;
  const sameYear = k.slice(0, 4) === dayKey(now).slice(0, 4);
  return new Intl.DateTimeFormat(words.locale, sameYear
    ? { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }
    : { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(d);
}

/** "2:30 pm" */
export function chatTime(iso, locale = EN.locale) {
  if (!iso) return "";
  return new Intl.DateTimeFormat(locale, { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** For an inbox row: the time today, else the day. */
export function chatWhen(iso, now = new Date()) {
  const label = chatDayLabel(iso, now);
  return label === "Today" ? chatTime(iso) : label;
}

const ROLE_LABELS = {
  teacher: "Teacher", admin: "Principal", center_owner: "Centre Owner", center_admin: "Centre Admin",
  reception: "Reception", accountant: "Accounts", developer: "Centre", super_admin: "Centre",
};
export const staffRoleLabel = role => ROLE_LABELS[role] || "Staff";

/** Messages from both lists, each once, oldest first. */
export function mergeMessages(a = [], b = []) {
  const byId = new Map([...a, ...b].map(m => [m.id, m]));
  return [...byId.values()].sort((x, y) => (x.createdAt || "").localeCompare(y.createdAt || ""));
}

/** Each message with the day label to show above it, or null when it shares the previous one's day. */
export function withDayDividers(messages = [], now = new Date(), words = EN) {
  let last = "";
  return messages.map(m => {
    const day = chatDayLabel(m.createdAt, now, words);
    const divider = day !== last ? day : null;
    last = day;
    return { m, divider };
  });
}

/**
 * Fetch each photo once. `requested` is a ref'd Set of message ids already
 * asked for; `onPhoto(id, src)` stores the answer.
 */
export function fetchNewPhotos(messages, requested, fetchPhoto, onPhoto) {
  for (const m of messages) {
    if (!m.hasPhoto || requested.has(m.id)) continue;
    requested.add(m.id);
    fetchPhoto(m.id).then(({ photo }) => onPhoto(m.id, photo || "")).catch(() => {});
  }
}
