/**
 * PhoneNaps.jsx — Nap Tracker as a phone screen: who is awake, who is asleep,
 * one tap each. Display only; pages/NapTracker.jsx owns the data and actions
 * and shows the same wake-up sheet on both layouts.
 */
import { useState } from "react";
import { MoreVertical } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";
import { useTranslation } from "react-i18next";
import { formatDuration } from "../../i18n/values";

const LONG_NAP_MINUTES = 120;

export default function PhoneNaps({
  loading, error, onRetry, view, onView, classes, cls, onClass, search, onSearch,
  awake, sleeping, startingId, onStart, onWake,
  history, historyLoading, date, today, onDate, average, fmtTime,
}) {
  const { t } = useTranslation("staff");
  const fmtDur = formatDuration;
  const searchBox = useSearch(search, onSearch, t("naps.search"));
  const [showLog, setShowLog] = useState(false);
  const rows = view === "start" ? awake : sleeping;

  function closeLog() {
    setShowLog(false);
    if (date !== today) onDate(today);
  }

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={MoreVertical} label={t("naps.log")} onClick={() => setShowLog(true)} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label={t("naps.awake")} count={loading ? null : awake.length} active={view === "start"} onClick={() => onView("start")} />
        <Chip label={t("naps.sleeping")} count={loading ? null : sleeping.length} active={view === "wake"} onClick={() => onView("wake")} />
        <ClassSelect classes={classes} value={cls} onChange={onClass} all="All" />
      </PhoneTools>

      {loading ? <GhostList /> : error ? (
        <Problem text={t("naps.loadFailed")} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <Empty>
          {search || cls !== "All" ? t("naps.noMatch") : view === "start" ? (sleeping.length ? t("naps.allAsleep") : t("naps.noStudents")) : t("naps.noneAsleep")}
        </Empty>
      ) : (
        <ul className="pu-list">
          {view === "start" ? awake.map(s => (
            <li key={s.id} className="pu-row">
              <Avatar name={s.name} photo={s.photo} />
              <div className="pu-info"><div className="pu-name">{s.name}</div><div className="pu-meta">{s.cls}</div></div>
              {startingId === s.id ? <span className="pu-busy" role="status" aria-label={t("naps.saving")} />
                : onStart && <button className="pu-act pu-act--out pu-act--end" disabled={!!startingId} onClick={s.start} aria-label={t("naps.startFor", { name: s.name })}>{t("naps.start")}</button>}
            </li>
          )) : sleeping.map(n => (
            <li key={n.id} className="pu-row">
              <Avatar name={n.name} photo={n.photo} />
              <div className="pu-info">
                <div className="pu-name">{n.name}</div>
                <div className="pu-meta">
                  {n.minutes >= LONG_NAP_MINUTES
                    ? <span className="pu-note pu-note--bad">{t("naps.longNap", { d: fmtDur(n.minutes) })}</span>
                    : t("naps.since", { state: n.minutes < 1 ? t("naps.justAsleep") : t("naps.asleepFor", { d: fmtDur(n.minutes) }), time: fmtTime(n.since) })}
                </div>
              </div>
              {onWake && <button className="pu-act pu-act--in pu-act--end" disabled={!!startingId} onClick={n.wake} aria-label={t("naps.wakeFor", { name: n.name })}>{t("naps.wake")}</button>}
            </li>
          ))}
        </ul>
      )}

      {showLog && (
        <Sheet title={t("naps.log")} onClose={closeLog}>
          <div className="pu-body">
            <input type="date" className="pu-field" aria-label={t("naps.date")} value={date} max={today} onChange={e => e.target.value && onDate(e.target.value)} />
            {average > 0 && <span> {t("naps.average", { d: fmtDur(average) })}</span>}
          </div>
          {historyLoading ? <p className="pu-none">{t("naps.loading")}</p> : history.length === 0 ? <p className="pu-none">{t("naps.noneOnDay")}</p> : (
            <ul className="pu-feed">
              {history.map(n => (
                <li key={n.id}>
                  <span><b>{n.name}</b>{n.mood ? ` ${n.mood}` : ""}<br />{n.to ? t("naps.fromTo", { from: fmtTime(n.from), to: fmtTime(n.to) }) : t("naps.stillAsleep", { from: fmtTime(n.from) })}{n.notes ? ` · ${n.notes}` : ""}</span>
                  <time>{n.to ? fmtDur(n.minutes) : ""}</time>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </div>
  );
}
