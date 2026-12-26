/**
 * ScheduleTab.jsx — the school's vaccine schedule. The IAP doses come
 * preloaded; a school switches off any it does not track and adds its own
 * (name and age in months). Changing it changes every child's due dates and
 * reminders at once.
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Switch } from "../../components/ui";
import vaccinationService, { vaccinationError } from "../../services/vaccinationService";
import { byGroup, fmtDate, muted, errorBox, field, panel } from "./vaccinationMeta";

export default function ScheduleTab({ can, toast, onChanged }) {
  const [data, setData] = useState(null);
  const [off, setOff] = useState(new Set());
  const [custom, setCustom] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const d = await vaccinationService.schedule();
      setData(d);
      setOff(new Set(d.iap.filter(x => !x.on).map(x => x.code)));
      setCustom(d.custom.map(c => ({ ...c })));
      setDirty(false);
    } catch (e) { setError(vaccinationError(e, "Could not load the schedule.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const toggle = (code, on) => { const n = new Set(off); if (on) n.delete(code); else n.add(code); setOff(n); setDirty(true); };
  const edit = (i, k, v) => { setCustom(c => c.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setDirty(true); };

  const save = async () => {
    setSaving(true);
    try {
      await vaccinationService.saveSchedule({ off: [...off], custom: custom.map(c => ({ ...c, atMonths: Number(c.atMonths) })) });
      toast("Schedule saved. Due dates and reminders now follow it.", "success");
      await load(); onChanged();
    } catch (e) { toast(vaccinationError(e), "error"); }
    finally { setSaving(false); }
  };

  if (error) return <div style={errorBox}>{error}</div>;
  if (!data) return <p style={muted}>Loading…</p>;
  const editable = !!can.edit;

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 820 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <p style={{ ...muted, margin: 0, flex: 1 }}>
          Indian Academy of Pediatrics (IAP) schedule, birth to six years. Optional vaccines are ones parents may choose; they can mark them skipped.
          {data.updatedAt && ` Last changed ${fmtDate(data.updatedAt)}${data.updatedByName ? ` by ${data.updatedByName}` : ""}.`}
        </p>
        {editable && <Button variant="primary" size="sm" disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : "Save schedule"}</Button>}
      </div>

      <section style={panel}>
        <h3 style={h3}>IAP vaccines</h3>
        {byGroup(data.iap).map(g => (
          <div key={g.group} style={{ marginTop: 10 }}>
            <div style={{ ...muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{g.group}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 6, marginTop: 4 }}>
              {g.doses.map(d => (
                <div key={d.code} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                  <Switch checked={!off.has(d.code)} disabled={!editable} onChange={on => toggle(d.code, on)} aria-label={d.name} />
                  <span style={{ opacity: off.has(d.code) ? 0.5 : 1 }}>{d.name}{d.optional && <span style={muted}> · optional</span>}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section style={panel}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h3 style={h3}>School's own vaccines</h3>
          {editable && <Button size="xs" variant="outline" onClick={() => { setCustom(c => [...c, { name: "", atMonths: 12, note: "" }]); setDirty(true); }}>Add vaccine</Button>}
        </div>
        {!custom.length ? <p style={{ ...muted, margin: "8px 0 0" }}>None. Add one for a vaccine not in the IAP list, such as Japanese Encephalitis where it is given locally.</p> : (
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {custom.map((c, i) => (
              <div key={c.code || `new-${i}`} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input style={{ ...field, width: 240 }} placeholder="Vaccine name" maxLength={60} disabled={!editable} value={c.name} onChange={e => edit(i, "name", e.target.value)} />
                <label style={muted}>at{" "}
                  <input type="number" min={0} max={120} step={1} style={{ ...field, width: 70 }} disabled={!editable} value={c.atMonths} onChange={e => edit(i, "atMonths", e.target.value)} /> months
                </label>
                <input style={{ ...field, flex: 1, minWidth: 160 }} placeholder="Note (optional)" maxLength={120} disabled={!editable} value={c.note || ""} onChange={e => edit(i, "note", e.target.value)} />
                {editable && <Button size="xs" variant="ghost" onClick={() => { setCustom(cs => cs.filter((_, j) => j !== i)); setDirty(true); }}>Remove</Button>}
              </div>
            ))}
          </div>
        )}
      </section>
      {!editable && <p style={muted}>Only owners and admins can change the schedule.</p>}
    </div>
  );
}

const h3 = { margin: 0, fontSize: 14, fontWeight: 700, color: "var(--yd-charcoal)" };
