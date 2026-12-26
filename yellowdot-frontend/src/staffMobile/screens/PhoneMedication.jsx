/**
 * PhoneMedication.jsx — Medication Log as a phone screen: the doses still to
 * give, the ones done, and parents' requests. Display only; pages/Medication.jsx
 * owns the data and actions and shows the same confirm dialogs on both layouts.
 */
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import { fmtDoseTime, STATE_LABEL } from "../../services/medicationService";
import { formatDay } from "../components/phoneFood";
import { formatTime } from "../../i18n/format";
import { useTranslation } from "react-i18next";

// medicationService's words and dates, in the reader's language.
const stateName = (t, s) => t(`meds.states.${s}`, { defaultValue: STATE_LABEL[s] });
const fmtClock = iso => (iso ? formatTime(iso, { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }) : "");
function fmtDateRange(from, to) {
  const f = d => formatDay(d, { day: "numeric", month: "short" });
  return from === to ? f(from) : `${f(from)} – ${f(to)}`;
}
function fmtUndo(t, u) {
  return t("meds.withdrawn", {
    was: stateName(t, u.previousStatus === "given" ? "given" : "skipped").toLowerCase(),
    by: u.recordedByName ? t("meds.by", { name: u.recordedByName }) : "",
    at: u.recordedAt ? t("meds.at", { time: fmtClock(u.recordedAt) }) : "",
    undoneBy: u.undoneByName ? t("meds.by", { name: u.undoneByName }) : "",
    reason: u.reason,
  });
}

const NOTE = { overdue: "pu-note--bad", due: "pu-note--wait", given: "pu-note--good", skipped: "pu-note--bad" };

export default function PhoneMedication({
  view, onView, loading, error, onRetry, date, today, onDate, rows, counts,
  canRecord, onRecord, onUndo, requests, requestsLoading, activeCount, showStopped, onShowStopped,
  canStop, onStop, onPhoto,
}) {
  const { t } = useTranslation("staff");
  const [pickDay, setPickDay] = useState(false);
  const pending = rows.filter(r => !r.dose);
  const done    = rows.filter(r => r.dose);
  const list    = view === "done" ? done : pending;

  return (
    <div className="pu">
      <MobileBarActions>
        <BarButton icon={CalendarDays} label={t("meds.chooseDay")} onClick={() => setPickDay(true)} pressed={date !== today} />
      </MobileBarActions>

      <PhoneTools>
        <Chip label={date === today ? t("meds.toGive") : t("meds.notRecorded")} count={loading ? null : counts.pending}
          alert={counts.overdue > 0} active={view === "doses"} onClick={() => onView("doses")} />
        <Chip label={t("meds.done")} count={loading ? null : done.length} active={view === "done"} onClick={() => onView("done")} />
        <Chip label={t("meds.requests")} count={requestsLoading ? null : activeCount} active={view === "requests"} onClick={() => onView("requests")} />
      </PhoneTools>

      {date !== today && view !== "requests" && (
        <p className="pu-lead"><span className="pu-lead-main">{t("meds.showing", { date: fmtDateRange(date, date) })}</span>
          <button className="pu-act pu-act--plain" style={{ height: 32 }} onClick={() => onDate(today)}>{t("meds.today")}</button></p>
      )}

      {view === "requests" ? (
        requestsLoading ? <GhostList /> : requests.length === 0 ? <Empty>{t("meds.noRequests")}</Empty> : (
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
                      {r.status === "cancelled" && <span className="pu-note pu-note--bad">{r.cancelReason ? t("meds.stoppedWhy", { reason: r.cancelReason }) : t("meds.stopped")}</span>}
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      {r.hasPrescription && <button className="pu-act pu-act--plain" style={{ height: 36 }} onClick={() => onPhoto(r)}>{t("meds.prescription")}</button>}
                      {canStop && r.status === "active" && <button className="pu-act pu-act--plain" style={{ height: 36 }} onClick={() => onStop(r)}>{t("meds.stop")}</button>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <label className="pu-lead" style={{ justifyContent: "flex-start", gap: 8 }}>
              <input type="checkbox" checked={showStopped} onChange={e => onShowStopped(e.target.checked)} /> {t("meds.showStopped")}
            </label>
          </>
        )
      ) : loading ? <GhostList /> : error ? (
        <Problem text={t("meds.loadFailed")} onRetry={onRetry} />
      ) : list.length === 0 ? (
        <Empty>
          {view === "done" ? t("meds.nothingYet") : rows.length ? t("meds.allRecorded") : date === today ? t("meds.noneToday") : t("meds.noneDay")}
        </Empty>
      ) : (
        <ul className="pu-list">
          {list.map((r, i) => (
            <Row key={r.doseId} r={r} header={i === 0 || list[i - 1].time !== r.time} canRecord={canRecord} onRecord={onRecord} onUndo={onUndo} />
          ))}
        </ul>
      )}

      {pickDay && (
        <Sheet title={t("meds.chooseDay")} onClose={() => setPickDay(false)}>
          <div className="pu-body">
            <input type="date" className="pu-field" aria-label={t("meds.day")} value={date} max={today}
              onChange={e => { if (e.target.value) { onDate(e.target.value); setPickDay(false); } }} />
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Row({ r, header, canRecord, onRecord, onUndo }) {
  const { t } = useTranslation("staff");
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
                {t(r.dose.recordedByName ? "meds.recordedBy" : "meds.recorded", { state: stateName(t, r.dose.status), time: fmtClock(r.dose.recordedAt), name: r.dose.recordedByName })}
                {r.dose.note ? ` · ${r.dose.note}` : ""}
              </span>
            ) : r.state !== "upcoming" && <span className={`pu-note ${NOTE[r.state]}`}>{stateName(t, r.state)}</span>}
            {(r.undos || []).map(u => <span key={u.id} className="pu-note pu-note--wait">⚠ {fmtUndo(t, u)}</span>)}
          </div>
          {r.dose && r.canUndo && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="pu-act pu-act--plain" style={{ height: 36 }} onClick={() => onUndo(r)} aria-label={t("meds.undoFor", { name: q.studentName })}>{t("meds.undo")}</button>
            </div>
          )}
          {!r.dose && canRecord && q.status === "active" && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="pu-act pu-act--in" onClick={() => onRecord(r, "given")} aria-label={t("meds.givenTo", { name: q.studentName })}>{t("meds.given")}</button>
              <button className="pu-act pu-act--plain" onClick={() => onRecord(r, "skipped")} aria-label={t("meds.notGivenTo", { name: q.studentName })}>{t("meds.notGiven")}</button>
            </div>
          )}
        </div>
      </li>
    </>
  );
}
