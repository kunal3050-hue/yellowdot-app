/** alertLook.js — a staff alert's icon, colour and age, in the bell and on the phone's Home. */
import { Bell, Building2, CalendarCheck, CalendarClock, CalendarX, CheckCheck, Clapperboard, FileText, IdCard, MessageCircle, Pill, ShieldAlert, ShieldCheck, ShoppingBag, TriangleAlert } from "lucide-react";
import { formatDate, formatTime } from "../../i18n/format";

const LOOK = {
  pickup_approved:       [ShieldCheck,   "good"],
  pickup_rejected:       [ShieldAlert,   "bad"],
  incident_reported:     [TriangleAlert, "warn"],
  incident_acknowledged: [CheckCheck,    "good"],
  leave_requested:       [CalendarClock, "info"],
  leave_approved:        [CalendarCheck, "good"],
  leave_rejected:        [CalendarX,     "bad"],
  leave_cancelled:       [CalendarX,     "plain"],
  document_received:     [FileText,      "info"],
  medication_requested:  [Pill,          "info"],
  medication_stopped:    [Pill,          "bad"],
  medication_due:        [Pill,          "warn"],
  medication_overdue:    [Pill,          "bad"],
  chat_message:          [MessageCircle, "info"],
  visitor_arrived:       [IdCard,        "info"],
  visitor_remarks:       [IdCard,        "warn"],
  store_order_placed:    [ShoppingBag,   "info"],
  reel_ideas:            [Clapperboard,  "info"],
  franchise:             [Building2,     "info"],
  platform_alert:        [TriangleAlert, "bad"],
};

/** [Icon, tone] for an alert. */
export function alertLook(n) {
  const [Icon, tone] = LOOK[n.type] || [Bell, "plain"];
  return [Icon, n.priority === "high" && tone === "warn" ? "bad" : tone];
}

export function alertAge(iso, t) {
  const d = new Date(iso);
  const mins = Math.floor((Date.now() - d) / 60_000);
  if (mins < 1)  return t("bell.justNow");
  if (mins < 60) return t("bell.minsAgo", { count: mins });
  const time = formatTime(d, { hour: "numeric", minute: "2-digit" });
  const day = new Date(); day.setHours(0, 0, 0, 0);
  if (d >= day) return time;
  day.setDate(day.getDate() - 1);
  if (d >= day) return t("bell.yesterdayAt", { time });
  return t("bell.dayAt", { day: formatDate(d, { day: "numeric", month: "short" }), time });
}
