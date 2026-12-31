/**
 * EnquiryForm.jsx — save a new enquiry, or edit one (Admissions & Enquiries).
 *
 * New: six fields (child, parent, phone required; programme, how they heard,
 * call back on), the rest under "More details", so the desk can save a call
 * in seconds. As the phone is typed, an open enquiry with the same number is
 * shown with "Open it", so one family doesn't end up twice. Editing shows
 * every field. The page saves.
 */
import { useEffect, useState } from "react";
import { Modal, Input, Select, Button } from "../../components/ui";
import enquiryService from "../../services/enquiryService";
import { schoolToday } from "../../utils/schoolDate";
import Face from "./Face";
import { labelOf, dayText } from "./admissionsMeta";
import "./admissions.css";

export default function EnquiryForm({ open, editing, initial, meta, saving, onClose, onSave, onOpenExisting }) {
  const [f, setF] = useState(initial);
  const [more, setMore] = useState(!!editing);
  const [found, setFound] = useState({ key: "", list: [] });   // match results for one phone number
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const ok = f.childName.trim() && f.parentName.trim() && f.phone.trim();
  const opts = list => list.map(x => (typeof x === "string" ? { value: x, label: x } : { value: x.id, label: x.label || x.name }));
  const today = schoolToday();

  // Same phone already asking? Looked up once ten digits are in.
  const digits = f.phone.replace(/\D/g, "");
  useEffect(() => {
    if (editing || digits.length < 10) return undefined;
    let live = true;
    const t = setTimeout(() => {
      enquiryService.match(digits).then(list => { if (live) setFound({ key: digits, list: list || [] }); }).catch(() => {});
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [digits, editing]);

  const match = !editing && digits.length >= 10 && found.key === digits ? found.list[0] : null;

  return (
    <Modal
      isOpen={open} onClose={() => !saving && onClose()} size={more ? "wide" : undefined}
      title={editing ? `Edit ${initial.childName}'s enquiry` : "New enquiry"}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => onSave(f)} loading={saving} disabled={!ok}>
            {editing ? "Save changes" : "Save enquiry"}
          </Button>
        </div>
      }
    >
      <div className="ad-form">
        <Input label="Child's name *" value={f.childName} maxLength={80} autoFocus onChange={e => set("childName", e.target.value)} />
        <Input label="Parent's name *" value={f.parentName} maxLength={80} onChange={e => set("parentName", e.target.value)} />
        <Input label="Phone *" value={f.phone} maxLength={20} inputMode="tel" onChange={e => set("phone", e.target.value)} />
        <Select label="Programme" placeholder="Not decided" value={f.classSought} options={opts(meta.programmes)} onChange={e => set("classSought", e.target.value)} />

        {match && (
          <div className="ad-match" role="status">
            <Face name={match.childName} size={34} />
            <div className="g">
              <b>This number already asked for {match.childName}</b>
              <small>{labelOf(meta.stages, match.stage)} · {match.parentName}{match.createdAt ? ` · enquired ${dayText(match.createdAt, today)}` : ""}</small>
            </div>
            {onOpenExisting && <Button size="sm" variant="outline" onClick={() => onOpenExisting(match.id)}>Open it</Button>}
          </div>
        )}

        <Select label="How they heard of us" value={f.source} options={opts(meta.sources)} onChange={e => set("source", e.target.value)} />
        <Input label="Call back on" type="date" value={f.nextFollowUpAt} min={editing ? undefined : today} onChange={e => set("nextFollowUpAt", e.target.value)} />
        {f.source === "referral" && <Input label="Referred by" value={f.referredBy} maxLength={80} onChange={e => set("referredBy", e.target.value)} />}

        {!more ? (
          <button type="button" className="ad-more" onClick={() => setMore(true)}>
            ＋ More details<span>date of birth, email, area, what they asked about, assigned to</span>
          </button>
        ) : (
          <>
            <Input label="Date of birth" type="date" value={f.childDob} max={today} onChange={e => set("childDob", e.target.value)} />
            <Select label="Gender" placeholder="—" value={f.childGender} options={opts(meta.genders)} onChange={e => set("childGender", e.target.value)} />
            <Input label="Wants to start" type="month" value={f.startMonth} onChange={e => set("startMonth", e.target.value)} />
            <Select label="Parent is the child's" placeholder="—" value={f.relation} options={opts(meta.relations)} onChange={e => set("relation", e.target.value)} />
            <Input label="Email" type="email" value={f.email} maxLength={120} onChange={e => set("email", e.target.value)} />
            <Input label="Area or locality" value={f.locality} maxLength={120} onChange={e => set("locality", e.target.value)} />
            <Select label="Assigned to" placeholder="Nobody yet" value={f.assignedTo}
              options={meta.assignees.map(a => ({ value: a.id, label: a.id === meta.me ? `${a.name} (me)` : a.name }))}
              onChange={e => set("assignedTo", e.target.value)} />
            {!editing && (
              <div className="full">
                <label className="yd-label" htmlFor="enq-note">What they asked about</label>
                <textarea id="enq-note" className="yd-input" rows={3} maxLength={1000} style={{ height: "auto" }}
                  value={f.note} onChange={e => set("note", e.target.value)} placeholder="Optional" />
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
