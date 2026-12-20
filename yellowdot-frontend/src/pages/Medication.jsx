/**
 * Medication.jsx — Medication Log (staff)
 * ─────────────────────────────────────────────────────────────────────
 * Parents ask for a medicine in the parent app; this is where staff see each
 * dose as it falls due and record it as given or not given. One dose can be
 * recorded only once (the server refuses a second record), and every record
 * goes straight to the parent. A record made by mistake can be withdrawn the
 * same day by whoever made it, or by the admin tier; the dose then shows what
 * was withdrawn, so a withdrawn "given" is never given again unknowingly.
 *
 * This page owns the data and actions. On a phone it renders
 * staffMobile/screens/PhoneMedication.jsx with the same state.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Pill, Undo2, X } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { useNow } from "../hooks/useNow";
import { schoolToday } from "../utils/schoolDate";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Modal, Input, Badge, useToast } from "../components/ui";
import medicationService, {
  doseState, fmtClock, fmtDateRange, fmtDoseTime, fmtUndo, schoolNowHHMM, STATE_LABEL,
} from "../services/medicationService";
import PhoneMedication from "../staffMobile/screens/PhoneMedication";

const STATE_BADGE = { given: "success", skipped: "danger", overdue: "danger", due: "warn", upcoming: "neutral" };

const errorText = (e, fallback) => e?.response?.data?.error || fallback;

export default function Medication() {
  const isMobile = useIsMobile();
  const { canDo } = useAuth();
  const { show: toast } = useToast();
  const canRecord = canDo("medication", "mark");
  const canStop   = canDo("medication", "edit");
  const nowTick   = useNow(30_000);

  const [view, setView]         = useState("doses");
  const [date, setDate]         = useState(schoolToday());
  const [day, setDay]           = useState({ rows: [], today: schoolToday() });
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [requests, setRequests] = useState([]);
  const [reqLoading, setReqLoading] = useState(true);
  const [showStopped, setShowStopped] = useState(false);

  const [recording, setRecording] = useState(null);   // { row, status }
  const [note, setNote]           = useState("");
  const [busy, setBusy]           = useState(false);
  const [photo, setPhoto]         = useState(null);   // { request, src|null }
  const [stopping, setStopping]   = useState(null);
  const [stopReason, setStopReason] = useState("");
  const [undoing, setUndoing]     = useState(null);   // row
  const [undoReason, setUndoReason] = useState("");

  const loadDay = useCallback(async () => {
    setLoading(true); setError("");
    try { setDay(await medicationService.getDay(date)); }
    catch (e) { setError(errorText(e, "Could not load today's medicines.")); }
    finally { setLoading(false); }
  }, [date]);

  const loadRequests = useCallback(async () => {
    setReqLoading(true);
    try { setRequests((await medicationService.getRequests()).requests || []); }
    catch { /* the doses view still works; the tab shows its own empty state */ }
    finally { setReqLoading(false); }
  }, []);

  // Fetch on mount and when the day changes; the loaders set their own
  // loading flags, which is the external sync these effects exist for.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadDay(); }, [loadDay]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadRequests(); }, [loadRequests]);

  const today = day.today || schoolToday();
  const now   = schoolNowHHMM(new Date(nowTick));
  const rows  = useMemo(
    () => (day.rows || []).map(r => ({ ...r, state: doseState(r, { today, now }) })),
    [day.rows, today, now],
  );
  const counts = useMemo(() => {
    const c = { pending: 0, overdue: 0, given: 0, skipped: 0 };
    for (const r of rows) {
      if (r.state === "given") c.given++;
      else if (r.state === "skipped") c.skipped++;
      else { c.pending++; if (r.state === "overdue") c.overdue++; }
    }
    return c;
  }, [rows]);
  const shownRequests = requests.filter(r => showStopped || r.status === "active");
  const activeCount   = requests.filter(r => r.status === "active").length;

  function openRecord(row, status) { setNote(""); setRecording({ row, status }); }

  async function confirmRecord() {
    const { row, status } = recording;
    setBusy(true);
    try {
      const { dose } = await medicationService.recordDose({
        requestId: row.request.id, date: row.date, time: row.time, status, note,
      });
      setDay(d => ({ ...d, rows: d.rows.map(r => r.doseId === row.doseId ? { ...r, dose, canUndo: true } : r) }));
      toast(status === "given" ? `Recorded: ${row.request.medicineName} given to ${row.request.studentName}` : "Recorded as not given", "success");
      setRecording(null);
    } catch (e) {
      const dose = e?.response?.data?.dose;
      if (dose) {
        // Someone else got there first: show their record, never a second one.
        setDay(d => ({ ...d, rows: d.rows.map(r => r.doseId === row.doseId ? { ...r, dose, canUndo: false } : r) }));
        setRecording(null);
      }
      toast(errorText(e, "Could not record the dose. Try again."), "error");
    } finally { setBusy(false); }
  }

  function openUndo(row) { setUndoReason(""); setUndoing(row); }

  async function confirmUndo() {
    const row = undoing;
    setBusy(true);
    try {
      const { undo } = await medicationService.undoDose(row.doseId, undoReason);
      setDay(d => ({ ...d, rows: d.rows.map(r => r.doseId === row.doseId
        ? { ...r, dose: null, canUndo: false, undos: [undo, ...(r.undos || [])] } : r) }));
      setUndoing(null);
      toast("Record withdrawn. The dose is due again and the parent has been told.", "success");
    } catch (e) {
      toast(errorText(e, "Could not withdraw the record."), "error");
      if (e?.response?.status === 404) { setUndoing(null); loadDay(); }
    } finally { setBusy(false); }
  }

  async function openPhoto(request) {
    setPhoto({ request, src: null });
    try {
      const { photo: src } = await medicationService.getPrescription(request.id);
      setPhoto(p => p && p.request.id === request.id ? { request, src: src || "" } : p);
    } catch { setPhoto(p => p && { ...p, src: "" }); }
  }

  async function confirmStop() {
    setBusy(true);
    try {
      const { request } = await medicationService.cancelRequest(stopping.id, stopReason);
      setRequests(rs => rs.map(r => r.id === request.id ? request : r));
      setStopping(null);
      toast("Request stopped. The parent has been told.", "success");
      loadDay();
    } catch (e) { toast(errorText(e, "Could not stop the request."), "error"); }
    finally { setBusy(false); }
  }

  const dialogs = (
    <>
      <Modal
        isOpen={!!recording}
        onClose={() => !busy && setRecording(null)}
        title={recording?.status === "given" ? "Record dose as given?" : "Record dose as not given?"}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="sm" onClick={() => setRecording(null)} disabled={busy}>Cancel</Button>
            <Button
              variant={recording?.status === "given" ? "primary" : "danger"} size="sm" loading={busy}
              disabled={recording?.status === "skipped" && !note.trim()} onClick={confirmRecord}
            >
              {recording?.status === "given" ? "Yes, it was given" : "Record not given"}
            </Button>
          </div>
        }
      >
        {recording && (
          <>
            <DoseSummary row={recording.row} />
            <Input
              label={recording.status === "given" ? "Note (optional)" : "Why was it not given?"}
              placeholder={recording.status === "given" ? "e.g. took it with water" : "e.g. child was asleep, spat it out"}
              value={note} onChange={e => setNote(e.target.value)} maxLength={200}
              hint="The parent sees this."
            />
          </>
        )}
      </Modal>

      <Modal
        isOpen={!!undoing}
        onClose={() => !busy && setUndoing(null)}
        title="Withdraw this record?"
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="sm" onClick={() => setUndoing(null)} disabled={busy}>Keep it</Button>
            <Button variant="danger" size="sm" loading={busy} disabled={undoReason.trim().length < 3} onClick={confirmUndo}>Withdraw record</Button>
          </div>
        }
      >
        {undoing?.dose && (
          <>
            <DoseSummary row={undoing} />
            <p style={{ marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)" }}>
              Use this only if the record is wrong. It says <strong>{undoing.dose.status === "given" ? "given" : "not given"}</strong>
              {undoing.dose.recordedByName ? <> by {undoing.dose.recordedByName}</> : null} at {fmtClock(undoing.dose.recordedAt)}.
              The dose will show as not recorded again, with this withdrawal noted on it, and the parent is told.
            </p>
            {undoing.dose.status === "given" && (
              <p style={warnLine}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
                <span>If the medicine was actually given, do not withdraw this. Giving it again would be a double dose.</span>
              </p>
            )}
            <Input label="What was wrong?" placeholder="e.g. recorded for the wrong child" value={undoReason}
              onChange={e => setUndoReason(e.target.value)} maxLength={200} hint="The parent sees this." />
          </>
        )}
      </Modal>

      <Modal isOpen={!!photo} onClose={() => setPhoto(null)} title={photo ? `Prescription · ${photo.request.studentName}` : ""}>
        {photo && (photo.src === null ? <p style={muted}>Loading…</p>
          : photo.src ? <img src={photo.src} alt="Prescription" style={{ width: "100%", borderRadius: 10 }} />
          : <p style={muted}>No photo was attached.</p>)}
      </Modal>

      <Modal
        isOpen={!!stopping}
        onClose={() => !busy && setStopping(null)}
        title="Stop this medicine?"
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="sm" onClick={() => setStopping(null)} disabled={busy}>Keep it</Button>
            <Button variant="danger" size="sm" loading={busy} disabled={!stopReason.trim()} onClick={confirmStop}>Stop medicine</Button>
          </div>
        }
      >
        {stopping && (
          <>
            <p style={{ marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)" }}>
              No more doses of <strong>{stopping.medicineName}</strong> will be due for <strong>{stopping.studentName}</strong>.
              Doses already recorded stay on the record. The parent is told.
            </p>
            <Input label="Reason" placeholder="e.g. doctor advised stopping" value={stopReason}
              onChange={e => setStopReason(e.target.value)} maxLength={200} />
          </>
        )}
      </Modal>
    </>
  );

  if (isMobile) {
    return (
      <>
        <PhoneMedication
          view={view} onView={setView} loading={loading} error={error} onRetry={loadDay}
          date={date} today={today} onDate={setDate} rows={rows} counts={counts}
          canRecord={canRecord} onRecord={openRecord} onUndo={openUndo}
          requests={shownRequests} requestsLoading={reqLoading} activeCount={activeCount}
          showStopped={showStopped} onShowStopped={setShowStopped}
          canStop={canStop} onStop={r => { setStopReason(""); setStopping(r); }} onPhoto={openPhoto}
        />
        {dialogs}
      </>
    );
  }

  return (
    <PageShell
      header={
        <PageHeader
          title="Medication Log"
          tag="Daily Care"
          subtitle="Medicines parents have asked the school to give"
          onRefresh={() => { loadDay(); loadRequests(); }}
        />
      }
      kpis={
        <KpiRow maxWidth={720}>
          <KpiCard label={date === today ? "Still to give today" : "Not recorded"} value={counts.pending} loading={loading} />
          <KpiCard label="Overdue"   value={counts.overdue} loading={loading} />
          <KpiCard label="Given"     value={counts.given}   loading={loading} />
        </KpiRow>
      }
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <Tabs
          tabs={[
            { id: "doses", label: "Doses", count: counts.pending || undefined },
            { id: "requests", label: "Requests", count: activeCount || undefined },
          ]}
          activeTab={view === "requests" ? "requests" : "doses"} onChange={setView}
        />
        {view !== "requests" ? (
          <input type="date" className="yd-input" style={{ width: 170 }} aria-label="Day"
            value={date} max={today} onChange={e => e.target.value && setDate(e.target.value)} />
        ) : (
          <label style={{ fontSize: 13, color: "var(--yd-text-soft)", display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={showStopped} onChange={e => setShowStopped(e.target.checked)} />
            Show stopped
          </label>
        )}
      </div>

      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={loadDay}>Try again</Button></div>}

      {view !== "requests" ? (
        loading ? <p style={muted}>Loading…</p>
        : rows.length === 0 ? <Empty text={date === today ? "No medicines are due today." : "No medicines were due on this day."} />
        : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {rows.map(r => (
              <div key={r.doseId} style={card(r.state)}>
                <div style={timeCol}>{fmtDoseTime(r.time)}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: "var(--yd-charcoal)" }}>
                    {r.request.studentName} <span style={{ fontWeight: 500, color: "var(--yd-text-muted)", fontSize: 12 }}>{r.request.class}</span>
                  </div>
                  <div style={{ fontSize: 14, color: "var(--yd-charcoal)", marginTop: 2, display: "flex", alignItems: "center", gap: 5 }}>
                    <Pill size={13} style={{ flexShrink: 0, color: "var(--yd-text-muted)" }} aria-hidden="true" />
                    <span><strong>{r.request.medicineName}</strong> · {r.request.dosage}</span>
                  </div>
                  {r.request.instructions && <div style={{ fontSize: 12, color: "var(--yd-text-soft)", marginTop: 2 }}>{r.request.instructions}</div>}
                  {r.dose && (
                    <div style={{ fontSize: 12, color: "var(--yd-text-muted)", marginTop: 4 }}>
                      {r.dose.status === "given" ? "Given" : "Not given"} at {fmtClock(r.dose.recordedAt)}
                      {r.dose.recordedByName ? ` by ${r.dose.recordedByName}` : ""}{r.dose.note ? ` · ${r.dose.note}` : ""}
                    </div>
                  )}
                  {(r.undos || []).map(u => (
                    <div key={u.id} style={{ ...warnLine, margin: "6px 0 0" }}>
                      <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
                      <span>{fmtUndo(u)}</span>
                    </div>
                  ))}
                </div>
                <Badge variant={STATE_BADGE[r.state]} dot>{STATE_LABEL[r.state]}</Badge>
                {r.dose && r.canUndo && (
                  <Button size="sm" variant="ghost" leftIcon={<Undo2 size={13} />} onClick={() => openUndo(r)}>Undo</Button>
                )}
                {!r.dose && canRecord && r.request.status === "active" && (
                  <div style={{ display: "flex", gap: 6 }}>
                    {/* Loud only when it is time; an early dose can still be recorded. */}
                    <Button size="sm" variant={r.state === "upcoming" ? "outline" : "primary"} leftIcon={<Check size={13} />} onClick={() => openRecord(r, "given")}>Given</Button>
                    <Button size="sm" variant="outline" leftIcon={<X size={13} />} onClick={() => openRecord(r, "skipped")}>Not given</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        reqLoading ? <p style={muted}>Loading…</p>
        : shownRequests.length === 0 ? <Empty text="No medicine requests from parents." />
        : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {shownRequests.map(r => (
              <div key={r.id} style={card(r.status === "active" ? "upcoming" : "stopped")}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: "var(--yd-charcoal)" }}>
                    {r.studentName} <span style={{ fontWeight: 500, color: "var(--yd-text-muted)", fontSize: 12 }}>{r.class}</span>
                  </div>
                  <div style={{ fontSize: 14, color: "var(--yd-charcoal)", marginTop: 2 }}>
                    <strong>{r.medicineName}</strong> · {r.dosage} · {r.times.map(fmtDoseTime).join(", ")}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--yd-text-soft)", marginTop: 2 }}>
                    {fmtDateRange(r.startDate, r.endDate)}{r.reason ? ` · For ${r.reason}` : ""}{r.instructions ? ` · ${r.instructions}` : ""}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--yd-text-muted)", marginTop: 4 }}>
                    Asked by {r.requestedByName || "parent"}
                    {r.status === "cancelled" && ` · Stopped${r.cancelledByName ? ` by ${r.cancelledByName}` : ""}${r.cancelReason ? `: ${r.cancelReason}` : ""}`}
                  </div>
                </div>
                {r.status === "cancelled" && <Badge variant="neutral">Stopped</Badge>}
                {r.hasPrescription && <Button size="sm" variant="ghost" onClick={() => openPhoto(r)}>Prescription</Button>}
                {canStop && r.status === "active" && (
                  <Button size="sm" variant="outline" onClick={() => { setStopReason(""); setStopping(r); }}>Stop</Button>
                )}
              </div>
            ))}
          </div>
        )
      )}
      {dialogs}
    </PageShell>
  );
}

