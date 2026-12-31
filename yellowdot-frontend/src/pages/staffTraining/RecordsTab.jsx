/** RecordsTab.jsx — completed trainings; what staff sent in is checked here. */
import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Badge, Button, Input, Select } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import RecordForm from "./RecordForm";
import { RECORD_STATUS, SOURCE, certName, empty, errorBox, fmtDay, h3, muted, panel, saveBlob, table, td, th, toolbar } from "./trainingMeta";

const PAGE = 100;

export default function RecordsTab({ meta, options, toast }) {
  const [records, setRecords] = useState(null);
  const [trainings, setTrainings] = useState([]);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [trainingId, setTrainingId] = useState("");
  const [form, setForm] = useState(null);
  const [limit, setLimit] = useState(PAGE);

  const load = useCallback(async () => {
    setError("");
    try {
      const [r, t] = await Promise.all([trainingService.records(), trainingService.trainings()]);
      setRecords(r); setTrainings(t);
    } catch (e) { setError(trainingError(e, "Could not load the records.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const act = async (fn, okText) => {
    try { await fn(); if (okText) toast(okText, "success"); load(); }
    catch (e) { toast(trainingError(e), "error"); }
  };
  const download = r => act(async () => saveBlob(await trainingService.certificate(r.id, { manage: true }), certName(r)));
  const confirm = r => act(() => trainingService.check(r.id, { ok: true }), "Confirmed.");
  const sendBack = r => {
    const reason = window.prompt(`Why are you sending this back to ${r.staffName}? They will see it.`);
    if (reason?.trim()) act(() => trainingService.check(r.id, { ok: false, reason }), "Sent back.");
  };
  const remove = r => {
    if (window.confirm(`Delete ${r.staffName}'s record for ${r.trainingName}, with its certificate? This cannot be undone.`)) act(() => trainingService.removeRecord(r.id), "Record deleted.");
  };

  if (error) return <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  if (!records) return <p style={muted}>Loading…</p>;
  const waiting = records.filter(r => r.status === "pending");
  const words = q.trim().toLowerCase();
  const rest = records.filter(r => r.status !== "pending" && (!trainingId || r.trainingId === trainingId) && (!words || r.staffName.toLowerCase().includes(words)));

  return (
    <>
      {waiting.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <h3 style={h3}>To be checked</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {waiting.map(r => (
              <div key={r.id} style={{ ...panel, display: "flex", gap: 10, alignItems: "center" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong style={{ fontSize: 14 }}>{r.staffName}</strong> <span style={{ fontSize: 14 }}>· {r.trainingName}</span>
                  <div style={muted}>{[`Completed ${fmtDay(r.completedOn)}`, r.expiresOn && `valid until ${fmtDay(r.expiresOn)}`, r.provider, !r.certificate && "no certificate attached"].filter(Boolean).join(" · ")}</div>
                </div>
                {r.certificate && <Button size="sm" variant="outline" onClick={() => download(r)}>Certificate</Button>}
                {meta.can.edit && <><Button size="sm" variant="primary" onClick={() => confirm(r)}>Confirm</Button><Button size="sm" variant="ghost" onClick={() => sendBack(r)}>Send back</Button></>}
              </div>
            ))}
          </div>
        </section>
      )}
      <div style={toolbar}>
        <div style={{ width: 220 }}><Input aria-label="Search by employee" placeholder="Employee name" value={q} onChange={e => setQ(e.target.value)} /></div>
        <div style={{ width: 220 }}><Select aria-label="Training" value={trainingId} onChange={e => setTrainingId(e.target.value)} options={[{ value: "", label: "Every training" }, ...trainings.map(x => ({ value: x.id, label: x.name }))]} /></div>
        <div style={{ flex: 1 }} />
        {meta.can.create && <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} disabled={!trainings.length} onClick={() => setForm({})}>Add record</Button>}
      </div>
      {!rest.length ? <div style={empty}>{records.length ? "No records match." : trainings.length ? "No records yet. Add what your staff have already done." : "Add your trainings first, on the Trainings tab."}</div> : (
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr>{["Employee", "Training", "Completed", "Valid until", "From", ""].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {rest.slice(0, limit).map(r => (
                <tr key={r.id}>
                  <td style={td}><strong>{r.staffName}</strong></td>
                  <td style={td}>{r.trainingName}{r.status === "rejected" && <div><Badge variant={RECORD_STATUS.rejected.variant}>Sent back</Badge> <span style={{ ...muted, fontSize: 12 }}>{r.rejectReason}</span></div>}</td>
                  <td style={td}>{fmtDay(r.completedOn)}</td>
                  <td style={td}>{fmtDay(r.expiresOn) || "Does not expire"}</td>
                  <td style={td}>{SOURCE[r.source]}{r.score !== null ? ` (${r.score}%)` : ""}{r.provider && r.source !== "course" && <div style={{ ...muted, fontSize: 12 }}>{r.provider}</div>}</td>
                  <td style={{ ...td, whiteSpace: "nowrap", textAlign: "right" }}>
                    {r.certificate && <Button size="xs" variant="ghost" onClick={() => download(r)}>Certificate</Button>}
                    {meta.can.edit && r.status === "verified" && <Button size="xs" variant="ghost" onClick={() => setForm(r)}>Edit</Button>}
                    {meta.can.delete && <Button size="xs" variant="ghost" onClick={() => remove(r)}>Delete</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rest.length > limit && <div style={{ textAlign: "center", marginTop: 12 }}><Button size="sm" variant="ghost" onClick={() => setLimit(n => n + PAGE)}>Show more ({rest.length - limit} left)</Button></div>}
        </div>
      )}
      {form && <RecordForm record={form.id ? form : null} trainings={trainings} options={options} toast={toast} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
    </>
  );
}
