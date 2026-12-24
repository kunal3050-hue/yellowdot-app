/**
 * Packages.jsx — Platform console · Subscription packages
 * ─────────────────────────────────────────────────────────────────────
 * Name and price each package, and choose which package each module starts
 * from. A package always includes everything in the ones before it, so each
 * module has one answer: the first package that has it.
 *
 * Safety and daily care are not listed as choices: the server keeps them in
 * every package (platform/features/catalog.js, minPlan null).
 */
import { useCallback, useEffect, useState } from "react";
import { tenantService } from "../../services/tenantService";
import { inPlan, isOnPlan, rupees } from "../../config/plans";

const ALWAYS = "Students, Families, Classes & Batches, Employees, Roles & Permissions, Gate Register, Pickup, Visitors, QR codes, Incident Reports, Naps, Food, Care & Hygiene, Medication, Notices, Announcements, Holidays and the Parent app";

const FIELDS = [
  { key: "monthly",      label: "Price a month (₹)",      hint: "Per centre, before GST" },
  { key: "students",     label: "Students included",      hint: "Per centre" },
  { key: "extraStudent", label: "Each extra student (₹)", hint: "A month" },
  { key: "cameras",      label: "Cameras included",       hint: "Per centre, needs CCTV" },
];

const S = {
  page:    { padding: "12px 0", maxWidth: 1100, margin: "0 auto" },
  h1:      { fontSize: 24, fontWeight: 700, color: "#1C1917", margin: 0 },
  sub:     { color: "#78716C", margin: "4px 0 20px", fontSize: 14, maxWidth: 680, lineHeight: 1.5 },
  primary: { background: "#F5C518", color: "#1C1917", border: "none", borderRadius: 8, padding: "10px 20px", fontWeight: 700, cursor: "pointer", fontSize: 14 },
  ghost:   { background: "#FFFFFF", color: "#44403C", border: "1.5px solid #E7E2D9", borderRadius: 8, padding: "9px 16px", fontWeight: 600, cursor: "pointer", fontSize: 14 },
  error:   { background: "#FEE2E2", color: "#B91C1C", border: "1px solid #FECACA", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 },
  saved:   { background: "#DCFCE7", color: "#15803D", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 },
  input:   { width: "100%", padding: "7px 10px", border: "1.5px solid #E7E2D9", borderRadius: 8, fontSize: 14, boxSizing: "border-box", fontFamily: "inherit", background: "#FFFFFF", color: "#1C1917" },
  rowHead: { padding: "9px 16px", textAlign: "left", fontWeight: 600, fontSize: 14, color: "#1C1917" },
  cell:    { padding: "7px 10px", textAlign: "center" },
  group:   { padding: "18px 16px 8px", textAlign: "left", fontSize: 14, fontWeight: 700, color: "#57534E" },
  hint:    { display: "block", fontSize: 12, fontWeight: 400, color: "#78716C" },
};

/** The editable copy: numbers as typed text, so a box can be cleared. */
const draftOf = catalog => ({
  plans: catalog.plans.filter(p => p.id !== "trial").map(p => ({
    id: p.id, label: p.label, ...Object.fromEntries(FIELDS.map(f => [f.key, String(p[f.key])])),
  })),
  modules: Object.fromEntries(catalog.modules.map(m => [m.key, m.minPlan])),
});

