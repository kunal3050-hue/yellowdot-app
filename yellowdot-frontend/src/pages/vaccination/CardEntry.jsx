/**
 * CardEntry.jsx — tick the doses a child's vaccination card shows, all at once.
 *
 * Lists every dose already due with nothing on record, by age. Required doses
 * start ticked, optional ones not; each date starts at the due date, so only
 * the dates the card shows differently need changing. Optional doses left
 * unticked go to onSave as `skipped`: recorded as not given, not overdue. Used by the staff
 * desktop panel, the staff phone sheet and the parent page, so it takes its
 * words as `labels` and draws with plain styles that suit all three.
 */
import { useMemo, useState } from "react";
import { cardDoses } from "./vaccinationMeta";

const EN = {
  hint: "Tick every dose the card shows",
  hintSub: "Dates start at the due date; change any that differ",
  tickAll: "Tick all up to today",
  notOnCard: "Not on card",
  optional: "optional",
  ticked: n => `${n} ${n === 1 ? "dose" : "doses"} ticked`,
  save: "Save card",
  saving: "Saving…",
  cancel: "Cancel",
  none: "Nothing to enter: every dose due so far is already recorded.",
};

export default function CardEntry({ vaccines, dob, today, saving, onSave, onCancel, labels = {}, footNote = "" }) {
  const L = { ...EN, ...labels };
  const doses = useMemo(() => cardDoses(vaccines), [vaccines]);
  const startDate = v => {
    let d = v.dueDate > today ? today : v.dueDate;
    if (dob && d < dob) d = dob;
    return d;
  };
  const [busy, setBusy] = useState(false);   // guards a second tap while the parent's save runs
  const [picked, setPicked] = useState(() => Object.fromEntries(doses.map(v => [v.code, { on: !v.optional, givenOn: startDate(v) }])));

  const groups = [];
  for (const v of doses) {
    const last = groups[groups.length - 1];
    if (last && last.group === v.group) last.doses.push(v); else groups.push({ group: v.group, doses: [v] });
  }
  const set = (code, patch) => setPicked(p => ({ ...p, [code]: { ...p[code], ...patch } }));
  const chosen = doses.filter(v => picked[v.code]?.on);
  const allOn = chosen.length === doses.length;

  if (!doses.length) return <p style={{ color: "#64748B", fontSize: 14, margin: "8px 0" }}>{L.none}</p>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 0, flex: 1 }}>
      <div style={hintBox}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 14 }}>{L.hint}</b>
          <span style={{ color: "#64748B", fontSize: 12.5 }}>{L.hintSub}</span>
        </div>
        <button type="button" style={ghostBtn} disabled={allOn}
          onClick={() => setPicked(p => Object.fromEntries(doses.map(v => [v.code, { ...p[v.code], on: true }])))}>{L.tickAll}</button>
      </div>

      <div style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
        {groups.map(g => (
          <div key={g.group}>
            <div style={groupHead}>{g.group}</div>
            {g.doses.map(v => {
              const p = picked[v.code] || {};
              return (
                <div key={v.code} style={doseRow}>
                  <label style={{ display: "flex", gap: 12, alignItems: "center", flex: 1, minWidth: 0, cursor: "pointer" }}>
                    <input type="checkbox" checked={!!p.on} onChange={e => set(v.code, { on: e.target.checked })} style={tick} />
                    <span style={{ fontWeight: 600, fontSize: 14 }}>
                      {v.name}{v.optional && <span style={{ color: "#64748B", fontWeight: 500 }}> · {L.optional}</span>}
                    </span>
                  </label>
                  {p.on ? (
                    <input type="date" value={p.givenOn} min={dob || undefined} max={today} aria-label={v.name}
                      onChange={e => set(v.code, { givenOn: e.target.value })} style={dateIn} />
                  ) : <span style={{ width: 162, flex: "none", color: "#94A3B8", fontSize: 13 }}>{L.notOnCard}</span>}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div style={foot}>
        <span style={{ flex: 1, color: "#64748B", fontSize: 13 }}>{L.ticked(chosen.length)}{footNote ? ` · ${footNote}` : ""}</span>
        {onCancel && <button type="button" style={ghostBtn} onClick={onCancel}>{L.cancel}</button>}
        <button type="button" style={yellowBtn} disabled={saving || busy || !chosen.length || chosen.some(v => !picked[v.code].givenOn)}
          onClick={() => {
            setBusy(true);
            const skipped = doses.filter(v => v.optional && !picked[v.code]?.on).map(v => v.code);
            Promise.resolve(onSave(chosen.map(v => ({ code: v.code, givenOn: picked[v.code].givenOn })), skipped)).catch(() => {}).finally(() => setBusy(false));
          }}>
          {saving || busy ? L.saving : L.save}
        </button>
      </div>
    </div>
  );
}

const hintBox  = { display: "flex", gap: 10, alignItems: "center", background: "#F5F7FA", borderRadius: 12, padding: "10px 12px" };
const groupHead = { fontSize: 12, fontWeight: 700, color: "#64748B", letterSpacing: ".05em", textTransform: "uppercase", margin: "12px 0 2px" };
const doseRow  = { display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: "1px solid #F1F1F1" };
const tick     = { width: 20, height: 20, accentColor: "#0F172A", flex: "none", cursor: "pointer" };
const dateIn   = { width: 162, flex: "none", height: 36, border: "1px solid #D5D9E0", borderRadius: 10, padding: "0 6px", font: "inherit", fontSize: 13, background: "#fff", color: "#0F172A" };
const foot     = { display: "flex", gap: 10, alignItems: "center", borderTop: "1px solid #EEE", paddingTop: 12 };
const ghostBtn = { font: "600 13.5px inherit", fontFamily: "inherit", height: 36, padding: "0 14px", border: "1px solid #D5D9E0", borderRadius: 10, background: "#fff", color: "#0F172A", cursor: "pointer", whiteSpace: "nowrap" };
const yellowBtn = { ...ghostBtn, height: 44, padding: "0 24px", background: "#F4C400", borderColor: "#F4C400", fontSize: 14.5 };
