/**
 * FamilyFees.jsx — the family's bills across all its children.
 * Only billing's collect tier sees it; for anyone else the section is left
 * out (the server answers 403 NO_FEES_ACCESS and the page shows nothing).
 *
 * Three figures, then the latest bills as short rows; "Show all" lists the
 * rest (the server sends up to 50).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button } from "../../components/ui";
import { inr, fmtDate } from "../reportCenter/reportUtils";
import { Section } from "./familyKit";
import { muted } from "./familyFormat";

const STATUS_VARIANT = { Paid: "success", Overdue: "danger", Partial: "warn", Pending: "info" };
const FIRST = 5;

export default function FamilyFees({ fees }) {
  const { totals, invoices } = fees;
  const [all, setAll] = useState(false);
  const shown = all ? invoices : invoices.slice(0, FIRST);
  return (
    <Section title="Fees" action={<Link to="/billing/invoices" style={{ fontSize: 13, whiteSpace: "nowrap" }}>All bills in Billing</Link>}>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginBottom: 8 }}>
        <Figure label="Outstanding" value={inr(totals.outstanding)} tone={totals.outstanding > 0 ? "var(--yd-warning-dark, #92400E)" : undefined} />
        <Figure label="Overdue" value={inr(totals.overdue)} tone={totals.overdue > 0 ? "var(--yd-danger)" : undefined} />
        <Figure label="Open bills" value={totals.openBills} />
      </div>
      {invoices.length === 0 ? (
        <p style={{ ...muted, margin: 0 }}>No bills for these children yet.</p>
      ) : (
        <>
          {shown.map(i => (
            <Link
              key={i.invoiceId}
              to={`/billing/invoices/${i.invoiceId}`}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: "1px solid var(--yd-border)", color: "var(--yd-charcoal)", textDecoration: "none", fontSize: 13.5 }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontWeight: 600 }}>{i.studentName}</span>
                <span style={{ ...muted, display: "block", fontSize: 12 }}>
                  {[i.invoiceNumber, i.dueDate ? `due ${fmtDate(i.dueDate)}` : ""].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Badge variant={STATUS_VARIANT[i.status] || "neutral"}>
                {i.balance > 0 ? `${i.status} · ${inr(i.balance)} left` : `Paid ${inr(i.totalAmount)}`}
              </Badge>
            </Link>
          ))}
          {invoices.length > FIRST && (
            <Button size="sm" variant="ghost" onClick={() => setAll(a => !a)} style={{ marginTop: 4 }}>
              {all ? "Show fewer" : `Show all ${invoices.length}`}
            </Button>
          )}
        </>
      )}
    </Section>
  );
}

function Figure({ label, value, tone }) {
  return (
    <div>
      <div style={muted}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: tone || "var(--yd-charcoal)" }}>{value}</div>
    </div>
  );
}
