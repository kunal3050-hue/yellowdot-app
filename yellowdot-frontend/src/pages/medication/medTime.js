/** Days and times of medicine doses, always on the school's clock. */
import { formatDuration } from "../../i18n/values";
import { addDays } from "../lessonPlans/lessonMeta";
import { clockText, dayText, onDay } from "../naps/napTime";

/** "12:30 pm" for a dose's "12:30" */
export const doseClock = time => clockText(onDay("2026-01-01", time));

const minutesOf = hhmm => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

/** How a dose not yet recorded stands today: "40 min late", "Due now", "In 2 h". */
export function standing(t, row, { today, now }) {
  if (row.date !== today) return "";
  if (row.state === "due") return t("meds.states.due");
  const diff = minutesOf(now) - minutesOf(row.time);
  return diff > 0 ? t("meds.late", { d: formatDuration(diff) }) : t("meds.inTime", { d: formatDuration(-diff) });
}

export const isCurrent = (request, today) => request.status === "active" && request.endDate >= today;

/** "Until 3 Jan", "Last day today", "Starts 2 Jan", "Finished 20 Dec" or "Stopped" */
export function courseText(t, lang, request, today) {
  if (request.status !== "active") return t("meds.stopped");
  if (request.endDate < today)     return t("meds.finished", { date: dayText(request.endDate, lang) });
  if (request.startDate > today)   return t("meds.starts", { date: dayText(request.startDate, lang) });
  return request.endDate === today ? t("meds.lastDay") : t("meds.until", { date: dayText(request.endDate, lang) });
}

/** The first dose after today: { request, date, time }, or null. */
export function nextDose(requests, today) {
  const tomorrow = addDays(today, 1);
  return requests
    .filter(r => r.status === "active" && r.endDate >= tomorrow && r.times.length)
    .map(request => ({ request, date: request.startDate > tomorrow ? request.startDate : tomorrow, time: request.times[0] }))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0] || null;
}

export function nextText(t, lang, next, today) {
  const { request, date, time } = next;
  return t(date === addDays(today, 1) ? "meds.nextTomorrow" : "meds.nextOn", {
    name: request.studentName, medicine: request.medicineName, date: dayText(date, lang), time: doseClock(time),
  });
}
