/**
 * FamilyFormModal.jsx — create or edit a family.
 * Creating also picks the children in the same step: children whose parent
 * phone or email matches what is typed are ticked automatically (staff can
 * untick). A child already in another family is moved by the server, so a
 * child is never in two. Editing changes only the guardian details; children
 * are added and removed on the family itself.
 */
import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Modal, Button, Input, FormGrid, SearchBar, Avatar } from "../../components/ui";
import familyService, { familyError } from "../../services/familyService";
import { getStudents } from "../../services/studentService";
import { muted, dobLabel, isoDob, phoneKey } from "./familyFormat";

const EMPTY = {
  guardian1Name: "", guardian2Name: "", primaryContact: "", alternateContact: "", email: "", address: "",
};

const isActive = s => String(s.status || "Active").toLowerCase() === "active";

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
  const [students, setStudents] = useState(null);
  const [manual, setManual] = useState({});          // studentId → true/false once staff tick or untick
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  useEffect(() => {
    if (isEdit) return;
    getStudents()
      .then(list => setStudents(list.filter(isActive)))
      .catch(() => setStudents([]));
  }, [isEdit]);

  // Children who share a phone or email with what has been typed.
  const matches = useMemo(() => {
    const phones = [form.primaryContact, form.alternateContact].map(phoneKey).filter(p => p.length === 10);
    const email = form.email.trim().toLowerCase();
    const out = new Map();
    for (const s of students || []) {
      const sp = [s.fatherWhatsApp, s.motherWhatsApp, s.fatherPhone, s.motherPhone].map(phoneKey);
      const se = [s.fatherEmail, s.motherEmail].map(v => String(v || "").trim().toLowerCase());
      if (phones.some(p => sp.includes(p))) out.set(s.studentId, "Same phone");
      else if (email && se.includes(email)) out.set(s.studentId, "Same email");
    }
    return out;
  }, [students, form.primaryContact, form.alternateContact, form.email]);

  const isPicked = id => manual[id] ?? matches.has(id);
  const picked = (students || []).filter(s => isPicked(s.studentId))
    .sort((a, b) => (isoDob(a.dob) || "9999").localeCompare(isoDob(b.dob) || "9999"));

  const needle = q.trim().toLowerCase();
  const rank = s => (isPicked(s.studentId) ? 0 : matches.has(s.studentId) ? 1 : s.familyId ? 3 : 2);
  const shown = (students || [])
    .filter(s => !needle || [s.studentName, s.class, s.fatherName, s.motherName].some(v => String(v || "").toLowerCase().includes(needle)))
    .sort((a, b) => rank(a) - rank(b) || String(a.studentName).localeCompare(String(b.studentName)))
    .slice(0, needle ? 40 : 6);

  async function save(e) {
    e?.preventDefault();
    if (!form.guardian1Name.trim() && !form.guardian2Name.trim()) return setError("Enter at least one parent or guardian's name.");
    if (!form.primaryContact.trim()) return setError("Enter a phone number.");
    setSaving(true); setError("");
    try {
      const res = isEdit
        ? await familyService.update(initial.familyId, form)
        : await familyService.create({ ...form, studentIds: picked.map(s => s.studentId) });
      onSaved(isEdit ? initial.familyId : res.familyId, picked.length);
    } catch (err) {
      setError(familyError(err, "Could not save the family."));
    } finally {
      setSaving(false);
    }
  }

  const createLabel = picked.length ? `Create family with ${picked.length} ${picked.length === 1 ? "child" : "children"}` : "Create family";

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isEdit ? "Edit family" : "New family"}
      size={isEdit ? undefined : "wide"}
      footer={(
        <>
          {!isEdit && picked.length > 1 && (
            <span style={{ ...muted, flex: 1, fontSize: 12.5 }}>
              {picked[0].studentName} is the eldest and pays full fee; {picked.slice(1).map(s => s.studentName).join(", ")} {picked.length === 2 ? "counts" : "count"} for the sibling discount.
            </span>
          )}
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={saving}>{isEdit ? "Save" : createLabel}</Button>
        </>
      )}
    >
      <form onSubmit={save}>
        <FormGrid>
          <Input label="Father / guardian" value={form.guardian1Name} onChange={set("guardian1Name")} autoFocus />
          <Input label="Mother / guardian" value={form.guardian2Name} onChange={set("guardian2Name")} />
          <Input label="Phone *" value={form.primaryContact} onChange={set("primaryContact")} placeholder="+91 98765 43210" />
          <Input label="Email" type="email" value={form.email} onChange={set("email")} placeholder="Optional" />
          <Input label="Second phone" value={form.alternateContact} onChange={set("alternateContact")} placeholder="Optional" />
          <Input label="Address" value={form.address} onChange={set("address")} placeholder="Optional" />
        </FormGrid>

        {!isEdit && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6, color: "var(--yd-charcoal)" }}>Children</div>
            <SearchBar value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} placeholder="Search a child by name or class" />
            <div style={{ marginTop: 8, border: "1px solid var(--yd-border)", borderRadius: 12, overflow: "hidden", maxHeight: 300, overflowY: "auto" }}>
              {students === null && <p style={{ ...muted, padding: 12, margin: 0 }}>Loading children…</p>}
              {students && shown.length === 0 && <p style={{ ...muted, padding: 12, margin: 0 }}>{q ? "No child matches that search." : "No children found."}</p>}
              {shown.map((s, i) => {
                const on = isPicked(s.studentId);
                return (
                  <label key={s.studentId} style={{ display: "flex", alignItems: "center", gap: 11, padding: "9px 12px", borderTop: i ? "1px solid var(--yd-border)" : 0, cursor: "pointer", position: "relative", background: on ? "var(--yd-yellow-light)" : undefined }}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={e => setManual(m => ({ ...m, [s.studentId]: e.target.checked }))}
                      style={{ position: "absolute", opacity: 0, width: 1, height: 1 }}
                    />
                    <span aria-hidden style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${on ? "var(--yd-yellow)" : "var(--yd-border)"}`, background: on ? "var(--yd-yellow)" : "transparent", display: "grid", placeItems: "center", flexShrink: 0 }}>
                      {on && <Check size={13} strokeWidth={3} />}
                    </span>
                    <Avatar name={s.studentName || ""} size={32} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 600, color: "var(--yd-charcoal)" }}>{s.studentName || s.studentId}</span>
                      <span style={{ ...muted, display: "block" }}>
                        {[s.class, s.familyId ? "in another family: ticking moves them here" : s.dob ? `born ${dobLabel(s.dob)}` : ""].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {matches.has(s.studentId) && <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--yd-warning-dark, #92400E)" }}>{matches.get(s.studentId)}</span>}
                  </label>
                );
              })}
            </div>
            {!q && students && students.length > shown.length && (
              <p style={{ ...muted, fontSize: 12.5, margin: "6px 0 0" }}>Search to find any other child.</p>
            )}
          </div>
        )}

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
