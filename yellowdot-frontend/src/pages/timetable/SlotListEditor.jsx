/**
 * SlotListEditor.jsx — edit one day's slots: start, end, name, kind, learning
 * area and a note per row. Overlapping rows are outlined; the server refuses
 * them too. Used by the weekly editor and the day change dialog.
 */
import { Plus, Trash2 } from "lucide-react";
import { AREAS, KINDS, nextSlot, overlapping } from "./timetableMeta";

export default function SlotListEditor({ slots, onChange, max = 20, compact = false }) {
  const bad = overlapping(slots);
  const set = (i, patch) => onChange(slots.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const remove = i => onChange(slots.filter((_, k) => k !== i));
  const add = () => onChange([...slots, nextSlot(slots)]);

  return (
    <div style={{ display: "grid", gap: 6 }}>
      {slots.length === 0 && <p style={muted}>No slots yet.</p>}
      {slots.map((s, i) => (
        <div key={s.id || `new-${i}`} style={{ ...row, borderColor: bad.has(i) ? "var(--yd-danger)" : "var(--yd-border)" }}>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            <input type="time" className="yd-input" style={timeInput} value={s.start} aria-label="Starts"
              onChange={e => set(i, { start: e.target.value })} />
            <span style={muted}>–</span>
            <input type="time" className="yd-input" style={timeInput} value={s.end} aria-label="Ends"
              onChange={e => set(i, { end: e.target.value })} />
          </div>
          <input className="yd-input" style={{ ...cell, flex: "1 1 140px" }} value={s.title} maxLength={60} placeholder="e.g. Circle time"
            aria-label="Slot name" onChange={e => set(i, { title: e.target.value })} />
          <select className="yd-input" style={{ ...cell, width: 118 }} value={s.kind} aria-label="Kind" onChange={e => set(i, { kind: e.target.value })}>
            {KINDS.map(k => <option key={k.id} value={k.id}>{k.emoji} {k.label}</option>)}
          </select>
          <select className="yd-input" style={{ ...cell, width: compact ? 172 : 180 }} value={s.learningArea} aria-label="Learning area"
            onChange={e => set(i, { learningArea: e.target.value })}>
            <option value="">No learning area</option>
            {AREAS.map(a => <option key={a.id} value={a.id}>{a.emoji} {a.label}</option>)}
          </select>
          {!compact && (
            <input className="yd-input" style={{ ...cell, flex: "1 1 120px" }} value={s.note} maxLength={140} placeholder="Note (optional)"
              aria-label="Note" onChange={e => set(i, { note: e.target.value })} />
          )}
          <button type="button" onClick={() => remove(i)} style={iconBtn} aria-label={`Remove ${s.title || "slot"}`}><Trash2 size={15} /></button>
        </div>
      ))}
      {bad.size > 0 && <p style={{ ...muted, color: "var(--yd-danger)" }}>Outlined slots overlap. Change their times before saving.</p>}
      {slots.length < max && (
        <button type="button" onClick={add} style={addBtn}><Plus size={14} /> Add slot</button>
      )}
    </div>
  );
}

const muted     = { color: "var(--yd-text-muted)", fontSize: 12, margin: 0 };
const row       = { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", border: "1px solid var(--yd-border)", borderRadius: 10, padding: 6, background: "var(--yd-surface)" };
const cell      = { height: 34, padding: "4px 8px", fontSize: 13 };
const timeInput = { ...cell, width: 128 };
const iconBtn   = { background: "none", border: "none", cursor: "pointer", color: "var(--yd-text-muted)", padding: 6, display: "grid", placeItems: "center" };
const addBtn    = { display: "inline-flex", alignItems: "center", gap: 6, justifySelf: "start", background: "none", border: "1px dashed var(--yd-border)", borderRadius: 8, padding: "6px 10px", cursor: "pointer", color: "var(--yd-text-soft)", fontSize: 13 };
