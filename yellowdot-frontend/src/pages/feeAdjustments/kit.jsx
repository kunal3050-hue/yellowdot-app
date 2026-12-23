/**
 * kit.jsx — small pieces shared by the Discounts, Late Fees, Refunds & GST tabs.
 */
import { card, muted } from "../reportCenter/reportUtils";
import { FEE_TYPE_LABELS } from "../../services/feeAdjustmentService";

export function Section({ title, subtitle, actions, children, pad = true }) {
  return (
    <section style={{ ...card, marginBottom: 16 }}>
      <header style={{ padding: "12px 14px", borderBottom: "1px solid var(--yd-border)", display: "flex", gap: 12, alignItems: "center" }}>
        <div style={{ flex: 1 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" }}>{title}</h3>
          {subtitle && <p style={{ ...muted, margin: "2px 0 0" }}>{subtitle}</p>}
        </div>
        {actions}
      </header>
      <div style={pad ? { padding: 14 } : undefined}>{children}</div>
    </section>
  );
}

/** Tick-boxes for fee types. `value` is an array of fee type ids. */
export function FeeTypeChecks({ types, value, onChange, disabled, emptyMeansAll = false }) {
  const set = new Set(value || []);
  const toggle = t => {
    const n = new Set(set);
    if (n.has(t)) n.delete(t); else n.add(t);
    onChange(types.filter(x => n.has(x)));
  };
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
        {types.map(t => (
          <label key={t} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, color: "var(--yd-charcoal)" }}>
            <input type="checkbox" checked={set.has(t)} disabled={disabled} onChange={() => toggle(t)} />
            {FEE_TYPE_LABELS[t] || t}
          </label>
        ))}
      </div>
      {emptyMeansAll && set.size === 0 && <div style={{ ...muted, marginTop: 4 }}>None ticked = every fee on the bill.</div>}
    </div>
  );
}
