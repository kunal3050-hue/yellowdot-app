/**
 * Packages.jsx — Platform console · Subscription packages
 * ─────────────────────────────────────────────────────────────────────
 * One card per package, showing its price and only what it adds to the one
 * before it. Drag a module to another card, or click it, to move it; Edit
 * opens the name, price and limits. Nothing is live until Save.
 *
 * A package always includes everything in the ones before it, so each module
 * has one answer: the first package that has it. Safety and daily care are in
 * every package and cannot be moved (platform/features/catalog.js, minPlan null).
 */
import { useCallback, useEffect, useState } from "react";
import { Check, Pencil } from "lucide-react";
import { Button, Drawer, Input, Modal } from "../../components/ui";
import { tenantService } from "../../services/tenantService";
import { inPlan, isOnPlan, rupees } from "../../config/plans";

const ALWAYS = [
  "Children, families & classes",
  "Gate register, pickup & visitors",
  "Incident reports",
  "Naps, food, hygiene & medication",
  "Notices, announcements & holidays",
  "Employees & permissions",
  "Parent app",
];

const NUMBERS = ["monthly", "students", "extraStudent", "cameras"];
const FIRST_CAMERAS = "4";   // suggested when a package gains CCTV

const CSS = `
  .pk { max-width: 1360px; margin: 0 auto; container-type: inline-size; color: var(--yd-charcoal); }
  .pk h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; margin: 0; }
  .pk-lead { margin: 6px 0 28px; font-size: 15px; line-height: 1.5; color: var(--yd-text-soft); }
  .pk-grid { display: grid; gap: 18px; align-items: stretch; }
  @container (min-width: 600px)  { .pk-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @container (min-width: 1000px) { .pk-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }

  .pk-card {
    --ink: var(--yd-charcoal); --soft: var(--yd-text-soft); --line: var(--yd-border);
    --hover: var(--yd-bg-sunken); --step: var(--yd-border);
    display: flex; flex-direction: column; min-width: 0; padding: 22px 14px 16px;
    background: var(--yd-surface); color: var(--ink);
    border: 1px solid var(--line); border-radius: 20px;
  }
  .pk-card.top {
    --ink: var(--yd-hero-text); --soft: var(--yd-hero-muted); --line: var(--yd-hero-line);
    --hover: rgba(255,255,255,0.08); --step: rgba(255,255,255,0.18);
    background: var(--yd-hero-bg);
  }
  .pk-card.over { outline: 3px solid var(--yd-yellow); outline-offset: 2px; }
  .pk-head { padding: 0 10px; }
  .pk-steps { display: flex; gap: 4px; margin-bottom: 16px; }
  .pk-steps i { width: 22px; height: 5px; border-radius: 3px; background: var(--step); }
  .pk-steps i.on { background: var(--yd-yellow); }
  .pk-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .pk-title h2 { margin: 0; font-size: 20px; font-weight: 700; color: var(--ink); overflow-wrap: anywhere; }
  .pk-edit {
    display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; min-height: 34px; padding: 0 12px;
    background: transparent; color: var(--ink); border: 1px solid var(--line); border-radius: 10px;
    font: 600 13px var(--yd-font); cursor: pointer;
  }
  .pk-edit:hover, .pk-move button:hover { background: var(--hover); }
  .pk-price { margin: 14px 0 0; font-size: 34px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.1; }
  .pk-price small { font-size: 14px; font-weight: 500; letter-spacing: 0; color: var(--soft); }
  .pk-facts { margin: 10px 0 0; font-size: 14px; line-height: 1.6; color: var(--soft); }
  .pk-plus { margin: 20px 10px 6px; padding-top: 18px; border-top: 1px solid var(--line); font-size: 14px; font-weight: 700; }
  .pk-list { list-style: none; margin: 0; padding: 0; }
  .pk-row {
    display: flex; gap: 10px; align-items: flex-start; width: 100%; box-sizing: border-box; padding: 8px 10px;
    background: transparent; border: 0; border-radius: 10px; color: var(--ink);
    font: 500 14px/1.45 var(--yd-font); text-align: left;
  }
  .pk-row svg { flex-shrink: 0; margin-top: 2px; color: #16A34A; }
  .pk-card.top .pk-row svg { color: var(--yd-yellow); }
  button.pk-row { cursor: grab; }
  button.pk-row:hover, button.pk-row[aria-expanded="true"] { background: var(--hover); }
  .pk-was { display: block; font-size: 12px; color: var(--soft); }
  .pk-move { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 10px 12px 36px; font-size: 13px; color: var(--soft); }
  .pk-move span { width: 100%; }
  .pk-move button {
    min-height: 34px; padding: 0 12px; background: transparent; color: var(--ink);
    border: 1px solid var(--line); border-radius: 10px; font: 600 13px var(--yd-font); cursor: pointer;
  }
  .pk-empty { margin: 4px 10px; font-size: 14px; color: var(--soft); }
  .pk :is(button):focus-visible { outline: 3px solid var(--yd-yellow); outline-offset: 2px; }

  .pk-bar {
    position: sticky; bottom: 0; z-index: 5; margin-top: 24px; padding: 14px 18px;
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    background: var(--yd-surface); border: 1px solid var(--yd-border); border-radius: 16px;
    box-shadow: var(--yd-shadow-lg); font-size: 14px; font-weight: 600;
  }
  .pk-bar div { display: flex; gap: 8px; }
  .pk-error { width: 100%; color: #B91C1C; }
  .pk-fields { display: grid; gap: 20px; }
`;

