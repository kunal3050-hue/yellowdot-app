/**
 * PhoneNaps.jsx — Nap Tracker as a phone screen: who is awake, who is asleep,
 * one tap each. Display only; pages/NapTracker.jsx owns the data and actions
 * and shows the same wake-up sheet on both layouts.
 */
import { useState } from "react";
import { MoreVertical } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";

const LONG_NAP_MINUTES = 120;

export default function PhoneNaps({
  loading, error, onRetry, view, onView, classes, cls, onClass, search, onSearch,
  awake, sleeping, startingId, onStart, onWake,
  history, historyLoading, date, today, onDate, average, fmtTime, fmtDuration,
}) {
  const searchBox = useSearch(search, onSearch, "Student name");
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
        <BarButton icon={MoreVertical} label="Nap log" onClick={() => setShowLog(true)} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label="Awake" count={loading ? null : awake.length} active={view === "start"} onClick={() => onView("start")} />
        <Chip label="Sleeping" count={loading ? null : sleeping.length} active={view === "wake"} onClick={() => onView("wake")} />
        <ClassSelect classes={classes} value={cls} onChange={onClass} all="All" />
      </PhoneTools>

      {loading ? <GhostList /> : error ? (
        <Problem text="Could not load naps. Check your connection." onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <Empty>
          {search || cls !== "All" ? "No students match." : view === "start" ? (sleeping.length ? "Everyone is asleep." : "No students found.") : "No one is asleep right now."}
        </Empty>
      ) : (
        <ul className="pu-list">
          {view === "start" ? awake.map(s => (
            <li key={s.id} className="pu-row">
              <Avatar name={s.name} photo={s.photo} />
              <div className="pu-info"><div className="pu-name">{s.name}</div><div className="pu-meta">{s.cls}</div></div>
              {startingId === s.id ? <span className="pu-busy" role="status" aria-label="Saving" />
                : onStart && <button className="pu-act pu-act--out pu-act--end" disabled={!!startingId} onClick={s.start} aria-label={`Start nap for ${s.name}`}>Start Nap</button>}
            </li>
          )) : sleeping.map(n => (
            <li key={n.id} className="pu-row">
              <Avatar name={n.name} photo={n.photo} />
              <div className="pu-info">
                <div className="pu-name">{n.name}</div>
                <div className="pu-meta">
                  {n.minutes >= LONG_NAP_MINUTES
                    ? <span className="pu-note pu-note--bad">Long nap: {fmtDuration(n.minutes)}</span>
                    : `${n.minutes < 1 ? "Just fell asleep" : `Asleep ${fmtDuration(n.minutes)}`} · since ${fmtTime(n.since)}`}
                </div>
              </div>
              {onWake && <button className="pu-act pu-act--in pu-act--end" disabled={!!startingId} onClick={n.wake} aria-label={`Wake up ${n.name}`}>Wake Up</button>}
            </li>
          ))}
        </ul>
      )}

      {showLog && (
        <Sheet title="Nap log" onClose={closeLog}>
          <div className="pu-body">
            <input type="date" className="pu-field" aria-label="Date" value={date} max={today} onChange={e => e.target.value && onDate(e.target.value)} />
            {average > 0 && <span> Average nap {fmtDuration(average)}</span>}
          </div>
          {historyLoading ? <p className="pu-none">Loading…</p> : history.length === 0 ? <p className="pu-none">No naps on this day.</p> : (
            <ul className="pu-feed">
              {history.map(n => (
                <li key={n.id}>
                  <span><b>{n.name}</b>{n.mood ? ` ${n.mood}` : ""}<br />{fmtTime(n.from)}{n.to ? ` to ${fmtTime(n.to)}` : ", still asleep"}{n.notes ? ` · ${n.notes}` : ""}</span>
                  <time>{n.to ? fmtDuration(n.minutes) : ""}</time>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </div>
  );
}
