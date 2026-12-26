/**
 * FamilyFees.jsx — the family's bills across all its children.
 * Only billing's collect tier sees it; for anyone else the section is left
 * out (the server answers 403 NO_FEES_ACCESS and the page shows nothing).
 */
import { Link } from "react-router-dom";
import { Badge } from "../../components/ui";
import { inr, th, td, fmtDate } from "../reportCenter/reportUtils";
import { Section } from "./familyKit";
import { muted } from "./familyFormat";

const cell = { ...td, whiteSpace: "nowrap" };

const STATUS_VARIANT = { Paid: "success", Overdue: "danger", Partial: "warn", Pending: "info" };

export default function FamilyFees({ fees }) {
  const { totals, invoices } = fees;
  return (
    <Section
      title="Fees"
      action={<Link to="/billing/invoices" style={{ fontSize: 13 }}>All bills in Billing</Link>}
    >
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", marginBottom: 12 }}>
        <Figure label="Outstanding" value={inr(totals.outstanding)} note={`${totals.openBills} open ${totals.openBills === 1 ? "bill" : "bills"}`} />
        <Figure label="Overdue" value={inr(totals.overdue)} note={`${totals.overdueBills} ${totals.overdueBills === 1 ? "bill" : "bills"}`} tone={totals.overdue > 0 ? "var(--yd-danger)" : undefined} />
      </div>
      {invoices.length === 0 ? (
        <p style={muted}>No bills for these children yet.</p>
      ) : (
        <div style={{ maxHeight: 320, overflowY: "auto", border: "1px solid var(--yd-border)", borderRadius: 10 }}>
          <table className="yd-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead style={{ textAlign: "left", color: "var(--yd-text-muted)", fontSize: 12 }}>
              <tr>
                <th style={th}>Bill</th><th style={th}>Child</th><th style={th}>Due</th>
                <th style={{ ...th, textAlign: "right" }}>Amount</th><th style={{ ...th, textAlign: "right" }}>Balance</th><th style={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map(i => (
                <tr key={i.invoiceId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  <td style={cell}><Link to={`/billing/invoices/${i.invoiceId}`}>{i.invoiceNumber || "Bill"}</Link></td>
                  <td style={cell}>{i.studentName}</td>
                  <td style={cell}>{i.dueDate ? fmtDate(i.dueDate) : "—"}</td>
                  <td style={{ ...cell, textAlign: "right" }}>{inr(i.totalAmount)}</td>
                  <td style={{ ...cell, textAlign: "right", fontWeight: i.balance > 0 ? 600 : 400 }}>{inr(i.balance)}</td>
                  <td style={cell}><Badge variant={STATUS_VARIANT[i.status] || "neutral"}>{i.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function Figure({ label, value, note, tone }) {
  return (
    <div>
      <div style={muted}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: tone || "var(--yd-charcoal)" }}>{value}</div>
      <div style={{ ...muted, fontSize: 12 }}>{note}</div>
    </div>
  );
}