/** The editable copy: numbers as typed text, so a box can be cleared. */
const draftOf = catalog => ({
  plans: catalog.plans.filter(p => p.id !== "trial").map(p => ({
    id: p.id, label: p.label, ...Object.fromEntries(NUMBERS.map(f => [f, String(p[f])])),
  })),
  modules: Object.fromEntries(catalog.modules.map(m => [m.key, m.minPlan])),
});

const countChanges = (a, b) =>
  a.plans.reduce((n, p, i) => n + ["label", ...NUMBERS].filter(f => p[f] !== b.plans[i][f]).length, 0) +
  Object.keys(a.modules).filter(k => a.modules[k] !== b.modules[k]).length;

/** Which schools lose which modules if the draft is saved. */
function losses(catalog, modules, tenants) {
  return tenants.filter(isOnPlan).map(t => ({
    id: t.tenantId,
    school: t.schoolName || t.tenantId,
    lost: catalog.modules.filter(m =>
      t.features?.[m.key] === undefined &&
      inPlan(catalog, t.subscriptionPlan, m) &&
      !inPlan(catalog, t.subscriptionPlan, { ...m, minPlan: modules[m.key] })).map(m => m.label),
  })).filter(x => x.lost.length);
}

export default function Packages() {
  const [catalog, setCatalog] = useState(null);
  const [draft, setDraft]     = useState(null);
  const [editing, setEditing] = useState(null);   // package id open in the side panel
  const [moving, setMoving]   = useState(null);   // module key whose choices are open
  const [over, setOver]       = useState(null);   // package id a module is dragged over
  const [warn, setWarn]       = useState(null);   // schools that would lose something
  const [saving, setSaving]   = useState(false);
  const [error, setError]     = useState("");
  const [saved, setSaved]     = useState(false);

  const show = useCallback(c => { setCatalog(c); setDraft(draftOf(c)); }, []);
  const load = useCallback(async () => {
    setError("");
    try { show(await tenantService.plans()); }
    catch (e) { setError(e.message || "Could not load the packages."); }
  }, [show]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!saved) return undefined;
    const t = setTimeout(() => setSaved(false), 4000);
    return () => clearTimeout(t);
  }, [saved]);

  if (!draft) {
    return (
      <div className="pk">
        <style>{CSS}</style>
        <h1>Packages</h1>
        {error
          ? <p className="pk-lead" role="alert">{error} <Button size="sm" onClick={load}>Try again</Button></p>
          : <p className="pk-lead">Loading…</p>}
      </div>
    );
  }

  const live    = draftOf(catalog);
  const changes = countChanges(draft, live);
  const rank    = id => draft.plans.findIndex(p => p.id === id);
  const nameOf  = id => draft.plans[rank(id)].label;
  const hasCctv = id => rank(id) >= rank(draft.modules.CCTV);
  const open    = draft.plans.find(p => p.id === editing);

  const edit = fn => { setSaved(false); setError(""); setDraft(fn); };
  const setPlan = (field, value) =>
    edit(d => ({ ...d, plans: d.plans.map(p => (p.id === editing ? { ...p, [field]: value } : p)) }));

  function moveModule(key, planId) {
    setMoving(null);
    edit(d => ({
      modules: { ...d.modules, [key]: planId },
      // Cameras only mean something with CCTV, and the server refuses one without the other.
      plans: key !== "CCTV" ? d.plans : d.plans.map((p, i) => ({
        ...p,
        cameras: i < rank(planId) ? "0"
          : Number(p.cameras) ? p.cameras
          : Number(live.plans[i].cameras) ? live.plans[i].cameras : FIRST_CAMERAS,
      })),
    }));
  }

  async function save(confirmed) {
    setSaving(true);
    setError("");
    try {
      if (!confirmed) {
        // Asked for at the last moment, so the warning is about today's schools.
        const { tenants } = await tenantService.list();
        const hit = losses(catalog, draft.modules, tenants);
        if (hit.length) { setWarn(hit); return; }
      }
      show(await tenantService.savePlans({
        plans: Object.fromEntries(draft.plans.map(p => [p.id, {
          label: p.label, ...Object.fromEntries(NUMBERS.map(f => [f, p[f].trim() === "" ? null : Number(p[f])])),
        }])),
        modules: draft.modules,
      }));
      setSaved(true);
    } catch (e) {
      setError(e.message || "Could not save the packages.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pk">
      <style>{CSS}</style>
      <h1>Packages</h1>
      <p className="pk-lead">
        Drag a module to another package, or click it to move it. A free trial gets everything in {nameOf(catalog.trialServedAs)}.
      </p>

      <div className="pk-grid">
        {draft.plans.map((p, i) => {
          const adds = catalog.modules.filter(m => draft.modules[m.key] === p.id);
          return (
            <section key={p.id} aria-label={p.label}
              className={`pk-card${i === draft.plans.length - 1 ? " top" : ""}${over === p.id ? " over" : ""}`}
              onDragEnter={e => e.preventDefault()}
              onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== p.id) setOver(p.id); }}
              onDrop={e => {
                e.preventDefault();
                const key = e.dataTransfer.getData("text/plain");
                setOver(null);
                if (draft.modules[key] && draft.modules[key] !== p.id) moveModule(key, p.id);
              }}>
              <div className="pk-head">
                <div className="pk-steps" aria-hidden="true">
                  {draft.plans.map((x, n) => <i key={x.id} className={n <= i ? "on" : ""} />)}
                </div>
                <div className="pk-title">
                  <h2>{p.label || "No name"}</h2>
                  <button type="button" className="pk-edit" aria-label={`Edit ${p.label}`} onClick={() => setEditing(p.id)}>
                    <Pencil size={13} aria-hidden="true" /> Edit
                  </button>
                </div>
                <p className="pk-price">{rupees(p.monthly)} <small>a month</small></p>
                <p className="pk-facts">
                  Up to {p.students || 0} children{hasCctv(p.id) && `, ${p.cameras || 0} ${p.cameras === "1" ? "camera" : "cameras"}`}<br />
                  {rupees(p.extraStudent)} for each extra child
                </p>
              </div>

              <h3 className="pk-plus">{i === 0 ? "In every package" : `Everything in ${draft.plans[i - 1].label}, plus`}</h3>
              <ul className="pk-list">
                {i === 0 && ALWAYS.map(label => (
                  <li key={label} className="pk-row"><Check size={16} strokeWidth={2.5} aria-hidden="true" />{label}</li>
                ))}
                {adds.map(m => (
                  <li key={m.key} draggable
                    onDragStart={e => { e.dataTransfer.setData("text/plain", m.key); e.dataTransfer.effectAllowed = "move"; setMoving(null); setOver(p.id); }}
                    onDragEnd={() => setOver(null)}>
                    <button type="button" className="pk-row" aria-expanded={moving === m.key}
                      onClick={() => setMoving(moving === m.key ? null : m.key)}>
                      <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                      <span>
                        {m.label}
                        {m.minPlan !== p.id && <span className="pk-was">Moved from {nameOf(m.minPlan)}</span>}
                      </span>
                    </button>
                    {moving === m.key && (
                      <div className="pk-move">
                        <span>Move to</span>
                        {draft.plans.filter(x => x.id !== p.id).map(x => (
                          <button key={x.id} type="button" onClick={() => moveModule(m.key, x.id)}>{x.label}</button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {i > 0 && !adds.length && <p className="pk-empty">Nothing extra yet. Drag a module here.</p>}
            </section>
          );
        })}
      </div>

      {(changes > 0 || saved) && (
        <div className="pk-bar" role="status">
          {error && <span className="pk-error" role="alert">{error}</span>}
          {changes === 0 ? <span>Packages saved.</span> : (
            <>
              <span>{changes === 1 ? "1 change" : `${changes} changes`} not saved</span>
              <div>
                <Button variant="outline" disabled={saving} onClick={() => { setError(""); setMoving(null); setDraft(live); }}>Undo all</Button>
                <Button variant="primary" loading={saving} onClick={() => save(false)}>Save packages</Button>
              </div>
            </>
          )}
        </div>
      )}

      <Drawer isOpen={!!open} onClose={() => setEditing(null)} title={`Edit ${open?.label || "package"}`} width={420}
        footer={<Button variant="primary" onClick={() => setEditing(null)}>Done</Button>}>
        {open && (
          <div className="pk-fields">
            <Input label="Package name" maxLength={24} value={open.label} onChange={e => setPlan("label", e.target.value)} />
            <Input label="Price a month (₹)" type="number" min={0} value={open.monthly}
              hint={`For each centre, before GST. Paid yearly: ${rupees(Number(open.monthly) * 10)} (10 months).`}
              onChange={e => setPlan("monthly", e.target.value)} />
            <Input label="Children included" type="number" min={1} value={open.students} hint="For each centre"
              onChange={e => setPlan("students", e.target.value)} />
            <Input label="Each extra child, a month (₹)" type="number" min={0} value={open.extraStudent}
              onChange={e => setPlan("extraStudent", e.target.value)} />
            {hasCctv(open.id) && (
              <Input label="Cameras included" type="number" min={1} value={open.cameras} hint="For each centre"
                onChange={e => setPlan("cameras", e.target.value)} />
            )}
          </div>
        )}
      </Drawer>

      <Modal isOpen={!!warn} onClose={() => setWarn(null)} title="Some schools will lose modules"
        footer={<>
          <Button variant="outline" onClick={() => setWarn(null)}>Go back</Button>
          <Button variant="primary" onClick={() => { setWarn(null); save(true); }}>Save anyway</Button>
        </>}>
        {warn?.map(w => <p key={w.id}><strong>{w.school}</strong><br />{w.lost.join(", ")}</p>)}
        <p>This happens within a minute or two. Nothing they saved is deleted.</p>
      </Modal>
    </div>
  );
}