/** Which schools lose which modules if the draft is saved. */
function losses(catalog, modules, tenants) {
  return tenants.filter(isOnPlan).map(t => ({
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

  if (!draft) {
    return (
      <div style={S.page}>
        <h1 style={S.h1}>Packages</h1>
        {error
          ? <div style={{ ...S.error, marginTop: 16 }} role="alert">{error} <button style={S.ghost} onClick={load}>Try again</button></div>
          : <p style={S.sub}>Loading…</p>}
      </div>
    );
  }

  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(catalog));
  const rank    = id => draft.plans.findIndex(p => p.id === id);

  const edit = fn => { setSaved(false); setDraft(fn); };
  const setPlan = (id, field, value) =>
    edit(d => ({ ...d, plans: d.plans.map(p => (p.id === id ? { ...p, [field]: value } : p)) }));
  const setModule = (key, planId) => edit(d => ({ ...d, modules: { ...d.modules, [key]: planId } }));

  async function save() {
    setSaving(true);
    setError("");
    try {
      // Asked for at the last moment, so the warning is about today's schools.
      const { tenants } = await tenantService.list();
      const hit = losses(catalog, draft.modules, tenants);
      if (hit.length && !window.confirm(
        `These schools will lose modules within a minute or two:\n\n${hit.map(h => `${h.school}: ${h.lost.join(", ")}`).join("\n")}\n\nNothing they saved is deleted. Save anyway?`)) return;

      show(await tenantService.savePlans({
        plans: Object.fromEntries(draft.plans.map(p => [p.id, {
          label: p.label, ...Object.fromEntries(FIELDS.map(f => [f.key, p[f.key].trim() === "" ? null : Number(p[f.key])])),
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
    <div style={S.page}>
      <h1 style={S.h1}>Packages</h1>
      <p style={S.sub}>
        Click the first package a module should come with. Every package after it includes the module too.
        Schools on Full access are not affected.
      </p>

      <div style={{ border: "1.5px solid #E7E2D9", borderRadius: 12, background: "#FFFFFF", overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 680, borderCollapse: "collapse", tableLayout: "fixed" }}>
          <colgroup>
            <col style={{ width: "28%" }} />
            {draft.plans.map(p => <col key={p.id} />)}
          </colgroup>
          <thead>
            <tr style={{ background: "#FAFAF9", borderBottom: "1.5px solid #E7E2D9" }}>
              <th scope="col" style={{ ...S.rowHead, padding: "14px 16px" }}>Package name</th>
              {draft.plans.map((p, i) => (
                <th key={p.id} scope="col" style={{ ...S.cell, padding: "12px 10px" }}>
                  <input aria-label={`Name of package ${i + 1}`} value={p.label} maxLength={24}
                    onChange={e => setPlan(p.id, "label", e.target.value)}
                    style={{ ...S.input, fontWeight: 700, textAlign: "center" }} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FIELDS.map(f => (
              <tr key={f.key}>
                <th scope="row" style={S.rowHead}>{f.label}<span style={S.hint}>{f.hint}</span></th>
                {draft.plans.map(p => (
                  <td key={p.id} style={S.cell}>
                    <input type="number" min={0} step={1} aria-label={`${p.label}: ${f.label}`} value={p[f.key]}
                      onChange={e => setPlan(p.id, f.key, e.target.value)}
                      style={{ ...S.input, textAlign: "center" }} />
                  </td>
                ))}
              </tr>
            ))}
            <tr style={{ color: "#78716C", fontSize: 13 }}>
              <th scope="row" style={{ ...S.rowHead, fontWeight: 400, color: "#78716C", fontSize: 13 }}>Price if paid yearly (10 months)</th>
              {draft.plans.map(p => <td key={p.id} style={S.cell}>{rupees(Number(p.monthly) * 10)}</td>)}
            </tr>

            <tr style={{ borderTop: "1.5px solid #E7E2D9" }}>
              <th colSpan={draft.plans.length + 1} scope="colgroup" style={S.group}>Modules</th>
            </tr>
            {catalog.modules.map(m => {
              const first = rank(draft.modules[m.key]);
              const moved = draft.modules[m.key] !== m.minPlan;
              return (
                <tr key={m.key} style={{ borderTop: "1px solid #F5F0E8", background: moved ? "#FFFBEB" : undefined }}>
                  <th scope="row" style={S.rowHead}>
                    {m.label}
                    {moved && <span style={S.hint}>Moved from {draft.plans[rank(m.minPlan)].label}</span>}
                  </th>
                  {draft.plans.map((p, i) => {
                    const state = i < first ? "not included" : i === first ? "starts here" : "included";
                    return (
                      <td key={p.id} style={S.cell}>
                        <button type="button" aria-pressed={i >= first}
                          aria-label={`${m.label}, ${p.label}: ${state}`}
                          title={i === first ? `Starts with ${p.label}` : `Start with ${p.label}`}
                          onClick={() => setModule(m.key, p.id)}
                          style={{
                            width: "100%", height: 32, borderRadius: 8, cursor: "pointer", fontSize: 15, fontWeight: 700, fontFamily: "inherit",
                            border: i === first ? "1.5px solid #15803D" : "1.5px solid transparent",
                            background: i >= first ? "#DCFCE7" : "#F5F5F4",
                            color: i >= first ? "#15803D" : "#78716C",
                          }}>
                          {i >= first ? "✓" : "–"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p style={{ ...S.sub, margin: "16px 0", maxWidth: "none" }}>
        <strong style={{ color: "#44403C" }}>Always in every package:</strong> {ALWAYS}.
        {" "}A trial gets everything in {draft.plans[rank(catalog.trialServedAs)].label}.
      </p>

      <div style={{ position: "sticky", bottom: -28, background: "var(--yd-bg, #FFFFFF)", padding: "14px 0", borderTop: "1px solid #E7E2D9" }}>
        {error && <div style={S.error} role="alert">{error}</div>}
        {saved && !changed && <div style={S.saved} role="status">Packages saved.</div>}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button type="button" style={{ ...S.ghost, opacity: changed && !saving ? 1 : 0.5 }} disabled={!changed || saving}
            onClick={() => { setError(""); setDraft(draftOf(catalog)); }}>Undo changes</button>
          <button type="button" style={{ ...S.primary, opacity: changed && !saving ? 1 : 0.5 }} disabled={!changed || saving}
            onClick={save}>{saving ? "Saving…" : "Save packages"}</button>
        </div>
      </div>
    </div>
  );
}
