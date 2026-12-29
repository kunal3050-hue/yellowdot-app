/**
 * RecentActivity.jsx — Home's short list of what was done today
 *
 * Arrivals and departures, meals, naps, medicines, care entries, incidents and
 * visitors, newest first. Five show, the rest a few at a time: the owner wants Home kept
 * short. Meals are logged a class at a time, so each meal is one row per class.
 * Each source is the same read its own page uses, and is skipped for someone who
 * cannot open that page. A source that fails drops its rows, never the whole list.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Heart, IdCard, LogIn, LogOut, Moon, Pill, Sun, Utensils } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import attendanceService from "../../services/attendanceService";
import { getCareHistory } from "../../services/careService";
import { getIncidents } from "../../services/incidentService";
import foodConsumptionService from "../../services/foodConsumptionService";
import napService from "../../services/napService";
import medicationService from "../../services/medicationService";
import visitorService from "../../services/visitorService";
import { schoolToday } from "../../utils/schoolDate";
import { formatTime } from "../../i18n/format";
import { formatDuration, translateValue } from "../../i18n/values";
import "./homeFeed.css";

const FIRST = 5;
const STEP = 10;

/** checkIn/checkOut hold a bare UTC clock time, or a full timestamp on some rows. */
const instant = (at, time, date) => at || (!time || time.includes("T") ? time : `${date}T${time}Z`);

/** Entries logged for one meal in one class: a single row, timed at the last. */
function mealRow(entries) {
  const e = entries[0];
  const meal = () => translateValue("meal", e.mealType);
  const one = entries.length === 1;
  return {
    id: `meal-${e.mealType}-${e.class}`, Icon: Utensils, tone: "warn",
    at: entries.map(x => x.updatedAt || x.createdAt).sort().pop(),
    title: t => (one
      ? t("activity.meal", { name: e.studentName, meal: meal() })
      : t("activity.mealMany", { meal: meal(), count: entries.length })),
    note: t => (!one ? e.class : e.status === "Ate" ? `${e.quantity} ${e.unit}` : t("meals.didntEat")),
  };
}

