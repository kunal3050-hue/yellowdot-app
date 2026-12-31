/** OpeningEditor.jsx — add or change a job opening: the text of its public page. */
import { useState } from "react";
import { Button, Input, Modal, Select } from "../../components/ui";
import hiringService, { hiringError } from "../../services/hiringService";
import { area, errorBox, grid2, muted } from "./hiringMeta";

const BLANK = { title: "", designationId: "", employmentType: "full_time", positions: 1, place: "", pay: "", lastDate: "", description: "", requirements: "", acceptOnline: true, status: "open" };

export default function OpeningEditor({ opening, meta, toast, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ ...BLANK, ...opening }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  const save = async () => {
    setSaving(true); setError("");
    try { await hiringService.saveOpening(opening?.id, f); toast("Opening saved.", "success"); onSaved(); }
    catch (e) { setError(hiringError(e)); setSaving(false); }
  };
  return (
    <Modal isOpen onClose={onClose} size="wide" title={opening ? "Edit opening" : "New opening"} closeOnBackdrop={false}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!f.title.trim()} onClick={save}>Save</Button></>}>
      {error && <div style={errorBox} role="alert">{error}</div>}
      <div style={grid2}>
        <Input label="Job title" id="op-title" value={f.title} maxLength={80} placeholder="Nursery Teacher" onChange={set("title")} />
        <Select label="Designation" id="op-desig" value={f.designationId} onChange={set("designationId")}
          options={[{ value: "", label: "Not set" }, ...meta.designations.map(d => ({ value: d.id, label: d.name }))]} />
        <Select label="Job type" id="op-type" value={f.employmentType} options={meta.employmentTypes.map(t => ({ value: t.id, label: t.label }))} onChange={set("employmentType")} />
        <Input label="How many people" id="op-count" type="number" min={1} max={50} value={f.positions} onChange={set("positions")} />
        <Input label="Place" id="op-place" value={f.place} maxLength={120} placeholder="Seawoods centre" onChange={set("place")} />
        <Input label="Pay (shown to applicants)" id="op-pay" value={f.pay} maxLength={80} placeholder="Leave empty to hide" onChange={set("pay")} />
      </div>
      <label className="yd-label" htmlFor="op-desc" style={{ display: "block", margin: "12px 0 6px" }}>About the job</label>
      <textarea id="op-desc" className="yd-input" rows={4} maxLength={4000} style={area} value={f.description} onChange={set("description")} />
      <label className="yd-label" htmlFor="op-req" style={{ display: "block", margin: "12px 0 6px" }}>What you are looking for</label>
      <textarea id="op-req" className="yd-input" rows={3} maxLength={3000} style={area} value={f.requirements} onChange={set("requirements")} />
      <div style={{ ...grid2, marginTop: 12 }}>
        <Select label="Status" id="op-status" value={f.status} onChange={set("status")}
          options={[{ value: "open", label: "Open" }, { value: "draft", label: "Draft (nobody can see it)" }, { value: "closed", label: "Closed" }]} />
        <Input label="Last date to apply (optional)" id="op-last" type="date" value={f.lastDate} onChange={set("lastDate")} />
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontSize: 13 }}>
        <input type="checkbox" checked={f.acceptOnline} onChange={e => setF(x => ({ ...x, acceptOnline: e.target.checked }))} />
        Let people apply with a link
      </label>
      <p style={{ ...muted, marginTop: 6 }}>Anyone with the link sees the title, place, pay and text above. They do not need an account.</p>
    </Modal>
  );
}
