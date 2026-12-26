/**
 * InvoiceDocumentView.jsx — the bill itself, without a page around it
 * ─────────────────────────────────────────────────────────────────────────────
 * Loads the printable payload and maps it onto BillingDocument. Deliberately
 * no PageShell and no header: two places render this — the Invoice tab on the
 * detail page, and the standalone /print route — and each supplies its own
 * chrome.
 *
 * It exists so the mapping lives once. BillingDocument already guarantees the
 * two cannot differ in *markup*; this guarantees they cannot differ in what
 * goes into it, which is the half that would actually drift.
 *
 * `onLoaded` reports upward so a parent can enable its Print control only once
 * there is something to print — the print stylesheet keys on `.yd-doc` being
 * in the DOM, so printing before then produces the app, not the bill.
 */

import { useCallback, useEffect, useState } from "react";
import { LoadingPage, PageError } from "../../components/ui";
import BillingDocument from "../../components/billing/BillingDocument";
import billingService from "../../services/billingService";
import { inr, prettyDate, prettyPeriod } from "./billingMeta";

// `load` lets a caller fetch the same payload from another endpoint — the
// parent app reads it from a parent-scoped route that checks the child is
// theirs. The mapping onto BillingDocument stays here either way, so the
// family's copy cannot drift from the staff copy.
export default function InvoiceDocumentView({ invoiceId, onLoaded, load: fetchDoc = billingService.getInvoiceDocument }) {
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchDoc(invoiceId);
      if (res?.success) {
        setData(res);
        onLoaded?.(res);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || "Could not load the invoice.");
    } finally {
      setLoading(false);
    }
    // onLoaded is a callback the parent may redefine each render; depending on
    // it would refetch the document on every keystroke upstream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  if (loading) return <LoadingPage message="Loading the invoice…" />;
  if (error || !data) {
    return <PageError message={error || "That invoice could not be found."} onRetry={load} />;
  }

  const { invoice, settings, school = {} } = data;
  const schoolName = school.name || settings?.schoolName || "KUE BOXS Care";

  const rows = [
    ...(invoice.lines || []).map(line => ({
      key: line.lineId, label: line.label,
      // A fee due before the rest of the bill says so on the printed copy —
      // the family reads this one, not the screen.
      sub: line.kind === "discount" ? "Discount"
        : line.kind === "late_fee" ? "Late fee"
          : line.dueDate ? `${line.feeType} · due ${prettyDate(line.dueDate)}` : line.feeType,
      price: inr(line.amount), qty: 1, total: inr(line.amount),
    })),
    ...(invoice.adjustments || []).map(adj => ({
      key: adj.adjustmentId, label: "Credit note", sub: adj.reason,
      price: `−${inr(adj.amount)}`, qty: 1, total: `−${inr(adj.amount)}`,
    })),
  ];

  // What the family still has to act on is the balance, not the total — on a
  // part-paid bill those differ, and leading with the total would ask them for
  // money they have already handed over.
  const settled = invoice.balance <= 0;

  // Where to send the money. Dropped entirely rather than printed empty when a
  // school has not set it up: a blank "Pay to:" block invites a wrong payment.
  const payee = [
    settings?.upiName,
    settings?.upiId && `UPI: ${settings.upiId}`,
    settings?.bankAccount,
  ].filter(Boolean);

  return (
    <>
      {invoice.voided && (
        <div className="yd-doc-flag" role="status">
          <strong>This invoice was voided</strong> on {prettyDate((invoice.voidedAt || "").slice(0, 10))}
          {invoice.voidReason ? ` — ${invoice.voidReason}` : ""}. It is not payable.
        </div>
      )}

      <BillingDocument
        kind="Invoice"
        school={{ ...school, name: schoolName }}
        watermark={invoice.voided ? "VOID" : ""}
        billTo={{
          heading: "Bill to:",
          name: invoice.studentName || invoice.studentId,
          lines: [invoice.class, prettyPeriod(invoice.period)],
        }}
        meta={[
          { label: "Invoice No", value: invoice.invoiceNumber },
          { label: "Date",       value: prettyDate(invoice.invoiceDate) },
          { label: "Due",        value: prettyDate(invoice.dueDate) },
          ...(invoice.gstin ? [{ label: "GSTIN", value: invoice.gstin }] : []),
        ]}
        rows={rows}
        totals={[
          { label: "Subtotal", value: inr(invoice.subtotal ?? invoice.totalAmount) },
          // GST per fee type, CGST and SGST half the rate each (feePricing.computeGst).
          ...(invoice.taxRows || []).flatMap(t => [
            { label: `CGST ${t.rate / 2}% (${t.feeType})`, value: inr(t.cgst) },
            { label: `SGST ${t.rate / 2}% (${t.feeType})`, value: inr(t.sgst) },
          ]),
          ...((invoice.adjustments || []).length ? [{ label: "Credit notes", value: inr(invoice.adjustmentTotal) }] : []),
          { label: "Total",    value: inr(invoice.totalAmount) },
          { label: "Paid",     value: inr(invoice.paidAmount) },
          {
            label: settled ? "Nothing outstanding" : "Amount due",
            value: inr(invoice.balance),
            rule: true, strong: true,
          },
        ]}
        highlight={settled ? null : {
          label: "Amount due",
          value: inr(invoice.balance),
          sub: `Payable by ${prettyDate(invoice.dueDate)}`,
        }}
        aside={
          <>
            {payee.length > 0 && (
              <div className="yd-doc__aside-group">
                <h3>Payment method</h3>
                {payee.map((l, i) => <p key={i}>{l}</p>)}
              </div>
            )}
            {settings?.invoiceTerms && (
              <div className="yd-doc__aside-group">
                <h3>Terms and conditions</h3>
                <p>{settings.invoiceTerms}</p>
              </div>
            )}
            {invoice.notes && (
              <div className="yd-doc__aside-group">
                <h3>Note</h3>
                <p>{invoice.notes}</p>
              </div>
            )}
          </>
        }
        signature={{ name: schoolName, role: "Authorised signatory" }}
        footerNote={
          `Computer-generated invoice · ${schoolName}` +
          (invoice.voided ? " · This invoice was voided and is not payable." : "")
        }
      />
    </>
  );
}