function DoseSummary({ row }) {
  return (
    <div style={{ background: "var(--yd-bg-sunken)", borderRadius: 10, padding: "10px 12px", marginBottom: 14, fontSize: 13, color: "var(--yd-charcoal)" }}>
      <div><strong>{row.request.studentName}</strong> · {row.request.class}</div>
      <div style={{ marginTop: 2 }}>{row.request.medicineName} · <strong>{row.request.dosage}</strong> · {fmtDoseTime(row.time)} dose</div>
      {row.request.instructions && <div style={{ marginTop: 2, color: "var(--yd-text-soft)" }}>{row.request.instructions}</div>}
      {!row.dose && (row.undos || []).map(u => (
        <div key={u.id} style={{ ...warnLine, margin: "6px 0 0" }}>
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
          <span>{fmtUndo(u)}</span>
        </div>
      ))}
    </div>
  );
}

function Empty({ text }) {
  return (
    <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14 }}>
      <Pill size={28} style={{ marginBottom: 8, opacity: 0.6 }} />
      <p style={{ margin: 0, fontSize: 14 }}>{text}</p>
    </div>
  );
}

const warnLine = { display: "flex", gap: 6, alignItems: "flex-start", fontSize: 12, color: "var(--yd-charcoal)", background: "var(--yd-warning-soft)", border: "1px solid var(--yd-warning-border)", borderRadius: 8, padding: "6px 8px", margin: "0 0 12px" };
const muted    = { color: "var(--yd-text-muted)", fontSize: 13 };
const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const timeCol  = { width: 76, flexShrink: 0, fontWeight: 700, fontSize: 14, color: "var(--yd-charcoal)" };
const EDGE = { overdue: "var(--yd-danger)", due: "var(--yd-warning)", given: "var(--yd-success)", skipped: "var(--yd-danger-border)", upcoming: "var(--yd-border)", stopped: "var(--yd-border)" };
const card = state => ({
  display: "flex", alignItems: "center", gap: 14, padding: "12px 16px",
  background: state === "stopped" ? "var(--yd-bg-sunken)" : "var(--yd-surface)",
  border: "1px solid var(--yd-border)", borderLeft: `4px solid ${EDGE[state]}`,
  borderRadius: 12, boxShadow: "var(--yd-shadow-xs)", flexWrap: "wrap",
});
