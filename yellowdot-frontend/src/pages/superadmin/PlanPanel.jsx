/**
 * PlanPanel — a school's plan, what it uses, and what to charge it.
 *
 * Separate from the school-details form on purpose: saving a phone number must
 * never put an existing school onto a plan. Only this panel sends planVersion.
 */
import { useCallback, useEffect, useState } from "react";
import { tenantService } from "../../services/tenantService";
import { inPlan, isOnPlan, planName, rupees } from "../../config/plans";

const FULL = "full";

export default function PlanPanel({ tenant, mayManage, onSaved }) {
  const [usage, setUsage]     = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [form, setForm]       = useState(null);   // null = not editing
  const [saving, setSaving]   = useState(false);
  const [error, setError]     = useState(null);

  const { tenantId } = tenant;
  const load = useCallback(async () => {
    try {
      const [u, c] = await Promise.all([tenantService.planUsage(tenantId), tenantService.plans()]);
      setUsage(u);
      setCatalog(c);
    } catch (e) {
      setError(e.message);
    }
  }, [tenantId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load, tenant]);

  const set = (field, value) => setForm(f => ({ ...f, [field]: value }));
  const chosen = form && catalog?.plans.find(p => p.id === form.plan);
  // What this plan leaves out, and which of it this school gets anyway.
  const outside   = chosen ? catalog.modules.filter(m => !inPlan(catalog, chosen.id, m)) : [];
  const extras    = form ? outside.filter(m => form.extras.includes(m.key)) : [];
  const hasCctv   = chosen?.cameras > 0 || extras.some(m => m.key === "CCTV");
  const nowExtras = isOnPlan(tenant) && catalog
    ? catalog.modules.filter(m => tenant.features?.[m.key] === true && !inPlan(catalog, tenant.subscriptionPlan, m))
    : [];

  function startEditing() {
    setError(null);
    setForm({
      plan:                     isOnPlan(tenant) ? tenant.subscriptionPlan : FULL,
      maxStudents:              tenant.maxStudents || 0,
      cameraAllowance:          tenant.cameraAllowance ?? "",
      camerasNeedingConversion: tenant.camerasNeedingConversion || 0,
      extras:                   Object.keys(tenant.features || {}).filter(k => tenant.features[k] === true),
    });
  }

  /** tenant.features with the extras replaced and anything else left alone. */
  function featuresToSave() {
    const sold = new Set(catalog.modules.map(m => m.key));
    const kept = Object.entries(tenant.features || {}).filter(([k, v]) => !(sold.has(k) && v === true));
    return { ...Object.fromEntries(kept), ...Object.fromEntries(extras.map(m => [m.key, true])) };
  }

  async function save() {
    const onPlan = form.plan !== FULL;
    const before = planName(tenant, catalog.plans);
    const after  = onPlan ? chosen.label : "Full access";
    if (before !== after &&
        !window.confirm(`Move ${tenant.schoolName} from ${before} to ${after}? Modules outside the new plan close within a minute or two. Nothing is deleted.`)) return;

    if (extras.some(m => m.key === "CCTV") && !(parseInt(form.cameraAllowance, 10) > 0)) {
      setError("Set how many cameras this school has bought.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await tenantService.update(tenantId, {
        ...(onPlan ? { subscriptionPlan: form.plan, planVersion: 1, features: featuresToSave() } : { planVersion: null }),
        maxStudents:              parseInt(form.maxStudents, 10) || 0,
        cameraAllowance:          form.cameraAllowance === "" ? null : parseInt(form.cameraAllowance, 10),
        camerasNeedingConversion: parseInt(form.camerasNeedingConversion, 10) || 0,
      });
      setForm(null);
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const button = { border: "none", borderRadius: 6, padding: "6px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" };

  return (
    <section style={{ border: "1.5px solid #F5F0E8", borderRadius: 10, padding: 18, marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#1C1917" }}>Plan: {planName(tenant, catalog?.plans)}</h2>
        {mayManage && catalog && (form ? (
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={save} disabled={saving} style={{ ...button, background: "#DCFCE7", color: "#15803D" }}>{saving ? "Saving…" : "Save plan"}</button>
            <button onClick={() => setForm(null)} disabled={saving} style={{ ...button, background: "#F5F0E8", color: "#78716C" }}>Cancel</button>
          </div>
        ) : (
          <button onClick={startEditing} style={{ ...button, background: "#F5F0E8", color: "#78716C" }}>Change plan</button>
        ))}
      </div>

      {error && <p role="alert" style={{ color: "#DC2626", fontSize: 13, margin: "10px 0 0" }}>{error}</p>}

      {form ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, marginTop: 16 }}>
          <Field label="Plan" hint={chosen && `${rupees(chosen.monthly)} a month per centre, ${chosen.students} students included`}>
            <select value={form.plan} onChange={e => set("plan", e.target.value)} style={inputStyle}>
              <option value={FULL}>Full access (no plan)</option>
              {catalog.plans
                .filter(p => p.id !== "trial" || form.plan === "trial")
                .map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </Field>
          {chosen && (
            <Field label="Stop admissions at" hint="0 means no limit; extra students are charged">
              <input type="number" min={0} value={form.maxStudents} onChange={e => set("maxStudents", e.target.value)} style={inputStyle} />
            </Field>
          )}
          {hasCctv && <>
            <Field label="Cameras sold" hint={chosen.cameras > 0 ? `Blank means the ${chosen.cameras} per centre included; extras ${rupees(catalog.extraCamera)} each` : `${rupees(catalog.extraCamera)} each`}>
              <input type="number" min={0} value={form.cameraAllowance} onChange={e => set("cameraAllowance", e.target.value)} style={inputStyle} />
            </Field>
            <Field label="Cameras needing conversion" hint={`Cannot send H.264; ${rupees(catalog.convertedExtra)} more each`}>
              <input type="number" min={0} value={form.camerasNeedingConversion} onChange={e => set("camerasNeedingConversion", e.target.value)} style={inputStyle} />
            </Field>
          </>}
          {outside.length > 0 && (
            <fieldset style={{ gridColumn: "1 / -1", border: "none", margin: 0, padding: 0 }}>
              <legend style={{ fontSize: 12, fontWeight: 600, color: "#57534E", padding: 0, marginBottom: 6 }}>
                Extra modules for this school, on top of {chosen.label}
              </legend>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: "6px 14px" }}>
                {outside.map(m => (
                  <label key={m.key} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#1C1917", cursor: "pointer" }}>
                    <input type="checkbox" checked={form.extras.includes(m.key)}
                      onChange={e => set("extras", e.target.checked ? [...form.extras, m.key] : form.extras.filter(k => k !== m.key))} />
                    {m.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      ) : usage && (
        <div style={{ marginTop: 12, fontSize: 14, color: "#57534E" }}>
          <p style={{ margin: 0 }}>
            {usage.students.used} active students{usage.students.included != null && ` (${usage.students.included} included)`}
            {" · "}
            {usage.cameras.used} cameras{usage.cameras.allowance != null && ` (${usage.cameras.allowance} allowed)`}
          </p>
          {nowExtras.length > 0 && <p style={{ margin: "6px 0 0" }}>Extra modules: {nowExtras.map(m => m.label).join(", ")}</p>}
          {usage.quote ? (
            <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 12 }}>
              <tbody>
                {usage.quote.lines.map(l => (
                  <tr key={l.label}>
                    <td style={cell}>{l.label}</td>
                    <td style={cell}>{l.quantity} × {rupees(l.rate)}</td>
                    <td style={{ ...cell, textAlign: "right" }}>{rupees(l.amount)}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700, color: "#1C1917" }}>
                  <td style={cell}>To charge, before GST</td>
                  <td style={cell}>{rupees(usage.quote.yearly)} if paid yearly</td>
                  <td style={{ ...cell, textAlign: "right" }}>{rupees(usage.quote.monthly)} a month</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p style={{ margin: "6px 0 0" }}>This school joined before plans. It has every module and no limits.</p>
          )}
        </div>
      )}
    </section>
  );
}

function Field({ label, hint, children }) {
  return (
    <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#57534E" }}>
      <span style={{ display: "block", marginBottom: 4 }}>{label}</span>
      {children}
      {hint && <span style={{ display: "block", marginTop: 4, fontWeight: 400, color: "#78716C" }}>{hint}</span>}
    </label>
  );
}

const cell = { padding: "7px 0", borderTop: "1px solid #F5F0E8" };

const inputStyle = {
  padding: "8px 12px", border: "1.5px solid #E7E2D9", borderRadius: 8,
  fontSize: 14, background: "#FFF", width: "100%", boxSizing: "border-box",
};
