/**
 * DayChanges.jsx — the school's upcoming day changes: a holiday (closed) or a
 * different list of slots for one date, for one class or the whole school.
 * A class's own change wins over a whole-school one on the same date.
 */
import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, Pencil, Trash2 } from "lucide-react";
import { Badge, Button, Input, Modal, Select } from "../../components/ui";
import timetableService, { timetableError } from "../../services/timetableService";
import SlotListEditor from "./SlotListEditor";
import { DAYS, addDays, copySlots, dayKeyOf, fmtWhen, overlapping } from "./timetableMeta";

const fmtDate = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function DayChanges({ meta, today, toast, onChanged }) {
  const [list, setList]       = useState(null);
  const [error, setError]     = useState("");
  const [editing, setEditing] = useState(null);
  const [busy, setBusy]       = useState("");
  const canEdit = !!meta.can.edit;

  const load = useCallback(async () => {
    setError("");
    try { setList(await timetableService.changes(today, addDays(today, 365))); }
    catch (e) { setError(timetableError(e, "Could not load day changes.")); }
  }, [today]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const remove = async c => {
    if (!window.confirm(`Remove the change for ${fmtDate(c.date)}? The usual timetable applies again.`)) return;
    setBusy(c.id);
    try { await timetableService.removeChange(c.id); toast("Day change removed.", "success"); load(); onChanged?.(); }
    catch (e) { toast(timetableError(e), "error"); }
    finally { setBusy(""); }
  };

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <p style={{ margin: 0, fontSize: 13, color: "var(--yd-charcoal)" }}>
          Holidays and special days. A change replaces the usual timetable for that date.
        </p>
        <div style={{ flex: 1 }} />
        {canEdit && (
          <Button size="sm" variant="primary" leftIcon={<CalendarPlus size={14} />}
            onClick={() => setEditing({ id: null, date: "", classId: "", closed: true, reason: "", slots: [] })}>
            Add day change
          </Button>
        )}
      </div>

      {error ? <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>
        : !list ? <p style={muted}>Loading…</p>
        : list.length === 0 ? <div style={empty}>No day changes coming up.</div>
        : (
          <div style={tableWrap}>
            <table style={table}>
              <thead><tr><th style={th}>Date</th><th style={th}>For</th><th style={th}>Reason</th><th style={th}>Day</th><th style={th}>Last changed</th><th style={th} /></tr></thead>
              <tbody>
                {list.map(c => (
                  <tr key={c.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={td}>{fmtDate(c.date)}</td>
                    <td style={td}>{c.className}</td>
                    <td style={td}>{c.reason}</td>
                    <td style={td}>{c.closed ? <Badge variant="danger" dot>Closed</Badge> : <Badge variant="warn" dot>{c.slots.length} {c.slots.length === 1 ? "slot" : "slots"}</Badge>}</td>
                    <td style={{ ...td, ...muted }}>{c.updatedByName} {fmtWhen(c.updatedAt)}</td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {canEdit && <Button size="xs" variant="ghost" leftIcon={<Pencil size={13} />} onClick={() => setEditing({ ...c, slots: c.slots })}>Edit</Button>}
                      {meta.can.delete && <Button size="xs" variant="ghost" leftIcon={<Trash2 size={13} />} loading={busy === c.id} onClick={() => remove(c)}>Remove</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {editing && (
        <ChangeDialog meta={meta} today={today} initial={editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast("Day change saved.", "success"); load(); onChanged?.(); }} toast={toast} />
      )}
    </>
  );
}

function ChangeDialog({ meta, today, initial, onClose, onSaved, toast }) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [filling, setFilling] = useState(false);
  const set = patch => setDraft(d => ({ ...d, ...patch }));
  const isSunday = draft.date && !dayKeyOf(draft.date);
  const ready = draft.date && !isSunday && draft.reason.trim() && (draft.closed || (draft.slots.length && !overlapping(draft.slots).size));

  // Start from the class's usual timetable for that weekday.
  const fillFromUsual = async () => {
    if (!draft.classId || !draft.date || isSunday) return;
    setFilling(true);
    try {
      const t = await timetableService.template(draft.classId);
      set({ slots: copySlots(t.days[dayKeyOf(draft.date)] || []) });
    } catch (e) { toast(timetableError(e), "error"); }
    finally { setFilling(false); }
  };

  const save = async () => {
    setSaving(true);
    try {
      await timetableService.saveChange({ classId: draft.classId, date: draft.date, closed: draft.closed, reason: draft.reason, slots: draft.closed ? [] : draft.slots });
      onSaved();
    } catch (e) { toast(timetableError(e), "error"); }
    finally { setSaving(false); }
  };

  const dayName = draft.date && !isSunday ? DAYS.find(d => d.id === dayKeyOf(draft.date))?.label : "";

  return (
    <Modal isOpen onClose={onClose} title={initial.id ? "Edit day change" : "Add day change"} size="xl"
      footer={(
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={saving} disabled={!ready}>Save change</Button>
        </div>
      )}>
      <div style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div style={{ width: 180 }}>
            <Input label="Date" type="date" value={draft.date} min={today} disabled={!!initial.id}
              error={isSunday ? "The school is closed on Sundays." : ""} onChange={e => set({ date: e.target.value })} />
          </div>
          <div style={{ width: 220 }}>
            <Select label="For" value={draft.classId} disabled={!!initial.id}
              options={[{ value: "", label: "Whole school" }, ...meta.classes.map(c => ({ value: c.id, label: c.name }))]}
              onChange={e => set({ classId: e.target.value })} />
          </div>
          <div style={{ flex: "1 1 220px" }}>
            <Input label="Reason" value={draft.reason} maxLength={80} placeholder="e.g. Sports day, Diwali holiday" onChange={e => set({ reason: e.target.value })} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          <label style={radio}><input type="radio" checked={draft.closed} onChange={() => set({ closed: true })} /> School closed</label>
          <label style={radio}><input type="radio" checked={!draft.closed} onChange={() => set({ closed: false })} /> A different timetable</label>
        </div>
        {!draft.closed && (
          <div style={{ display: "grid", gap: 8 }}>
            {draft.classId && draft.date && !isSunday && (
              <div>
                <Button size="xs" variant="ghost" loading={filling} onClick={fillFromUsual}>Start from the usual {dayName}</Button>
              </div>
            )}
            <SlotListEditor slots={draft.slots} onChange={slots => set({ slots })} max={meta.maxSlotsPerDay} compact />
          </div>
        )}
        <p style={muted}>
          {draft.classId ? "Only this class changes." : "Every class changes, except a class with its own change that day."}
          {" "}Parents and teachers see the change in the app.
        </p>
      </div>
    </Modal>
  );
}

const muted     = { color: "var(--yd-text-muted)", fontSize: 12, margin: 0 };
const radio     = { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--yd-charcoal)", cursor: "pointer" };
const errorBox  = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const empty     = { textAlign: "center", padding: "40px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
const tableWrap = { border: "1px solid var(--yd-border)", borderRadius: 12, overflow: "auto", background: "var(--yd-surface)" };
const table     = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th        = { textAlign: "left", padding: "10px 12px", fontSize: 12, fontWeight: 600, color: "var(--yd-text-muted)", background: "var(--yd-bg-sunken)" };
const td        = { padding: "8px 12px", color: "var(--yd-charcoal)", verticalAlign: "middle" };
