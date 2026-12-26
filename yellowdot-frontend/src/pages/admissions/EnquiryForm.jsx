/**
 * EnquiryForm.jsx — log a new enquiry, or edit one (Admissions & Enquiries).
 * A modal; the parent page saves. Only child name, parent name and phone are
 * required, so a busy front desk can log a call in a few seconds.
 */
import { useState } from "react";
import { Modal, Input, Select, Button } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";

export default function EnquiryForm({ open, editing, initial, meta, saving, onClose, onSave }) {
  const [f, setF] = useState(initial);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const ok = f.childName.trim() && f.parentName.trim() && f.phone.trim();
  const opts = list => list.map(x => (typeof x === "string" ? { value: x, label: x } : { value: x.id, label: x.label || x.name }));

  return (
    <Modal
      isOpen={open} onClose={() => !saving && onClose()} size="wide"
      title={editing ? `Edit enquiry: ${initial.childName}` : "New enquiry"}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => onSave(f)} loading={saving} disabled={!ok}>
            {editing ? "Save changes" : "Log enquiry"}
          </Button>
        </div>
      }
    >
      <div style={section}>Child</div>
      <div style={grid}>
        <Input label="Child's name *" value={f.childName} maxLength={80} autoFocus onChange={e => set("childName", e.target.value)} />
        <Select label="Programme" placeholder="Not decided" value={f.classSought} options={opts(meta.programmes)} onChange={e => set("classSought", e.target.value)} />
        <Input label="Date of birth" type="date" value={f.childDob} max={schoolToday()} onChange={e => set("childDob", e.target.value)} />
        <Select label="Gender" placeholder="—" value={f.childGender} options={opts(meta.genders)} onChange={e => set("childGender", e.target.value)} />
        <Input label="Wants to start" type="month" value={f.startMonth} onChange={e => set("startMonth", e.target.value)} />
      </div>

      <div style={section}>Parent</div>
      <div style={grid}>
        <Input label="Parent's name *" value={f.parentName} maxLength={80} onChange={e => set("parentName", e.target.value)} />
        <Select label="Relation" placeholder="—" value={f.relation} options={opts(meta.relations)} onChange={e => set("relation", e.target.value)} />
        <Input label="Phone *" value={f.phone} maxLength={20} inputMode="tel" onChange={e => set("phone", e.target.value)} />
        <Input label="Email" type="email" value={f.email} maxLength={120} onChange={e => set("email", e.target.value)} />
        <div style={full}>
          <Input label="Area or locality" value={f.locality} maxLength={120} onChange={e => set("locality", e.target.value)} />
        </div>
      </div>

      <div style={section}>Follow-up</div>
      <div style={grid}>
        <Select label="How they heard of us" value={f.source} options={opts(meta.sources)} onChange={e => set("source", e.target.value)} />
        {f.source === "referral"
          ? <Input label="Referred by" value={f.referredBy} maxLength={80} onChange={e => set("referredBy", e.target.value)} />
          : <span />}
        <Select label="Assigned to" placeholder="Nobody yet" value={f.assignedTo}
          options={meta.assignees.map(a => ({ value: a.id, label: a.id === meta.me ? `${a.name} (me)` : a.name }))}
          onChange={e => set("assignedTo", e.target.value)} />
        <Input label="Next follow-up" type="date" value={f.nextFollowUpAt} onChange={e => set("nextFollowUpAt", e.target.value)} />
        {!editing && (
          <div style={full}>
            <label className="yd-label" htmlFor="enq-note">What they asked about</label>
            <textarea id="enq-note" className="yd-input" rows={3} maxLength={1000} style={{ resize: "vertical", height: "auto" }}
              value={f.note} onChange={e => set("note", e.target.value)} placeholder="Optional" />
          </div>
        )}
      </div>
    </Modal>
  );
}

const section = { fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--yd-text-muted)", margin: "4px 0 10px" };
const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px 16px", marginBottom: 18 };
const full = { gridColumn: "1 / -1" };
