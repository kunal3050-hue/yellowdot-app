/**
 * Receipt.jsx — the proof of payment on a page of its own
 * ─────────────────────────────────────────────────────────────────────────────
 * The everyday route to a receipt is the Receipt tab on the invoice detail
 * page. This standalone page stays because the document deserves a URL: one
 * to paste into an email, bookmark, or open from the payments list without
 * going through the register first.
 *
 * ── Printed, not generated server-side ───────────────────────────────────────
 * The audit flagged a real inconsistency in the deleted implementation: the
 * server's PDF endpoint was a literal `501 Not Implemented`, while the client
 * faked its own PDFs with jsPDF and html2canvas in two different places. This
 * does neither. It is one HTML document with a print stylesheet, so Ctrl+P
 * gives a clean A4 page and the browser's own "Save as PDF" gives a file — no
 * second rendering path to drift from the screen, and no server endpoint
 * promising something it does not do.
 *
 * It is a shell around ReceiptDocumentView, shared with the tab, so a receipt
 * cannot render differently depending on how it was reached.
 */

import { useNavigate, useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { PageShell, PageHeader, Button } from "../../components/ui";
import ReceiptDocumentView from "./ReceiptDocumentView";

export default function Receipt() {
  const { paymentId } = useParams();
  const navigate = useNavigate();

  return (
    <PageShell
      header={
        <PageHeader
          title="Receipt"
          tag="Billing & Payments"
          subtitle="The proof of payment as a family receives it"
          backLabel="Billing"
          onBack={() => navigate("/billing/invoices")}
          primaryAction={{
            label: "Print",
            icon: <Printer size={14} strokeWidth={2} />,
            onClick: () => window.print(),
          }}
        />
      }
    >
      <ReceiptDocumentView paymentId={paymentId} />

      <div className="yd-doc-aside">
        <Button variant="outline" size="sm" onClick={() => navigate("/billing/invoices")}>
          Back to invoices
        </Button>
      </div>
    </PageShell>
  );
}
