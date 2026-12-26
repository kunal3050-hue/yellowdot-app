/**
 * StudentBadges.jsx — the QR badge for each child, scanned at the Gate Register.
 * Shown on the QR Management page, under the centre's own QR.
 */
import { useEffect, useMemo, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import attendanceService from "../../services/attendanceService";

const FIELD = {
  height: 40, padding: "0 12px", fontSize: 14, minWidth: 0, boxSizing: "border-box",
  border: "1.5px solid var(--yd-border)", borderRadius: 10,
  background: "var(--yd-surface)", color: "var(--yd-charcoal)",
};

function download(student) {
  const canvas = document.getElementById(`badge-${student.id}`);
  if (!canvas) return;
  const link = document.createElement("a");
  link.download = `QR-${student.name}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

export default function StudentBadges() {
  const [students, setStudents] = useState(null); // null while loading
  const [failed,   setFailed]   = useState(false);
  const [search,   setSearch]   = useState("");
  const [cls,      setCls]      = useState("");

  useEffect(() => {
    let live = true;
    attendanceService.getBatchQR()
      .then(r  => { if (live) setStudents(r.students || []); })
      .catch(() => { if (live) { setStudents([]); setFailed(true); } });
    return () => { live = false; };
  }, []);

  const classes = useMemo(
    () => [...new Set((students || []).map(s => s.class).filter(Boolean))].sort(),
    [students],
  );
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (students || []).filter(s =>
      (!cls || s.class === cls) && (!q || (s.name || "").toLowerCase().includes(q)));
  }, [students, search, cls]);

  let note = null;
  if (!students)          note = "Loading badges…";
  else if (failed)        note = "Could not load badges. Reload the page to try again.";
  else if (!shown.length) note = "No students match.";

  return (
    <section style={{ marginTop: 32 }} aria-labelledby="badges-title">
      <h2 id="badges-title" style={{ fontSize: 18, fontWeight: 800, color: "var(--yd-charcoal)", margin: 0 }}>
        Student badges
      </h2>
      <p style={{ fontSize: 13, color: "var(--yd-text-soft)", margin: "4px 0 14px" }}>
        Scan a badge at the Gate Register to check a child in. Tap one to download it.
      </p>

      <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <input
          style={{ ...FIELD, flex: 1 }} value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search students" aria-label="Search students"
        />
        <select style={FIELD} value={cls} onChange={e => setCls(e.target.value)} aria-label="Filter by class">
          <option value="">All classes</option>
          {classes.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {note && <p role="status" style={{ fontSize: 13, color: "var(--yd-text-muted)" }}>{note}</p>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 12 }}>
        {shown.map(s => (
          <button
            key={s.id} type="button" onClick={() => download(s)} aria-label={`Download badge for ${s.name}`}
            style={{
              display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: 12, minWidth: 0,
              background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 14, cursor: "pointer",
            }}
          >
            <QRCodeCanvas id={`badge-${s.id}`} value={s.qrPayload} size={110} level="M" marginSize={2} />
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--yd-charcoal)", textAlign: "center" }}>{s.name}</span>
            <span style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>{s.class}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
