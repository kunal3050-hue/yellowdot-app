/**
 * RecentActivity.jsx — Home's short list of what was done today
 *
 * Arrivals and departures, care entries and incidents, newest first. Five show,
 * the rest a few at a time: the owner wants Home kept short. Each source is the
 * same read its own page uses, and is skipped for someone who cannot open that
 * page. A source that fails drops its rows, never the whole list.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Heart, LogIn, LogOut } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import attendanceService from "../../services/attendanceService";
import { getCareHistory } from "../../services/careService";
import { getIncidents } from "../../services/incidentService";
import { schoolToday } from "../../utils/schoolDate";
import { formatTime } from "../../i18n/format";
import { translateValue } from "../../i18n/values";
import "./homeFeed.css";

const FIRST = 5;
const STEP = 10;

/** checkIn/checkOut hold a bare UTC clock time, or a full timestamp on some rows. */
const instant = (at, time, date) => at || (!time || time.includes("T") ? time : `${date}T${time}Z`);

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
  ["incidents", async day => {
    const res = await getIncidents({ limit: 20 });
    return (Array.isArray(res) ? res : res?.incidents || [])
      .filter(i => i.createdAt && schoolToday(new Date(i.createdAt)) === day)
      .map(i => ({
        id: `inc-${i.id}`, Icon: AlertTriangle, tone: "bad", at: i.createdAt, note: i.incidentType,
        title: t => t("activity.incident", { name: i.studentName || t("activity.student") }),
      }));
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
                {note && <span className="yd-ra-note">{note}</span>}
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
