/** ApplicantForm.jsx — type in an applicant, or correct their details. */
import { useState } from "react";
import { Button, Input, Modal, Select } from "../../components/ui";
import hiringService, { hiringError } from "../../services/hiringService";
import { area, errorBox, grid2 } from "./hiringMeta";

const BLANK = {
  openingId: "", name: "", phone: "", email: "", city: "", qualification: "", experienceYears: "", expectedPay: "", availableFrom: "", message: "", source: "walk_in", referredBy: "",
};

export default function ApplicantForm({ applicant, openings, meta, toast, onClose, onSaved }) {
  const [f, setF] = useState(() => {
    const start = { ...BLANK, ...applicant };
    if (start.experienceYears === null) start.experienceYears = "";
    if (!start.openingId) start.openingId = openings.find(o => o.status === "open")?.id || openings[0]?.id || "";
    return start;
  });
  const [cv, setCv] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  const online = applicant?.source === "online";

  const save = async () => {
    setSaving(true); setError("");
    try {
      const keys = Object.keys(BLANK).filter(k => !(online && k === "source"));
      const saved = await hiringService.saveApplicant(applicant?.id, Object.fromEntries(keys.map(k => [k, f[k]])));
      if (cv) {
        try { await hiringService.uploadCv(saved.id, cv); }
        catch (e) { toast(`Saved, but the CV was not added: ${hiringError(e)}`, "error"); onSaved(saved); return; }
      }
      toast("Applicant saved.", "success");
      onSaved(saved);
    } catch (e) { setError(hiringError(e)); setSaving(false); }
  };

  return (
    <Modal isOpen onClose={onClose} size="wide" title={applicant ? "Edit applicant" : "Add applicant"} closeOnBackdrop={false}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!f.name.trim() || !f.phone.trim() || !f.openingId} onClick={save}>Save</Button></>}>
      {error && <div style={errorBox} role="alert">{error}</div>}
      <div style={grid2}>
        <Select label="Applying for" id="ap-opening" value={f.openingId} options={openings.map(o => ({ value: o.id, label: o.title }))} onChange={set("openingId")} />
        {online ? <Input label="Came from" id="ap-source" value="Apply link" disabled readOnly />
          : <Select label="Came from" id="ap-source" value={f.source} options={meta.sources.filter(s => s.id !== "online").map(s => ({ value: s.id, label: s.label }))} onChange={set("source")} />}
        <Input label="Name" id="ap-name" value={f.name} maxLength={80} onChange={set("name")} />
        <Input label="Phone" id="ap-phone" type="tel" value={f.phone} maxLength={20} onChange={set("phone")} />
        <Input label="Email (optional)" id="ap-email" type="email" value={f.email} maxLength={120} onChange={set("email")} />
        <Input label="City or area" id="ap-city" value={f.city} maxLength={80} onChange={set("city")} />
        <Input label="Qualification" id="ap-qual" value={f.qualification} maxLength={120} placeholder="B.Ed, NTT, ECCEd" onChange={set("qualification")} />
        <Input label="Years of experience" id="ap-exp" type="number" min={0} max={60} value={f.experienceYears} onChange={set("experienceYears")} />
        <Input label="Expected pay" id="ap-pay" value={f.expectedPay} maxLength={60} onChange={set("expectedPay")} />
        <Input label="Can start from" id="ap-from" type="date" value={f.availableFrom} onChange={set("availableFrom")} />
        {f.source === "referral" && <Input label="Referred by" id="ap-ref" value={f.referredBy} maxLength={80} onChange={set("referredBy")} />}
      </div>
      <label className="yd-label" htmlFor="ap-msg" style={{ display: "block", margin: "12px 0 6px" }}>{online ? "Their message" : "Notes about them"}</label>
      <textarea id="ap-msg" className="yd-input" rows={3} maxLength={1500} style={area} value={f.message} onChange={set("message")} />
      {!applicant && (
        <div style={{ marginTop: 12 }}>
          <label className="yd-label" htmlFor="ap-cv" style={{ display: "block", marginBottom: 6 }}>CV (PDF, Word or photo, up to 3 MB)</label>
          <input id="ap-cv" type="file" accept=".pdf,.doc,.docx,image/jpeg,image/png" onChange={e => setCv(e.target.files?.[0] || null)} />
        </div>
      )}
    </Modal>
  );
}
