/**
 * ChecklistEditor.jsx — Franchise head office · edit a checklist of sections and points
 * Used for the audit checklist and, `withDays`, for the opening checklist.
 * `api` needs template() and saveTemplate(sections); keep it the same object between renders.
 */
import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button, useToast } from "../../components/ui";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted } from "../reportCenter/reportUtils";

let key = 0;
const withKey = x => ({ ...x, k: ++key });
const toForm = sections => sections.map(s => withKey({ ...s, points: s.points.map(withKey) }));
const move = (list, i, by) => { const l = [...list]; const [m] = l.splice(i, 1); l.splice(i + by, 0, m); return l; };

export default function ChecklistEditor({ api, onDirty, appliesTo, withDays = false }) {
  const [form, setForm] = useState(null);
  const [starter, setStarter] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    try { const t = await api.template(); setForm(toForm(t.sections)); setStarter(t.starter); }
    catch (e) { setError(await reportError(e, "Could not load the checklist.")); }
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const edit = fn => { setForm(fn); setChanged(true); onDirty(true); };
  const section = (i, patch) => edit(f => f.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const points = (i, fn) => edit(f => f.map((s, j) => (j === i ? { ...s, points: fn(s.points) } : s)));

  async function save() {
    setBusy(true);
    try {
      const t = await api.saveTemplate(form.map(s => ({ id: s.id, name: s.name, points: s.points.map(p => ({ id: p.id, text: p.text, ...(withDays ? { daysBefore: p.daysBefore } : {}) })) })));
      setForm(toForm(t.sections)); setStarter(false); setChanged(false); onDirty(false);
      show("Checklist saved.", "success");
    } catch (e) { show(await reportError(e, "Could not save the checklist."), "error"); }
    finally { setBusy(false); }
  }

  if (!form) return error ? <ErrorLine error={error} onRetry={load} /> : <p style={muted}>Loading…</p>;
  return (
    <div style={{ display: "grid", gap: 14, maxWidth: 860 }}>
      <p style={{ margin: 0, fontSize: 14 }}>{starter ? "This is a starting checklist. Change it to match your brand. " : ""}Changes apply to {appliesTo} from now on.</p>
      {form.map((s, i) => (
        <section key={s.k} style={{ ...card, padding: 16, display: "grid", gap: 8 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input className="yd-input" style={{ fontWeight: 700 }} aria-label={`Section ${i + 1} name`} placeholder="Section name" maxLength={80} value={s.name} onChange={e => section(i, { name: e.target.value })} />
            <RowButtons what={`section ${s.name}`} onUp={i > 0 && (() => edit(f => move(f, i, -1)))} onDown={i < form.length - 1 && (() => edit(f => move(f, i, 1)))}
              onRemove={() => { if (!s.points.some(p => p.text) || window.confirm(`Remove “${s.name}” and its ${s.points.length} points?`)) edit(f => f.filter((_, j) => j !== i)); }} />
          </div>
          {s.points.map((p, n) => (
            <div key={p.k} style={{ display: "flex", gap: 6, alignItems: "center", paddingLeft: 16 }}>
              <input className="yd-input" aria-label={`Point ${n + 1} in ${s.name}`} placeholder={withDays ? "What needs to be done" : "What to check"} maxLength={200} value={p.text}
                onChange={e => points(i, l => l.map((x, j) => (j === n ? { ...x, text: e.target.value } : x)))} />
              {withDays && (
                <label style={{ ...muted, display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
                  <input className="yd-input" type="number" min="0" max="730" step="1" style={{ width: 76 }} aria-label={`Days before opening for ${p.text || "this point"}`} value={p.daysBefore ?? ""}
                    onChange={e => points(i, l => l.map((x, j) => (j === n ? { ...x, daysBefore: e.target.value } : x)))} />
                  days before
                </label>
              )}
              <RowButtons what={`point ${p.text}`} onUp={n > 0 && (() => points(i, l => move(l, n, -1)))} onDown={n < s.points.length - 1 && (() => points(i, l => move(l, n, 1)))}
                onRemove={() => points(i, l => l.filter((_, j) => j !== n))} />
            </div>
          ))}
          <div style={{ paddingLeft: 16 }}><Button size="sm" variant="ghost" leftIcon={<Plus size={14} />} onClick={() => points(i, l => [...l, withKey({ text: "" })])}>Add point</Button></div>
        </section>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <Button variant="outline" leftIcon={<Plus size={14} />} onClick={() => edit(f => [...f, withKey({ name: "", points: [withKey({ text: "" })] })])}>Add section</Button>
        <Button variant="primary" loading={busy} disabled={!changed} onClick={save}>Save checklist</Button>
      </div>
    </div>
  );
}

function RowButtons({ what, onUp, onDown, onRemove }) {
  return (
    <span style={{ display: "flex", flexShrink: 0 }}>
      <Button size="xs" variant="ghost" disabled={!onUp} onClick={onUp || undefined} aria-label={`Move ${what} up`}><ArrowUp size={13} /></Button>
      <Button size="xs" variant="ghost" disabled={!onDown} onClick={onDown || undefined} aria-label={`Move ${what} down`}><ArrowDown size={13} /></Button>
      <Button size="xs" variant="ghost" onClick={onRemove} aria-label={`Remove ${what}`}><X size={13} /></Button>
    </span>
  );
}
