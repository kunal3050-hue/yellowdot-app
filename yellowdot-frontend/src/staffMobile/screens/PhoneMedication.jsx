/**
 * PhoneMedication.jsx — Medication Log as a phone screen: the doses still to
 * give, the ones done, and parents' requests. Display only; pages/Medication.jsx
 * owns the data and actions and shows the same confirm dialogs on both layouts.
 */
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import { fmtClock, fmtDateRange, fmtDoseTime, fmtUndo, STATE_LABEL } from "../../services/medicationService";

const NOTE = { overdue: "pu-note--bad", due: "pu-note--wait", given: "pu-note--good", skipped: "pu-note--bad" };

export default function PhoneMedication({
  view, onView, loading, error, onRetry, date, today, onDate, rows, counts,
  canRecord, onRecord, onUndo, requests, requestsLoading, activeCount, showStopped, onShowStopped,
  canStop, onStop, onPhoto,
}) {
  const [pickDay, setPickDay] = useState(false);
  const pending = rows.filter(r => !r.dose);
  const done    = rows.filter(r => r.dose);
  const list    = view === "done" ? done : pending;

  return (
    <div className="pu">
      <MobileBarActions>
        <BarButton icon={CalendarDays} label="Choose day" onClick={() => setPickDay(true)} pressed={date !== today} />
      </MobileBarActions>

      <PhoneTools>
        <Chip label={date === today ? "To give" : "Not recorded"} count={loading ? null : counts.pending}
          alert={counts.overdue > 0} active={view === "doses"} onClick={() => onView("doses")} />
        <Chip label="Done" count={loading ? null : done.length} active={view === "done"} onClick={() => onView("done")} />
        <Chip label="Requests" count={requestsLoading ? null : activeCount} active={view === "requests"} onClick={() => onView("requests")} />
      </PhoneTools>

      {date !== today && view !== "requests" && (
        <p className="pu-lead"><span className="pu-lead-main">Showing {fmtDateRange(date, date)}</span>
          <button className="pu-act pu-act--plain" style={{ height: 32 }} onClick={() => onDate(today)}>Today</button></p>
      )}

      {view === "requests" ? (
        requestsLoading ? <GhostList /> : requests.length === 0 ? <Empty>No medicine requests from parents.</Empty> : (
          <>
            <ul className="pu-list">
              {requests.map(r => (
                <li key={r.id} className="pu-row pu-row--top">
                  <Avatar name={r.studentName} />
                  <div className="pu-info">
                    <div className="pu-name">{r.studentName}</div>
                    <div className="pu-meta" style={{ whiteSpace: "normal" }}>
                      <span className="pu-note">{r.medicineName} · {r.dosage}</span>
                      {r.times.map(fmtDoseTime).join(", ")} · {fmtDateRange(r.startDate, r.endDate)}
                      {r.instructions && <><br />{r.instructions}</>}
                      {r.status === "cancelled" && <span className="pu-note pu-note--bad">Stopped{r.cancelReason ? `: ${r.cancelReason}` : ""}</span>}
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      {r.hasPrescription && <button className="pu-act pu-act--plain" style={{ height: 36 }} onClick={() => onPhoto(r)}>Prescription</button>}
                      {canStop && r.status === "active" && <button className="pu-act pu-act--plain" style={{ height: 36 }} onClick={() => onStop(r)}>Stop</button>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <label className="pu-lead" style={{ justifyContent: "flex-start", gap: 8 }}>
              <input type="checkbox" checked={showStopped} onChange={e => onShowStopped(e.target.checked)} /> Show stopped requests
            </label>
          </>
        )
      ) : loading ? <GhostList /> : error ? (
        <Problem text="Could not load medicines. Check your connection." onRetry={onRetry} />
      ) : list.length === 0 ? (
        <Empty>
          {view === "done" ? "Nothing recorded yet." : rows.length ? "Every dose is recorded." : date === today ? "No medicines are due today." : "No medicines were due on this day."}
        </Empty>
      ) : (
        <ul className="pu-list">
          {list.map((r, i) => (
            <Row key={r.doseId} r={r} header={i === 0 || list[i - 1].time !== r.time} canRecord={canRecord} onRecord={onRecord} onUndo={onUndo} />
          ))}
        </ul>
      )}

      {pickDay && (
        <Sheet title="Choose day" onClose={() => setPickDay(false)}>
          <div className="pu-body">
            <input type="date" className="pu-field" aria-label="Day" value={date} max={today}
              onChange={e => { if (e.target.value) { onDate(e.target.value); setPickDay(false); } }} />
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Row({ r, header, canRecord, onRecord, onUndo }) {
  const q = r.request;
  return (
    <>
      {header && <li className="pu-group">{fmtDoseTime(r.time)}</li>}
      <li className="pu-row pu-row--top">
        <Avatar name={q.studentName} />
        <div className="pu-info">
          <div className="pu-name">{q.studentName}</div>
          <div className="pu-meta" style={{ whiteSpace: "normal" }}>
            <span className="pu-note">{q.medicineName} · {q.dosage}</span>
            {q.instructions && <>{q.instructions}<br /></>}
            {r.dose ? (
              <span className={`pu-note ${NOTE[r.dose.status]}`}>
                {STATE_LABEL[r.dose.status]} at {fmtClock(r.dose.recordedAt)}{r.dose.recordedByName ? ` by ${r.dose.recordedByName}` : ""}
                {r.dose.note ? ` · ${r.dose.note}` : ""}
              </span>
            ) : r.state !== "upcoming" && <span className={`pu-note ${NOTE[r.state]}`}>{STATE_LABEL[r.state]}</span>}
            {(r.undos || []).map(u => <span key={u.id} className="pu-note pu-note--wait">⚠ {fmtUndo(u)}</span>)}
          </div>
          {r.dose && r.canUndo && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="pu-act pu-act--plain" style={{ height: 36 }} onClick={() => onUndo(r)} aria-label={`Undo record for ${q.studentName}`}>Undo</button>
            </div>
          )}
          {!r.dose && canRecord && q.status === "active" && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="pu-act pu-act--in" onClick={() => onRecord(r, "given")} aria-label={`Given to ${q.studentName}`}>Given</button>
              <button className="pu-act pu-act--plain" onClick={() => onRecord(r, "skipped")} aria-label={`Not given to ${q.studentName}`}>Not given</button>
            </div>
          )}
        </div>
      </li>
    </>
  );
}
