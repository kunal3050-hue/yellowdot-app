/**
 * PhoneTimetable.jsx — Timetable as a phone screen: one class's schedule for
 * a day, with what is on now and the lesson plan activities for each slot.
 * Read-only: timetables are made on a computer. pages/timetable/Timetable.jsx
 * owns the data.
 */
import { useEffect, useState } from "react";
import { CalendarOff, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Chip, Empty, GhostList, PhoneTools, Problem } from "../components/PhoneUI";
import { AREA, DAYS, KIND, addDays, currentSlot, dayKeyOf, fmtTime, nowMinutes } from "../../pages/timetable/timetableMeta";
import { formatDay } from "../components/phoneFood";
import { useTranslation } from "react-i18next";
import { labelFor } from "../../i18n/values";

export default function PhoneTimetable({ classes, classId, onClass, data, onWeek, canEdit, loading, error, onRetry }) {
  const { t } = useTranslation("staff");
  const [day, setDay] = useState("");
  const [now, setNow] = useState(nowMinutes);

  // Open on today when the week holds it, else on Monday.
  const week = data?.week;
  useEffect(() => {
    if (!data) return;
    const todayKey = data.today >= data.week && data.today <= addDays(data.week, 5) ? dayKeyOf(data.today) : "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the day once the week has loaded
    setDay(todayKey || "mon");
  }, [week]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep "now" moving while the screen is open.
  useEffect(() => { const id = setInterval(() => setNow(nowMinutes()), 60_000); return () => clearInterval(id); }, []);

  const row = data?.days?.find(d => d.day === day);
  const isToday = row && row.date === data.today;
  const running = isToday ? currentSlot(row.slots, now) : null;
  const short = d => formatDay(d.date, { weekday: "short" });
  const weekName = w => {
    const end = addDays(w, 5);
    const a = formatDay(w, w.slice(0, 7) === end.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "short" });
    return `${a} – ${formatDay(end, { day: "numeric", month: "short", year: "numeric" })}`;
  };
  const days = (data?.days || []).filter(d => d.day !== "sat" || d.slots.length || d.change);

  return (
    <div className="pu">
      <PhoneTools>
        {classes.length > 1 && (
          <select className="pu-chip pu-chip--class pu-chip--set" value={classId} onChange={e => onClass(e.target.value)} aria-label={t("timetable.class")}>
            {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {days.map(d => (
          <Chip key={d.day} label={d.date === data.today ? t("timetable.todayChip", { day: short(d) }) : short(d)}
            alert={!!d.change} active={day === d.day} onClick={() => setDay(d.day)} />
        ))}
      </PhoneTools>

      {week && (
        <div className="pu-body" style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 0 }}>
          <button className="pu-more" onClick={() => onWeek(data.prevWeek)} aria-label={t("timetable.prevWeek")}><ChevronLeft size={18} /></button>
          <div style={{ flex: 1, textAlign: "center" }}><b>{weekName(week)}</b></div>
          <button className="pu-more" onClick={() => onWeek(data.nextWeek)} aria-label={t("timetable.nextWeek")}><ChevronRight size={18} /></button>
        </div>
      )}

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : !row ? (
        <Empty><p>{t("timetable.noClass")}</p></Empty>
      ) : (
        <>
          {row.change && (
            <p className="pu-meta" style={{ padding: "8px 16px 0", color: row.closed ? "var(--yd-danger)" : "var(--yd-warning, #B45309)", fontWeight: 600 }}>
              {row.closed ? t("timetable.closed", { reason: row.change.reason }) : t("timetable.changed", { reason: row.change.reason })}
            </p>
          )}
          {row.closed ? (
            <Empty><CalendarOff size={28} style={{ opacity: 0.6 }} /><p>{t("timetable.noSchool")}</p></Empty>
          ) : row.slots.length === 0 ? (
            <Empty>
              <p>{t("timetable.nothing", { day: labelFor("day", row.day, DAYS.find(d => d.id === row.day)?.label) })}</p>
              <p>{canEdit ? t("timetable.makeOnComputer") : t("timetable.askAdmin")}</p>
            </Empty>
          ) : (
            <ul className="pu-list">
              {row.slots.map(s => {
                const kind = KIND[s.kind] || KIND.other;
                const area = AREA[s.learningArea];
                const on = running?.id === s.id;
                return (
                  <li key={s.id} className="pu-row" style={on ? { background: "var(--yd-yellow-50, #FFF9E6)" } : undefined}>
                    <div className="pu-open" style={{ cursor: "default", alignItems: "flex-start" }}>
                      <span aria-hidden="true" style={{
                        width: 62, flex: "0 0 auto", fontSize: 12, fontWeight: 700, color: "var(--yd-text-muted)", paddingTop: 2, lineHeight: 1.4, whiteSpace: "nowrap",
                      }}>{fmtTime(s.start)}<br />{fmtTime(s.end)}</span>
                      <span className="pu-info" style={{ borderLeft: `3px solid ${kind.color}`, paddingLeft: 10 }}>
                        <span className="pu-name">{kind.emoji} {s.title}{on && <span style={{ marginLeft: 6, fontSize: 11, color: "var(--yd-success)" }}>● {t("timetable.now")}</span>}</span>
                        {area && <span className="pu-meta">{area.emoji} {labelFor("area", area.id, area.label)}</span>}
                        {s.note && <span className="pu-meta">{s.note}</span>}
                        {s.lessons?.map(i => (
                          <span key={i.id} className="pu-meta" style={{ display: "flex", gap: 4, alignItems: "center" }}>
                            {i.done ? <Check size={12} color="var(--yd-success)" /> : "•"} {i.title}
                          </span>
                        ))}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {row.otherLessons?.length > 0 && (
            <div className="pu-body">
              <p className="pu-meta" style={{ fontWeight: 700 }}>{t("timetable.alsoPlanned")}</p>
              {row.otherLessons.map(i => <p key={i.id} className="pu-meta" style={{ margin: "2px 0" }}>{i.done ? "✓" : "•"} {i.title}</p>)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
