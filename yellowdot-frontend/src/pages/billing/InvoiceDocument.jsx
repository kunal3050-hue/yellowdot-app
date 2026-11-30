/**
 * InvoiceDocument.jsx — the bill on a page of its own
 * ─────────────────────────────────────────────────────────────────────────────
 * The everyday route to this document is the Invoice tab on the detail page.
 * This standalone page stays because the document deserves a URL: one you can
 * paste into an email to a colleague, bookmark, or open straight from a link
 * without landing on the register first.
 *
 * It is a shell around InvoiceDocumentView, which both paths share, so the
 * bill cannot render differently depending on how it was reached.
 */

import { useNavigate, useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { PageShell, PageHeader, Button } from "../../components/ui";
import InvoiceDocumentView from "./InvoiceDocumentView";

export default function InvoiceDocument() {
  const { invoiceId } = useParams();
  const navigate = useNavigate();

  return (
    <PageShell
      header={
        <PageHeader
          title="Invoice"
          tag="Billing & Payments"
          subtitle="The bill as a family receives it"
          backLabel="Invoice detail"
          onBack={() => navigate(`/billing/invoices/${invoiceId}`)}
          primaryAction={{
            label: "Print",
            icon: <Printer size={14} strokeWidth={2} />,
            onClick: () => window.print(),
          }}
        />
      }
    >
      <InvoiceDocumentView invoiceId={invoiceId} />

      <div className="yd-doc-aside">
        <Button variant="outline" size="sm" onClick={() => navigate(`/billing/invoices/${invoiceId}`)}>
          Back to the invoice detail
        </Button>
      </div>
    </PageShell>
  );
}