// Titles are worded at render time, so they follow a language change.
const SOURCES = [
  ["attendance", async day => {
    const { entries = [] } = await attendanceService.getAttendance({ date: day });
    return entries.flatMap(e => [
      { id: `in-${e.studentId}`, Icon: LogIn, tone: "good", at: instant(e.checkInAt, e.checkIn, e.date || day), note: e.class,
        title: t => t("activity.arrived", { name: e.studentName }) },
      { id: `out-${e.studentId}`, Icon: LogOut, tone: "plain", at: instant(e.checkOutAt, e.checkOut, e.date || day), note: e.class,
        title: t => t("activity.left", { name: e.studentName }) },
    ]);
  }],
  ["care-hygiene", async day => {
    const { records = [] } = await getCareHistory({ date: day, limit: 50 });
    return records.map(r => ({
      id: `care-${r.logId}`, Icon: Heart, tone: "info", at: r.loggedAt || r.createdAt, note: r.notes,
      title: t => t("activity.care", { name: r.studentName, type: translateValue("care", r.type) }),
    }));
  }],
  ["food-consumption", async day => {
    const groups = new Map();
    for (const e of await foodConsumptionService.getConsumption({ date: day })) {
      if (!e.status) continue;
      const key = `${e.mealType}|${e.class}`;
      groups.set(key, [...(groups.get(key) || []), e]);
    }
    return [...groups.values()].map(mealRow);
  }],
  ["nap-tracker", async day => {
    const naps = await napService.getNapHistory({ date: day });
    return naps.flatMap(n => [
      { id: `nap-${n.napId}`, Icon: Moon, tone: "info", at: instant("", n.startTime, day), note: n.class,
        title: t => t("activity.slept", { name: n.studentName }) },
      { id: `woke-${n.napId}`, Icon: Sun, tone: "good", at: instant("", n.endTime, day),
        note: t => (n.duration == null ? n.class : t("activity.sleptFor", { d: formatDuration(n.duration) })),
        title: t => t("activity.woke", { name: n.studentName }) },
    ]);
  }],
  ["medication", async day => {
    const { rows = [] } = await medicationService.getDay(day);
    return rows.filter(r => r.dose).map(({ doseId, dose }) => {
      const given = dose.status === "given";
      return {
        id: `dose-${doseId}`, Icon: Pill, tone: given ? "good" : "bad", at: dose.recordedAt,
        note: [`${dose.medicineName} ${dose.dosage}`.trim(), dose.note].filter(Boolean).join(" · "),
        title: t => t(given ? "activity.medicineGiven" : "activity.medicineNotGiven", { name: dose.studentName }),
      };
    });
  }],
  ["incidents", async day => {
    const res = await getIncidents({ limit: 20 });
    return (Array.isArray(res) ? res : res?.incidents || [])
      .filter(i => i.createdAt && schoolToday(new Date(i.createdAt)) === day)
      .map(i => ({
        id: `inc-${i.id}`, Icon: AlertTriangle, tone: "bad", at: i.createdAt, note: i.incidentType,
        title: t => t("activity.incident", { name: i.studentName || t("activity.student") }),
      }));
  }],
  ["visitors", async day => {
    const { visits = [] } = await visitorService.list({ from: day, to: day });
    // Someone never signed out on an earlier day is still listed: only today's comings and goings.
    const today = at => (at && schoolToday(new Date(at)) === day ? at : "");
    return visits.flatMap(v => {
      const note = t => [v.purpose, v.hostName && t("visitors.toSee", { name: v.hostName })].filter(Boolean).join(" · ");
      return [
        { id: `visit-in-${v.id}`, Icon: IdCard, tone: "info", at: today(v.signedInAt), note,
          title: t => t("activity.visitorArrived", { name: v.name }) },
        { id: `visit-out-${v.id}`, Icon: IdCard, tone: "plain", at: today(v.signedOutAt), note,
          title: t => t("activity.visitorLeft", { name: v.name }) },
      ];
    });
  }],
];

async function loadToday(can) {
  const day = schoolToday();
  const lists = await Promise.all(SOURCES.filter(([key]) => can(key)).map(([, load]) => load(day).catch(() => [])));
  return lists.flat()
    .filter(x => !isNaN(Date.parse(x.at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// The school's time, whatever zone the phone is set to.
const clock = at => formatTime(new Date(at), { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

export default function RecentActivity() {
  const { t } = useTranslation("staff");
  const { can } = useAuth();
  const [items, setItems] = useState(null);
  const [shown, setShown] = useState(FIRST);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (!document.hidden) loadToday(can).then(list => { if (!cancelled) setItems(list); });
    };
    load();
    document.addEventListener("visibilitychange", load);   // back to the app: catch up
    return () => { cancelled = true; document.removeEventListener("visibilitychange", load); };
  }, [can]);

  if (items === null || !SOURCES.some(([key]) => can(key))) return null;
  const more = items.length - shown;

  return (
    <section aria-labelledby="yd-ra-title" className="yd-ra">
      <h2 id="yd-ra-title" className="yd-home-title">{t("activity.title")}</h2>
      {items.length === 0 ? <p className="yd-home-clear">{t("activity.empty")}</p> : (
        <ul className="yd-ra-list">
          {items.slice(0, shown).map(({ id, Icon, tone, title, note, at }) => (
            <li key={id}>
              <span className={`yd-sn-icon yd-sn-icon--${tone}`} aria-hidden="true"><Icon size={16} /></span>
              <span className="yd-ra-text">
                <span className="yd-ra-what">{title(t)}</span>
                {note && <span className="yd-ra-note">{typeof note === "function" ? note(t) : note}</span>}
              </span>
              <time dateTime={at}>{clock(at)}</time>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && (
        <button type="button" className="yd-ia-more" onClick={() => setShown(n => n + STEP)}>{t("home.more", { count: more })}</button>
      )}
    </section>
  );
}
