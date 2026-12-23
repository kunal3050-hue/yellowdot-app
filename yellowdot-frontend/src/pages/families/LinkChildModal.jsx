/**
 * LinkChildModal.jsx — pick a child to add to this family.
 * A child already in another family can be moved; the server takes them out
 * of the old family first, so they are never in two.
 */
import { useEffect, useMemo, useState } from "react";
import { Modal, Button, SearchBar } from "../../components/ui";
import familyService, { familyError } from "../../services/familyService";
import { getStudents } from "../../services/studentService";
import { muted } from "./familyFormat";

export default function LinkChildModal({ family, onClose, onLinked }) {
  const [students, setStudents] = useState(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    getStudents()
      .then(list => setStudents(list.filter(s => String(s.status || "Active").toLowerCase() === "active")))
      .catch(err => { setStudents([]); setError(familyError(err, "Could not load children.")); });
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (students || [])
      .filter(s => !family.studentIds.includes(s.studentId))
      .filter(s => !needle || [s.studentName, s.studentId, s.class, s.fatherName, s.motherName]
        .some(v => String(v || "").toLowerCase().includes(needle)))
      // Children with no family first: they are the likely ones.
      .sort((a, b) => Number(Boolean(a.familyId)) - Number(Boolean(b.familyId)) || String(a.studentName).localeCompare(String(b.studentName)))
      .slice(0, 40);
  }, [students, q, family.studentIds]);

  async function link(s) {
    setBusy(s.studentId); setError("");
    try {
      await familyService.linkStudent(family.familyId, s.studentId);
      onLinked(s.studentName || s.studentId);
    } catch (err) {
      setError(familyError(err, "Could not link this child."));
      setBusy("");
    }
  }

  return (
    <Modal isOpen onClose={onClose} title="Link a child" size="wide" footer={<Button variant="outline" onClick={onClose}>Done</Button>}>
      <SearchBar value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} placeholder="Search child, class or parent name" autoFocus />
      {error && <p role="alert" style={{ color: "var(--yd-danger)", fontSize: 13 }}>{error}</p>}
      <div style={{ marginTop: 12, maxHeight: 420, overflowY: "auto", display: "grid", gap: 6 }}>
        {students === null && <p style={muted}>Loading children…</p>}
        {students && shown.length === 0 && <p style={muted}>{q ? "No child matches that search." : "Every active child is already in this family."}</p>}
        {shown.map(s => (
          <div key={s.studentId} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 10px", border: "1px solid var(--yd-border)", borderRadius: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{s.studentName || s.studentId}</div>
              <div style={muted}>
                {[s.class, [s.fatherName, s.motherName].filter(Boolean).join(" & ")].filter(Boolean).join(" · ")}
                {s.familyId && " · in another family (linking moves them here)"}
              </div>
            </div>
            <Button size="sm" variant={s.familyId ? "outline" : "primary"} loading={busy === s.studentId} disabled={Boolean(busy)} onClick={() => link(s)}>
              {s.familyId ? "Move here" : "Link"}
            </Button>
          </div>
        ))}
      </div>
    </Modal>
  );
}
