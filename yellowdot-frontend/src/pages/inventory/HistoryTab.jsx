/**
 * HistoryTab.jsx — every stock change: received, taken out, counted, or sold
 * through the store, with who and when. Read-only; downloadable.
 */
import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button, Badge, Select, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import inventoryService, { inventoryError } from "../../services/inventoryService";
import { ErrorLine, RangePicker } from "../reportCenter/reportKit";
import { card, muted, th, td, inr, num, fmtDate, rangeFor } from "../reportCenter/reportUtils";

const TYPE = {
  in:     { label: "Stock in",    variant: "success" },
  out:    { label: "Stock out",   variant: "warn" },
  adjust: { label: "Stock count", variant: "info" },
  sale:   { label: "Store sale",  variant: "yellow" },
};

export default function HistoryTab({ meta }) {
  const { show: toast } = useToast();
  const [range, setRange] = useState(() => ({ preset: "month", ...rangeFor("month", schoolToday()) }));
  const [type, setType] = useState("");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const params = { from: range.from, to: range.to, ...(type ? { type } : {}) };

  const load = useCallback(async () => {
    setError("");
    try { setRows(await inventoryService.movements({ from: range.from, to: range.to, ...(type ? { type } : {}) })); }
    catch (e) { setError(await inventoryError(e, "Could not load stock history.")); }
  }, [range.from, range.to, type]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} />
        <Select aria-label="Change" value={type} onChange={e => setType(e.target.value)}
          options={[{ value: "", label: "Every change" }, ...Object.entries(TYPE).map(([id, t]) => ({ value: id, label: t.label }))]} />
        <div style={{ flex: 1 }} />
        {meta.can?.export && <Button variant="outline" leftIcon={<Download size={14} />} disabled={!rows?.length}
          onClick={() => inventoryService.downloadMovements(params).catch(async e => toast(await inventoryError(e, "Could not download the file."), "error"))}>Download CSV</Button>}
      </div>

      <ErrorLine error={error} onRetry={load} />

      <section style={{ ...card, marginBottom: 16 }}>
        {!rows ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{error ? "" : "Loading…"}</p>
        ) : !rows.length ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>No stock changes in this period.</p>
        ) : (
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Date</th><th style={th}>Item</th><th style={th}>Change</th>
                  <th style={{ ...th, textAlign: "right" }}>Qty</th><th style={{ ...th, textAlign: "right" }}>Stock after</th>
                  <th style={th}>Details</th><th style={th}>By</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(m => (
                  <tr key={m.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(m.date)}</td>
                    <td style={{ ...td, minWidth: 160 }}><span style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{m.itemName}</span>{m.variantLabel && !m.itemName.toLowerCase().includes(m.variantLabel.toLowerCase()) ? ` · ${m.variantLabel}` : ""}</td>
                    <td style={td}><Badge variant={TYPE[m.type]?.variant || "neutral"}>{TYPE[m.type]?.label || m.type}</Badge></td>
                    <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600, whiteSpace: "nowrap", color: m.change < 0 ? "var(--yd-danger)" : "var(--yd-success, inherit)" }}>
                      {m.change > 0 ? "+" : ""}{num(m.change)} {m.unit}
                    </td>
                    <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(m.qtyAfter)}</td>
                    <td style={{ ...td, ...muted }}>
                      {[m.reasonLabel, m.supplier, m.unitCost ? `${inr(m.unitCost)} each` : "", m.note].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td style={{ ...td, ...muted }}>{m.byName || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
