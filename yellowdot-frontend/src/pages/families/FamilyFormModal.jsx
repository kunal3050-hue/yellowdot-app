/**
 * FamilyFormModal.jsx — create or edit a family's guardian details.
 * Children are linked on the family page, not here.
 */
import { useState } from "react";
import { Modal, Button, Input, FormGrid } from "../../components/ui";
import familyService, { familyError } from "../../services/familyService";

const EMPTY = {
  guardian1Name: "", guardian2Name: "", primaryContact: "", alternateContact: "", email: "", address: "",
};

export default function FamilyFormModal({ initial, onClose, onSaved }) {
  const isEdit = Boolean(initial?.familyId);
  const [form, setForm] = useState(() => ({
    ...EMPTY,
    ...(initial ? {
      guardian1Name: initial.guardian1Name || "",
      guardian2Name: initial.guardian2Name || "",
      primaryContact: initial.primaryContact || "",
      alternateContact: initial.alternateContact || "",
      email: initial.email || "",
      address: initial.address || "",
    } : {}),
    active: initial?.active !== false,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function save(e) {
    e?.preventDefault();
    if (!form.guardian1Name.trim() && !form.guardian2Name.trim()) return setError("Enter at least one parent or guardian's name.");
    if (!form.primaryContact.trim()) return setError("Enter a phone number.");
    setSaving(true); setError("");
    try {
      const res = isEdit ? await familyService.update(initial.familyId, form) : await familyService.create(form);
      onSaved(isEdit ? initial.familyId : res.familyId);
    } catch (err) {
      setError(familyError(err, "Could not save the family."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isEdit ? "Edit family" : "New family"}
      footer={(
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={saving}>{isEdit ? "Save" : "Create family"}</Button>
        </>
      )}
    >
      <form onSubmit={save}>
        <FormGrid>
          <Input label="Parent / guardian 1" value={form.guardian1Name} onChange={set("guardian1Name")} autoFocus />
          <Input label="Parent / guardian 2" value={form.guardian2Name} onChange={set("guardian2Name")} />
          <Input label="Phone *" value={form.primaryContact} onChange={set("primaryContact")} placeholder="+91 98765 43210" />
          <Input label="Second phone" value={form.alternateContact} onChange={set("alternateContact")} />
          <Input label="Email" type="email" value={form.email} onChange={set("email")} />
        </FormGrid>
        <div style={{ marginTop: 12 }}>
          <Input label="Address" value={form.address} onChange={set("address")} />
        </div>
        {isEdit && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, fontSize: 14 }}>
            <input type="checkbox" checked={form.active} onChange={set("active")} />
            Family is active
          </label>
        )}
        {error && <p role="alert" style={{ color: "var(--yd-danger)", fontSize: 13, marginTop: 12 }}>{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
