/**
 * ChecklistEditor.jsx — create or change a checklist (managers, on a computer).
 * The kind is picked once: runs already made would not match a new one.
 * Changes apply to runs made from now on; runs already made keep their items.
 */
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button, Input, Modal, Select } from "../../components/ui";
import staffChecklistService, { checklistError } from "../../services/staffChecklistService";
import { KIND_EMOJI, localToday } from "./checklistMeta";

let seq = 0;
const blankItem = () => ({ key: `new${++seq}`, text: "", photoRequired: false });

function initial(checklist) {
  if (checklist) {
    return {
      ...checklist,
      items: checklist.items.map(i => ({ ...i, key: i.id })),
      schedule: { days: [], frequency: "weekly", weekday: "mon", dayOfMonth: 1, dueTime: "", dueDate: "", ...checklist.schedule },
    };
  }
  return {
    kind: "daily", title: "", items: [blankItem(), blankItem()],
    schedule: { days: ["mon", "tue", "wed", "thu", "fri", "sat"], frequency: "weekly", weekday: "fri", dayOfMonth: 1, dueTime: "09:00", dueDate: localToday() },
    assign: { roles: [], userIds: [], classId: "" }, completion: "each",
  };
}

export default function ChecklistEditor({ checklist, meta, options, onClose, onSaved, toast }) {
  const [form, setForm] = useState(() => initial(checklist));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const editing = !!checklist;

  const set = patch => setForm(f => ({ ...f, ...patch }));
  const setSchedule = patch => setForm(f => ({ ...f, schedule: { ...f.schedule, ...patch } }));
  const setAssign = patch => setForm(f => ({ ...f, assign: { ...f.assign, ...patch } }));
  const setItem = (key, patch) => setForm(f => ({ ...f, items: f.items.map(i => (i.key === key ? { ...i, ...patch } : i)) }));
  const move = (idx, by) => setForm(f => {
    const items = [...f.items];
    const [x] = items.splice(idx, 1);
    items.splice(idx + by, 0, x);
    return { ...f, items };
  });
  const toggleIn = (list, v) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  const staff = useMemo(() => {
    const q = staffFilter.trim().toLowerCase();
    return (options?.staff || []).filter(s => !q || s.name.toLowerCase().includes(q));
  }, [options, staffFilter]);

  const filled = form.items.filter(i => i.text.trim());
  const problems = [
    !form.title.trim() && "Give the checklist a name.",
    filled.length === 0 && "Add at least one item.",
    form.kind === "daily" && !form.schedule.days.length && "Pick the days it is done on.",
    form.kind !== "onboarding" && !form.schedule.dueTime && "Set the time it is due by.",
    form.kind === "oneoff" && !form.schedule.dueDate && "Pick the date it is due.",
    !form.assign.roles.length && !form.assign.userIds.length && "Assign it to a role or to named staff.",
  ].filter(Boolean);

  const save = async () => {
    setSaving(true); setError("");
    const s = form.schedule;
    const schedule = form.kind === "daily" ? { days: s.days, dueTime: s.dueTime }
      : form.kind === "audit" ? (s.frequency === "monthly" ? { frequency: "monthly", dayOfMonth: Number(s.dayOfMonth), dueTime: s.dueTime } : { frequency: "weekly", weekday: s.weekday, dueTime: s.dueTime })
      : form.kind === "oneoff" ? { dueDate: s.dueDate, dueTime: s.dueTime }
      : { dueTime: s.dueTime || "" };
    const body = {
      kind: form.kind, title: form.title, schedule, completion: form.completion,
      items: filled.map(({ id, text, photoRequired }) => ({ id, text, photoRequired })),
      assign: { roles: form.assign.roles, userIds: form.assign.userIds, classId: form.assign.classId || "" },
    };
    try {
      const saved = editing ? await staffChecklistService.update(checklist.id, body) : await staffChecklistService.create(body);
      toast(editing ? "Checklist saved. Changes apply from the next list." : "Checklist created.", "success");
      onSaved(saved);
    } catch (e) { setError(checklistError(e)); }
    finally { setSaving(false); }
  };

  return (
    <Modal
      isOpen onClose={onClose} size="wide" closeOnBackdrop={false}
      title={editing ? `Edit “${checklist.title}”` : "New checklist"}
      footer={(
        <div style={{ display: "flex", gap: 8, alignItems: "center", width: "100%" }}>
          <span style={{ ...muted, flex: 1 }}>{problems[0] || (editing ? "Lists already made keep their items." : "")}</span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} disabled={problems.length > 0} onClick={save}>{editing ? "Save checklist" : "Create checklist"}</Button>
        </div>
      )}
    >
      {error && <div style={errorBox}>{error}</div>}

      {!editing && (
        <Field label="Kind">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {meta.kinds.map(k => (
              <button key={k.id} type="button" onClick={() => set({ kind: k.id, completion: k.id === "onboarding" ? "anyone" : form.completion })}
                style={{ ...choice, ...(form.kind === k.id ? choiceOn : {}) }} aria-pressed={form.kind === k.id}>
                <span style={{ fontSize: 18 }}>{KIND_EMOJI[k.id]}</span>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{k.label}</span>
              </button>
            ))}
          </div>
        </Field>
      )}

      <Input label="Name" value={form.title} maxLength={80} placeholder="Opening checks" onChange={e => set({ title: e.target.value })} />

      <Field label={`Items (${filled.length} of ${meta.maxItems})`}>
        <div style={{ display: "grid", gap: 6 }}>
          {form.items.map((it, idx) => (
            <div key={it.key} style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ ...muted, width: 18, textAlign: "right" }}>{idx + 1}.</span>
              <input className="yd-input" style={{ flex: 1 }} value={it.text} maxLength={120} placeholder="What needs doing"
                aria-label={`Item ${idx + 1}`} onChange={e => setItem(it.key, { text: e.target.value })} />
              <label style={{ ...muted, display: "flex", gap: 4, alignItems: "center", whiteSpace: "nowrap" }}>
                <input type="checkbox" checked={it.photoRequired} onChange={e => setItem(it.key, { photoRequired: e.target.checked })} /> Photo
              </label>
              <Button size="xs" variant="ghost" aria-label="Move up" disabled={idx === 0} onClick={() => move(idx, -1)}><ArrowUp size={14} /></Button>
              <Button size="xs" variant="ghost" aria-label="Move down" disabled={idx === form.items.length - 1} onClick={() => move(idx, 1)}><ArrowDown size={14} /></Button>
              <Button size="xs" variant="ghost" aria-label="Remove item" disabled={form.items.length === 1}
                onClick={() => set({ items: form.items.filter(i => i.key !== it.key) })}><Trash2 size={14} /></Button>
            </div>
          ))}
        </div>
        <Button size="sm" variant="outline" leftIcon={<Plus size={14} />} style={{ marginTop: 8 }}
          disabled={form.items.length >= meta.maxItems} onClick={() => set({ items: [...form.items, blankItem()] })}>Add item</Button>
      </Field>

      <Field label="When">
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          {form.kind === "daily" && (
            <div style={{ display: "flex", gap: 6 }}>
              {meta.days.map(d => (
                <button key={d.id} type="button" onClick={() => setSchedule({ days: toggleIn(form.schedule.days, d.id) })}
                  style={{ ...pill, ...(form.schedule.days.includes(d.id) ? pillOn : {}) }} aria-pressed={form.schedule.days.includes(d.id)}>
                  {d.label.slice(0, 3)}
                </button>
              ))}
            </div>
          )}
          {form.kind === "audit" && (
            <>
              <div style={{ width: 140 }}>
                <Select label="Repeats" value={form.schedule.frequency} options={[{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]}
                  onChange={e => setSchedule({ frequency: e.target.value })} />
              </div>
              {form.schedule.frequency === "weekly" ? (
                <div style={{ width: 160 }}>
                  <Select label="On" value={form.schedule.weekday} options={meta.days.map(d => ({ value: d.id, label: d.label }))}
                    onChange={e => setSchedule({ weekday: e.target.value })} />
                </div>
              ) : (
                <div style={{ width: 160 }}>
                  <Select label="On day" value={String(form.schedule.dayOfMonth)}
                    options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: i + 1 === 31 ? "31 (or month end)" : String(i + 1) }))}
                    onChange={e => setSchedule({ dayOfMonth: Number(e.target.value) })} />
                </div>
              )}
            </>
          )}
          {form.kind === "oneoff" && (
            <div style={{ width: 170 }}>
              <Input label="Due date" type="date" value={form.schedule.dueDate} onChange={e => setSchedule({ dueDate: e.target.value })} />
            </div>
          )}
          <div style={{ width: 140 }}>
            <Input label={form.kind === "onboarding" ? "Due by (optional)" : "Due by"} type="time" value={form.schedule.dueTime} onChange={e => setSchedule({ dueTime: e.target.value })} />
          </div>
        </div>
        {form.kind === "onboarding" && <p style={muted}>You start it for each new joiner, with the date it should be finished by.</p>}
      </Field>

      <Field label="Who does it">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {meta.roles.map(r => (
            <button key={r.id} type="button" onClick={() => setAssign({ roles: toggleIn(form.assign.roles, r.id) })}
              style={{ ...pill, ...(form.assign.roles.includes(r.id) ? pillOn : {}) }} aria-pressed={form.assign.roles.includes(r.id)}>
              All {r.label.toLowerCase()}
            </button>
          ))}
        </div>
        <div style={{ border: "1px solid var(--yd-border)", borderRadius: 10, padding: 8 }}>
          <input className="yd-input" placeholder="…or pick named staff" value={staffFilter} onChange={e => setStaffFilter(e.target.value)} style={{ marginBottom: 6 }} />
          <div style={{ maxHeight: 150, overflowY: "auto", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2 }}>
            {staff.map(s => (
              <label key={s.userId} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, padding: "3px 4px" }}>
                <input type="checkbox" checked={form.assign.userIds.includes(s.userId)} onChange={() => setAssign({ userIds: toggleIn(form.assign.userIds, s.userId) })} />
                {s.name} <span style={muted}>{ROLE_NAME[s.role] || s.role}</span>
              </label>
            ))}
            {staff.length === 0 && <span style={muted}>No staff match.</span>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 12, marginTop: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ width: 220 }}>
            <Select label="Class (optional)" value={form.assign.classId || ""} placeholder="No class"
              options={(options?.classes || []).map(c => ({ value: c.id, label: c.name }))} onChange={e => setAssign({ classId: e.target.value })} />
          </div>
          <div style={{ display: "flex", gap: 14, fontSize: 13, paddingBottom: 8 }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="radio" name="completion" checked={form.completion === "each"} onChange={() => set({ completion: "each" })} />
              Each person does their own
            </label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="radio" name="completion" checked={form.completion === "anyone"} onChange={() => set({ completion: "anyone" })} />
              One shared list, anyone ticks
            </label>
          </div>
        </div>
      </Field>
    </Modal>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ margin: "14px 0" }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--yd-charcoal)", marginBottom: 6 }}>{label}</div>
      {children}
    </div>
  );
}

const ROLE_NAME = { teacher: "Teacher", reception: "Reception", accountant: "Accountant", center_admin: "Centre admin", center_owner: "Owner", admin: "Principal" };

const muted    = { color: "var(--yd-text-muted)", fontSize: 12 };
const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13 };
const choice   = { display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "10px 6px", borderRadius: 10,
  border: "1.5px solid var(--yd-border)", background: "var(--yd-surface)", cursor: "pointer", color: "var(--yd-charcoal)" };
const choiceOn = { borderColor: "var(--yd-yellow, #F5B800)", background: "var(--yd-yellow-50, #FFF9E6)" };
const pill     = { padding: "5px 11px", borderRadius: 999, border: "1.5px solid var(--yd-border)", background: "var(--yd-surface)",
  fontSize: 13, cursor: "pointer", color: "var(--yd-charcoal)" };
const pillOn   = { borderColor: "var(--yd-yellow, #F5B800)", background: "var(--yd-yellow-50, #FFF9E6)", fontWeight: 600 };
