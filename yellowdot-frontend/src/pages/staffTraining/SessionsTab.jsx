/** SessionsTab.jsx — training sessions: plan one, invite staff, mark who came. */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { Badge, Button, Input, Modal, Select } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import StaffPicker from "./StaffPicker";
import { area, empty, errorBox, fmtDay, fmtTime, grid2, h3, localToday, muted, panel, toolbar } from "./trainingMeta";

export default function SessionsTab({ meta, options, toast }) {
  const [sessions, setSessions] = useState(null);
  const [trainings, setTrainings] = useState([]);
  const [error, setError] = useState("");
  // The Everyone tab links here with ?book=<trainingId or 1>&staffId=.
  const [params, setParams] = useSearchParams();
  const booking = params.get("book");
  const [form, setForm] = useState(booking ? {} : null);
  const closeForm = () => { setForm(null); if (booking) setParams({ tab: "sessions" }, { replace: true }); };
  const [marking, setMarking] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const [s, t] = await Promise.all([trainingService.sessions(), trainingService.trainings()]);
      setSessions(s); setTrainings(t);
    } catch (e) { setError(trainingError(e, "Could not load the sessions.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (error) return <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  if (!sessions) return <p style={muted}>Loading…</p>;
  const today = localToday();
  const planned = sessions.filter(s => s.status === "scheduled").reverse();
  const past = sessions.filter(s => s.status !== "scheduled");
  const cancel = async s => {
    if (!window.confirm(`Cancel ${s.trainingName} on ${fmtDay(s.date)}? Everyone invited is told.`)) return;
    try { await trainingService.cancelSession(s.id); toast("Session cancelled.", "success"); load(); }
    catch (e) { toast(trainingError(e), "error"); }
  };
  const card = s => (
    <div key={s.id} style={{ ...panel, display: "flex", gap: 10, alignItems: "center", opacity: s.status === "cancelled" ? 0.6 : 1 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>{s.trainingName}</strong>
          {s.status === "cancelled" && <Badge>Cancelled</Badge>}
          {s.status === "scheduled" && s.date < today && <Badge variant="warn">Mark who came</Badge>}
        </div>
        <div style={muted}>{[fmtDay(s.date), fmtTime(s.startTime) + (s.endTime ? ` – ${fmtTime(s.endTime)}` : ""), s.place, s.trainer,
          s.status === "done" ? `${s.attendedIds.length} of ${s.staffIds.length} came` : `${s.staffIds.length} invited`].filter(Boolean).join(" · ")}</div>
      </div>
      {meta.can.edit && s.status !== "cancelled" && s.date <= today && <Button size="sm" variant={s.status === "done" ? "ghost" : "primary"} onClick={() => setMarking(s)}>{s.status === "done" ? "Correct attendance" : "Mark who came"}</Button>}
      {meta.can.edit && s.status === "scheduled" && <><Button size="sm" variant="ghost" onClick={() => setForm(s)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => cancel(s)}>Cancel</Button></>}
    </div>
  );
  return (
    <>
      <div style={toolbar}><div style={{ flex: 1 }} />
        {meta.can.create && <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} disabled={!trainings.length} onClick={() => setForm({})}>New session</Button>}
      </div>
      {!sessions.length && <div style={empty}>{trainings.length ? "No sessions yet. Plan one and staff are told on their phones." : "Add your trainings first, on the Trainings tab."}</div>}
      {planned.length > 0 && <section style={{ marginBottom: 20 }}><h3 style={h3}>Planned</h3><div style={{ display: "grid", gap: 8 }}>{planned.map(card)}</div></section>}
      {past.length > 0 && <section><h3 style={h3}>Past</h3><div style={{ display: "grid", gap: 8 }}>{past.map(card)}</div></section>}
      {form && <SessionForm session={form.id ? form : null} start={booking && !form.id ? { trainingId: trainings.some(t => t.id === booking) ? booking : "", staffIds: params.get("staffId") ? [params.get("staffId")] : [] } : null}
        trainings={trainings} options={options} toast={toast} onClose={closeForm} onSaved={() => { closeForm(); load(); }} />}
      {marking && <Attendance session={marking} options={options} toast={toast} onClose={() => setMarking(null)} onSaved={() => { setMarking(null); load(); }} />}
    </>
  );
}

function SessionForm({ session, start, trainings, options, toast, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ trainingId: "", date: "", startTime: "15:00", endTime: "", place: "", trainer: "", notes: "", staffIds: [], ...start, ...session }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  const save = async () => {
    setSaving(true); setError("");
    try { await trainingService.saveSession(session?.id, f); toast("Session saved. New invites are on their way.", "success"); onSaved(); }
    catch (e) { setError(trainingError(e)); setSaving(false); }
  };
  // An archived training stays pickable for the session already using it.
  const list = session && !trainings.some(x => x.id === session.trainingId) ? [{ id: session.trainingId, name: session.trainingName }, ...trainings] : trainings;
  return (
    <Modal isOpen onClose={onClose} size="wide" title={session ? "Edit session" : "New session"} closeOnBackdrop={false}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!f.trainingId || !f.date || !f.startTime || !f.staffIds.length} onClick={save}>Save</Button></>}>
      {error && <div style={errorBox} role="alert">{error}</div>}
      <div style={{ display: "grid", gap: 12 }}>
        <Select label="Training" id="sf-training" value={f.trainingId} placeholder="Pick a training" options={list.map(x => ({ value: x.id, label: x.name }))} onChange={set("trainingId")} />
        <div style={{ ...grid2, gridTemplateColumns: "1fr 1fr 1fr" }}>
          <Input label="Date" id="sf-date" type="date" value={f.date} onChange={set("date")} />
          <Input label="Starts" id="sf-start" type="time" value={f.startTime} onChange={set("startTime")} />
          <Input label="Ends (optional)" id="sf-end" type="time" value={f.endTime} onChange={set("endTime")} />
        </div>
        <div style={grid2}>
          <Input label="Place" id="sf-place" maxLength={120} value={f.place} onChange={set("place")} />
          <Input label="Trainer" id="sf-trainer" maxLength={120} value={f.trainer} onChange={set("trainer")} />
        </div>
        <div>
          <label className="yd-label" htmlFor="sf-notes" style={{ display: "block", marginBottom: 6 }}>Notes for staff</label>
          <textarea id="sf-notes" className="yd-input" rows={2} maxLength={1000} style={area} value={f.notes} onChange={set("notes")} />
        </div>
        <StaffPicker staff={options.staff} value={f.staffIds} onChange={staffIds => setF(x => ({ ...x, staffIds }))} note={s => (s.hasLogin ? "" : "no login, tell them yourself")} />
      </div>
    </Modal>
  );
}

function Attendance({ session, options, toast, onClose, onSaved }) {
  const [ids, setIds] = useState(session.status === "done" ? session.attendedIds : session.staffIds);
  const [saving, setSaving] = useState(false);
  const invited = session.staffIds.map(id => options.staff.find(s => s.staffId === id) || { staffId: id, name: "Former employee", designationName: "" });
  const save = async () => {
    setSaving(true);
    try { await trainingService.attendance(session.id, ids); toast("Attendance saved. Records are updated.", "success"); onSaved(); }
    catch (e) { toast(trainingError(e), "error"); setSaving(false); }
  };
  return (
    <Modal isOpen onClose={onClose} title={`Who came to ${session.trainingName}?`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={save}>Save</Button></>}>
      <StaffPicker staff={invited} value={ids} onChange={setIds} />
      <p style={{ ...muted, marginTop: 10 }}>Everyone ticked gets a record dated {fmtDay(session.date)}. Unticking someone later removes the record and any certificate added to it.</p>
    </Modal>
  );
}
