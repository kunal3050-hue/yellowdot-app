/** TrainingsTab.jsx — the trainings a school keeps: who must have them, how long they last, their course. */
import { useCallback, useEffect, useState } from "react";
import { Archive, GraduationCap, Pencil, Plus, RotateCcw } from "lucide-react";
import { Badge, Button, Input, Modal } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import CourseEditor from "./CourseEditor";
import { area, empty, errorBox, muted, panel, toolbar } from "./trainingMeta";

const lastsText = m => (!m ? "does not expire" : m % 12 === 0 ? `lasts ${m / 12} ${m === 12 ? "year" : "years"}` : `lasts ${m} ${m === 1 ? "month" : "months"}`);

function whoText(r, options) {
  if (r.everyone) return "Required for everyone";
  const names = [...r.roles.map(id => options.roles.find(x => x.id === id)?.label), ...r.designationIds.map(id => options.designations.find(x => x.id === id)?.name)].filter(Boolean);
  return names.length ? `Required for ${names.join(", ")}` : "Not required";
}

export default function TrainingsTab({ meta, options, toast }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [archived, setArchived] = useState(false);
  const [form, setForm] = useState(null);
  const [course, setCourse] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try { setList(await trainingService.trainings(archived)); }
    catch (e) { setError(trainingError(e, "Could not load the trainings.")); }
  }, [archived]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const setArchive = async (t, to) => {
    if (to && !window.confirm(`Archive “${t.name}”? It is no longer required of anyone and its course closes. Records are kept.`)) return;
    try { await trainingService.archive(t.id, to); toast(to ? "Training archived." : "Training is back.", "success"); load(); }
    catch (e) { toast(trainingError(e), "error"); }
  };

  if (error) return <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  return (
    <>
      <div style={toolbar}>
        <label style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} /> Show archived</label>
        <div style={{ flex: 1 }} />
        {meta.can.create && <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} onClick={() => setForm({})}>New training</Button>}
      </div>
      {!list ? <p style={muted}>Loading…</p> : !list.length ? <div style={empty}>No trainings yet. Start with first aid, child safety (POCSO) and fire safety.</div> : (
        <div style={{ display: "grid", gap: 8 }}>
          {list.map(t => (
            <div key={t.id} style={{ ...panel, display: "flex", gap: 10, alignItems: "center", opacity: t.status === "archived" ? 0.6 : 1 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>{t.name}</strong>
                  {t.status === "archived" && <Badge>Archived</Badge>}
                  {t.course && <Badge variant={t.course.published ? "success" : "neutral"}>{t.course.published ? "Course open" : "Course draft"}</Badge>}
                </div>
                <div style={muted}>{whoText(t.requiredFor, options)} · {lastsText(t.validityMonths)}{t.certificateRequired ? " · certificate needed" : ""}</div>
              </div>
              {t.status === "archived" ? meta.can.delete && <Button size="sm" variant="ghost" leftIcon={<RotateCcw size={14} />} onClick={() => setArchive(t, false)}>Bring back</Button> : <>
                {meta.can.edit && <Button size="sm" variant="outline" leftIcon={<GraduationCap size={14} />} onClick={() => setCourse(t)}>{t.course ? "Edit course" : "Add a course"}</Button>}
                {meta.can.edit && <Button size="sm" variant="ghost" leftIcon={<Pencil size={14} />} onClick={() => setForm(t)}>Edit</Button>}
                {meta.can.delete && <Button size="sm" variant="ghost" leftIcon={<Archive size={14} />} onClick={() => setArchive(t, true)}>Archive</Button>}
              </>}
            </div>
          ))}
        </div>
      )}
      {form && <TrainingForm training={form.id ? form : null} options={options} toast={toast} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
      {course && <CourseEditor training={course} meta={meta} toast={toast} onClose={() => { setCourse(null); load(); }} />}
    </>
  );
}

function TrainingForm({ training, options, toast, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ name: "", notes: "", validityMonths: 12, certificateRequired: false, requiredFor: { everyone: false, roles: [], designationIds: [] }, ...training }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const need = f.requiredFor;
  const setNeed = patch => setF(x => ({ ...x, requiredFor: { ...x.requiredFor, ...patch } }));
  const flip = (key, id) => setNeed({ [key]: need[key].includes(id) ? need[key].filter(x => x !== id) : [...need[key], id] });
  const save = async () => {
    setSaving(true); setError("");
    const { name, notes, validityMonths, certificateRequired, requiredFor } = f;
    try { await trainingService.saveTraining(training?.id, { name, notes, validityMonths, certificateRequired, requiredFor }); toast("Training saved.", "success"); onSaved(); }
    catch (e) { setError(trainingError(e)); setSaving(false); }
  };
  const tick = (label, checked, onChange, disabled) => (
    <label key={label} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, opacity: disabled ? 0.5 : 1 }}><input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} /> {label}</label>
  );
  return (
    <Modal isOpen onClose={onClose} size="wide" title={training ? "Edit training" : "New training"} closeOnBackdrop={false}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!f.name.trim()} onClick={save}>Save</Button></>}>
      {error && <div style={errorBox} role="alert">{error}</div>}
      <div style={{ display: "grid", gap: 14 }}>
        <Input label="Name" id="tf-name" maxLength={80} placeholder="First aid" value={f.name} onChange={e => setF(x => ({ ...x, name: e.target.value }))} />
        <div>
          <label className="yd-label" htmlFor="tf-notes" style={{ display: "block", marginBottom: 6 }}>Notes for staff (optional)</label>
          <textarea id="tf-notes" className="yd-input" rows={2} maxLength={1000} style={area} value={f.notes} onChange={e => setF(x => ({ ...x, notes: e.target.value }))} />
        </div>
        <div style={{ width: 260 }}>
          <Input label="Months it lasts" id="tf-months" type="number" min={0} max={120} hint="0 means it never expires. Applies to records added from now on." value={f.validityMonths} onChange={e => setF(x => ({ ...x, validityMonths: e.target.value }))} />
        </div>
        {tick("Staff must attach a certificate when they send it in", f.certificateRequired, e => setF(x => ({ ...x, certificateRequired: e.target.checked })))}
        <div>
          <span className="yd-label" style={{ display: "block", marginBottom: 8 }}>Who must have it</span>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {tick("Everyone", need.everyone, e => setNeed({ everyone: e.target.checked }))}<span />
            {options.roles.map(r => tick(r.label, need.roles.includes(r.id), () => flip("roles", r.id), need.everyone))}
            {options.designations.map(d => tick(`${d.name} (designation)`, need.designationIds.includes(d.id), () => flip("designationIds", d.id), need.everyone))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
