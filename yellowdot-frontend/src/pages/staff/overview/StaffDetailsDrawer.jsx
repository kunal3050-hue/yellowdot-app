/**
 * StaffDetailsDrawer.jsx — fills in what a record is missing.
 *
 * One field (opened from a Fix or Add button) or everything missing. Opened
 * from "Needs you" it walks through the people one after another (`left`).
 * Only what was filled in is sent, so a blank never overwrites anything.
 */
import { useEffect, useRef, useState } from "react";
import staffService from "../../../services/staffService";
import { schoolToday } from "../../../utils/schoolDate";
import { FIELD_LABELS, centreName, firstName, plural } from "./overviewFormat";

export default function StaffDetailsDrawer({ person, field, centres, left, onSave, onSkip, onClose }) {
  // Fixed when it opens: the list reloads behind the drawer and must not remove a field being typed in.
  const [fields] = useState(() => (field ? [field] : person.missing));
  const [form, setForm] = useState(() => ({
    centre: centres.length === 1 ? centres[0] : "", role: "", phone: "", birthday: "", joiningDate: "",
    ecName: person.record.emergencyContact.name, ecRelation: person.record.emergencyContact.relation, ecMobile: "",
  }));
  const [roles, setRoles]   = useState(null);
  const [error, setError]   = useState("");
  const [saving, setSaving] = useState(false);
  const formRef = useRef(null);
  const today = schoolToday();
  const set = key => e => { setForm(f => ({ ...f, [key]: e.target.value })); setError(""); };

  useEffect(() => { formRef.current?.querySelector("input, select")?.focus(); }, []);
  useEffect(() => {
    const esc = e => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  const needsRoles = fields.includes("role");
  useEffect(() => {
    if (!needsRoles) return;
    staffService.assignableRoles().then(r => setRoles(r.roles || [])).catch(() => { setRoles([]); setError("Could not load the roles. Close this and try again."); });
  }, [needsRoles]);

  const submit = async e => {
    e.preventDefault();
    const changes = {};
    if (fields.includes("centre") && form.centre) changes.centerId = form.centre;
    if (fields.includes("role") && form.role) changes.role = form.role;
    if (fields.includes("phone") && form.phone.trim()) changes.mobile = form.phone.trim();
    if (fields.includes("birthday") && form.birthday) changes.dob = form.birthday;
    if (fields.includes("joiningDate") && form.joiningDate) changes.joiningDate = form.joiningDate;
    if (fields.includes("emergencyContact") && form.ecMobile.trim()) {
      if (form.ecMobile.replace(/\D/g, "").length < 10) { setError("Enter the emergency contact’s full phone number."); return; }
      changes.emergencyContact = { name: form.ecName.trim(), relation: form.ecRelation.trim(), mobile: form.ecMobile.trim() };
    }
    if (changes.dob && changes.dob >= today) { setError("The birthday must be the date they were born."); return; }
    if (!Object.keys(changes).length) { setError(fields.includes("emergencyContact") && form.ecName ? "Add the emergency contact’s phone number." : "Nothing filled in yet."); return; }
    setSaving(true); setError("");
    const err = await onSave(changes);
    if (err) { setError(err); setSaving(false); }
  };

  const signsIn = person.record.loginStatus === "active" || person.record.loginStatus === "invitation_sent";

  return (
    <>
      <div className="so-dim" onClick={onClose} />
      <aside className="so-drawer" role="dialog" aria-modal="true" aria-label={`Details for ${person.name}`}>
        <form ref={formRef} onSubmit={submit} noValidate>
          <h2>{person.name}</h2>
          <span className="so-soft">{field ? FIELD_LABELS[field] : "Fill in what you have. The rest can wait."}{left > 0 ? ` · ${plural(left, "more", "more")} after this` : ""}</span>

          {fields.includes("centre") && (
            <div className="so-f">
              <label htmlFor="so-centre">Centre</label>
              <select id="so-centre" className="so-in" value={form.centre} onChange={set("centre")}>
                <option value="">Choose a centre</option>
                {centres.map(c => <option key={c} value={c}>{centreName(c)}</option>)}
              </select>
              {person.centreIssue === "unknown" && <span className="so-soft">Saved now as “{person.record.centerId}”, which is not one of your centres.</span>}
            </div>
          )}
          {needsRoles && (
            <div className="so-f">
              <label htmlFor="so-role">Role</label>
              <select id="so-role" className="so-in" value={form.role} onChange={set("role")} disabled={!roles}>
                <option value="">{roles ? "Choose a role" : "Loading roles…"}</option>
                {(roles || []).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              {signsIn && <span className="so-soft">{firstName(person.name)} has a login, so this also sets what they can open.</span>}
            </div>
          )}
          {fields.includes("phone") && (
            <div className="so-f"><label htmlFor="so-phone">Phone number</label><input id="so-phone" className="so-in" type="tel" inputMode="tel" maxLength={16} value={form.phone} onChange={set("phone")} /></div>
          )}
          {fields.includes("birthday") && (
            <div className="so-f"><label htmlFor="so-dob">Date of birth</label><input id="so-dob" className="so-in" type="date" max={today} value={form.birthday} onChange={set("birthday")} /></div>
          )}
          {fields.includes("joiningDate") && (
            <div className="so-f"><label htmlFor="so-join">Joining date</label><input id="so-join" className="so-in" type="date" value={form.joiningDate} onChange={set("joiningDate")} /></div>
          )}
          {fields.includes("emergencyContact") && (
            <fieldset className="so-f">
              <legend>Emergency contact</legend>
              <input className="so-in" placeholder="Name" aria-label="Emergency contact name" maxLength={80} value={form.ecName} onChange={set("ecName")} />
              <input className="so-in" placeholder="Relation, e.g. husband" aria-label="Relation" maxLength={40} value={form.ecRelation} onChange={set("ecRelation")} />
              <input className="so-in" type="tel" inputMode="tel" placeholder="Phone number" aria-label="Emergency contact phone number" maxLength={16} value={form.ecMobile} onChange={set("ecMobile")} />
            </fieldset>
          )}

          {error && <div className="so-note" role="alert">{error}</div>}
          <div className="so-foot">
            <button type="button" className="so-btn" onClick={left > 0 ? onSkip : onClose}>{left > 0 ? "Skip" : "Cancel"}</button>
            <button type="submit" className="so-btn so-btn--y" disabled={saving}>{saving ? "Saving…" : left > 0 ? "Save and next" : "Save"}</button>
          </div>
        </form>
      </aside>
    </>
  );
}
