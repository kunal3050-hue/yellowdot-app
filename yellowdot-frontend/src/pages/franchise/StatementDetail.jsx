/** How one royalty statement was worked out. The same for head office and the franchise owner. */
import { muted, fmtDate, fmtMonth, num } from "../reportCenter/reportUtils";
import { money, payModeLabel, termsText } from "./franchiseUtils";

export default function StatementDetail({ statement: s }) {
  const r = s.received;
  const percent = s.terms.method === "percent";
  const rows = [
    percent && ["Fees received", money(r.collected)],
    percent && r.refunds > 0 && ["Less refunds paid out", money(-r.refunds)],
    percent && r.gst !== 0 && ["Less GST inside those fees", money(-r.gst)],
    percent && ["Fees the royalty is worked out on", money(r.base)],
    s.terms.method === "per_child" && ["Children enrolled", num(s.children)],
    [s.minimumApplied ? "Royalty (the agreed minimum)" : "Royalty", money(s.royalty)],
    ...s.corrections.map(c => [`Correction for ${fmtMonth(c.period)}`, money(c.amount)]),
    s.gstAmount > 0 && [`GST ${s.terms.gstPercent}%`, money(s.gstAmount)],
  ].filter(Boolean);
  return (
    <div>
      <p style={{ ...muted, margin: "0 0 12px" }}>
        {fmtDate(s.from)} to {fmtDate(s.to)} · {termsText(s.terms)}
      </p>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} style={{ borderBottom: "1px solid var(--yd-border)" }}>
              <th scope="row" style={{ textAlign: "left", fontWeight: 400, padding: "8px 0" }}>{label}</th>
              <td style={{ textAlign: "right", padding: "8px 0", fontVariantNumeric: "tabular-nums" }}>{value}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" style={{ textAlign: "left", padding: "10px 0" }}>Total</th>
            <td style={{ textAlign: "right", padding: "10px 0", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{money(s.total)}</td>
          </tr>
        </tbody>
      </table>
      {s.corrections.length > 0 && <p style={{ ...muted, margin: "8px 0 0" }}>A correction appears when fees for an earlier month changed after its statement was issued.</p>}
      {s.status === "paid" && (
        <p style={{ ...muted, margin: "8px 0 0" }}>
          Paid {fmtDate(s.paidOn)} · {payModeLabel(s.paidMode)}{s.paidReference ? ` · ${s.paidReference}` : ""}
        </p>
      )}
    </div>
  );
}
