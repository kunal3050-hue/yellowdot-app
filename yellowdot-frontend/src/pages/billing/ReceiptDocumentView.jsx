/**
 * ReceiptDocumentView.jsx — the proof of payment, without a page around it
 * ─────────────────────────────────────────────────────────────────────────────
 * The counterpart of InvoiceDocumentView, and extracted for the same reason:
 * two places render this — the Receipt tab on the invoice detail page, and the
 * standalone /billing/receipts/:paymentId route — and the mapping onto
 * BillingDocument should live once.
 *
 * A reversed payment still resolves. It keeps its row and its receipt number
 * because a family may already hold the printed copy, so opening it shows the
 * reversal and its reason rather than 404ing, which is the honest answer to
 * "what happened to this?".
 */

import { useCallback, useEffect, useState } from "react";
import { LoadingPage, PageError } from "../../components/ui";
import BillingDocument from "../../components/billing/BillingDocument";
import billingService from "../../services/billingService";
import { inr, prettyDate, prettyPeriod, labelFor } from "./billingMeta";

// `load` lets a caller fetch the same payload from another endpoint — the
// parent app reads it from a parent-scoped route that checks the child is
// theirs. The mapping onto BillingDocument stays here either way, so the
// family's copy cannot drift from the staff copy.
export default function ReceiptDocumentView({ paymentId, onLoaded, load: fetchDoc = billingService.getReceipt }) {
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchDoc(paymentId);
      if (res?.success) {
        setData(res);
        onLoaded?.(res);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || "Could not load the receipt.");
    } finally {
      setLoading(false);
    }
    // onLoaded may be redefined by the parent on every render; depending on it
    // would refetch the receipt continuously.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  if (loading) return <LoadingPage message="Loading the receipt…" />;
  if (error || !data) {
    return <PageError message={error || "That receipt could not be found."} onRetry={load} />;
  }

  const { payment, invoice, settings, school = {} } = data;
  const schoolName = school.name || settings?.schoolName || "KUE BOXS Care";

  // The bill this payment settled, itemised. A receipt saying only "₹15,500
  // received" leaves the family unable to check it against what they were
  // billed for, which is the first thing anyone does with a receipt.
  const rows = [
    ...(invoice.lines || []).map(line => ({
      key: line.lineId, label: line.label,
      price: inr(line.amount), qty: 1, total: inr(line.amount),
    })),
    ...(invoice.adjustments || []).map(adj => ({
      key: adj.adjustmentId, label: "Credit note", sub: adj.reason,
      price: `−${inr(adj.amount)}`, qty: 1, total: `−${inr(adj.amount)}`,
    })),
  ];

  return (
    <>
      {payment.reversed && (
        <div className="yd-doc-flag" role="status">
          <strong>This payment was reversed.</strong> It no longer counts towards what
          the family has paid. Reason: {payment.reversalReason}
        </div>
      )}

      <BillingDocument
        kind="Receipt"
        school={{ ...school, name: schoolName }}
        watermark={payment.reversed ? "REVERSED" : ""}
        billTo={{
          heading: "Received from:",
          name: payment.studentName || payment.studentId,
          lines: [invoice.class, `Against ${invoice.invoiceNumber} · ${prettyPeriod(invoice.period)}`],
        }}
        meta={[
          { label: "Receipt No", value: payment.receiptNumber },
          { label: "Date",       value: prettyDate(payment.paymentDate) },
          { label: "Method",     value: labelFor(payment.paymentMode) },
          payment.reference ? { label: "Reference", value: payment.reference } : null,
        ]}
        highlight={{
          label: "Amount received",
          value: inr(payment.amount),
          sub: `${labelFor(payment.paymentMode)}${payment.reference ? ` · ${payment.reference}` : ""}`,
        }}
        rows={rows}
        totals={[
          { label: "Invoice total",     value: inr(invoice.totalAmount) },
          { label: "Paid to date",      value: inr(invoice.paidAmount) },
          { label: "Still outstanding", value: inr(invoice.balance), rule: true, strong: true },
        ]}
        aside={
          <>
            {settings?.receiptFooter && (
              <div className="yd-doc__aside-group">
                <h3>Note</h3>
                <p>{settings.receiptFooter}</p>
              </div>
            )}
            <div className="yd-doc__aside-group">
              <h3>Recorded by</h3>
              <p>{payment.receivedBy || "School staff"}</p>
              {payment.notes && <p>{payment.notes}</p>}
            </div>
          </>
        }
        signature={{ name: schoolName, role: "Authorised signatory" }}
        footerNote={
          `Computer-generated receipt · ${schoolName}` +
          (payment.reversed ? " · This payment was reversed and this receipt is void." : "")
        }
      />
    </>
  );
}
