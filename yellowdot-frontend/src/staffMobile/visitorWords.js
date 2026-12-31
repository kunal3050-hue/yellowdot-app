/**
 * visitorWords.js — visitorMeta's words and times in the reader's language,
 * for the staff phone's visitor screen and the visitor forms.
 */
import { typeLabel, isMissed, fmtTime as fmtHHMM } from "../pages/visitors/visitorMeta";
import { SCHOOL_TIMEZONE } from "../utils/schoolDate";
import { formatDay } from "./components/phoneFood";
import { formatDuration } from "../i18n/values";
import { formatTime } from "../i18n/format";

export const typeName = (t, v) => t(`visitors.types.${v}`, { defaultValue: typeLabel(v) });
export const clock = iso => (iso ? formatTime(iso, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: SCHOOL_TIMEZONE }) : "");
export const dayName = ymd => (ymd ? formatDay(ymd, { weekday: "short", day: "numeric", month: "short" }) : "");
/** How long the visit lasted, or has lasted so far. */
export const stayed = (v, now) => formatDuration(Math.max(0, Math.round(((v.signedOutAt ? Date.parse(v.signedOutAt) : now) - Date.parse(v.signedInAt)) / 60000)));
export function whenText(t, v, today) {
  if (v.status === "on_site") {
    return v.day && v.day < today
      ? t("visitors.inAtOn", { time: clock(v.signedInAt), day: dayName(v.day) })
      : t("visitors.inAt", { time: clock(v.signedInAt) });
  }
  if (isMissed(v, today)) return t("visitors.missed", { day: dayName(v.expectedDate) });
  if (v.status === "expected") {
    const day = v.expectedDate === today ? t("ui.today") : dayName(v.expectedDate);
    return v.expectedTime ? t("visitors.dayTime", { day, time: fmtHHMM(v.expectedTime) }) : t("visitors.anyTime", { day });
  }
  if (v.status === "signed_out") return t("visitors.fromTo", { from: clock(v.signedInAt), to: clock(v.signedOutAt) });
  return v.cancelledByName ? t("visitors.cancelledBy", { name: v.cancelledByName }) : t("visitors.cancelled");
}
