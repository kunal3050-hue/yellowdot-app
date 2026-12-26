/** RecordForm.jsx — the office adds a completed training for an employee, or corrects one. */
import { useState } from "react";
import { Button, Input, Modal, Select } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import { FILE_ACCEPT, MAX_CERT_BYTES, errorBox, grid2, localToday, muted } from "./trainingMeta";

const BLANK = { staffId: "", trainingId: "", completedOn: "", expiresOn: "", provider: "", note: "" };

export default function RecordForm({ record, start, trainings, options, toast, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ ...BLANK, ...start, ...(record ? Object.fromEntries(Object.keys(BLANK).map(k => [k, record[k]])) : {}) }));
  const [file, setFile] = useState(null);
  const [savedId, setSavedId] = useState(record?.id || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  const save = async () => {
    if (file && file.size > MAX_CERT_BYTES) { setError("The file is too large. The limit is 5 MB."); return; }
    setSaving(true); setError("");
    try {
      const r = await trainingService.saveRecord(savedId, f);
      setSavedId(r.id);                                // a failed upload then retries this record, not a second one
      if (file) await trainingService.uploadCertificate(r.id, file, { manage: true });
      toast("Record saved.", "success");
      onSaved();
    } catch (e) { setError(trainingError(e)); setSaving(false); }
  };
  return (
    <Modal isOpen onClose={onClose} title={record ? "Edit record" : "Add record"}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!f.staffId || !f.trainingId || !f.completedOn} onClick={save}>Save</Button></>}>
      {error && <div style={errorBox} role="alert">{error}</div>}
      <div style={{ display: "grid", gap: 12 }}>
        {record ? <p style={{ margin: 0, fontSize: 14 }}><strong>{record.staffName}</strong> · {record.trainingName}</p> : <>
          <Select label="Employee" id="rf-staff" value={f.staffId} placeholder="Pick an employee" options={options.staff.map(s => ({ value: s.staffId, label: s.name }))} onChange={set("staffId")} />
          <Select label="Training" id="rf-training" value={f.trainingId} placeholder="Pick a training" options={trainings.map(x => ({ value: x.id, label: x.name }))} onChange={set("trainingId")} />
        </>}
        <div style={grid2}>
          <Input label="Completed on" id="rf-done" type="date" max={localToday()} value={f.completedOn} onChange={set("completedOn")} />
          <Input label="Valid until (optional)" id="rf-exp" type="date" value={f.expiresOn} onChange={set("expiresOn")} />
        </div>
        <p style={{ ...muted, margin: 0 }}>Leave “Valid until” empty to work it out from the training.</p>
        <Input label="Given by" id="rf-prov" maxLength={120} placeholder="Red Cross, Dr Mehta…" value={f.provider} onChange={set("provider")} />
        <Input label="Note" id="rf-note" maxLength={300} value={f.note} onChange={set("note")} />
        <div>
          <label className="yd-label" htmlFor="rf-file" style={{ display: "block", marginBottom: 6 }}>{record?.certificate ? "Replace certificate" : "Certificate"} (PDF, JPG or PNG, up to 5 MB)</label>
          <input id="rf-file" type="file" accept={FILE_ACCEPT} onChange={e => setFile(e.target.files?.[0] || null)} />
        </div>
      </div>
    </Modal>
  );
}
