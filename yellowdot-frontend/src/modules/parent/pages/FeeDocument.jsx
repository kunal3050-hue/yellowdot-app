/**
 * FeeDocument.jsx — Parent Module · one invoice or receipt, to read and keep
 * ─────────────────────────────────────────────────────────────────────────────
 * Reached from the Fees screen: /parent-fees/invoice/:invoiceId and
 * /parent-fees/receipt/:paymentId. `?download=1` (the list's "Download")
 * starts the file as soon as the document has loaded.
 *
 * The document itself is the staff InvoiceDocumentView / ReceiptDocumentView,
 * loaded from the parent-scoped routes instead of the staff ones. Those routes
 * answer 404 unless the record belongs to this parent's own linked child, so
 * an id typed into the address bar shows "could not be found" and nothing else.
 *
 * Download makes a real PDF from the rendered document — see
 * utils/billingDocumentPdf.js for why that, rather than print, on a phone.
 * The file is prepared in the background once the bill is on screen, so the
 * tap can hand it to the iOS share sheet straight away: iOS only opens that
 * sheet from inside a tap, and a tap that first spends a second drawing the
 * PDF has usually lost its permission by the time it asks.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import InvoiceDocumentView from "../../../pages/billing/InvoiceDocumentView";
import ReceiptDocumentView from "../../../pages/billing/ReceiptDocumentView";
import parentService from "../services/parentService";
import { deliverPdf, isIOS, pdfFilename, renderDocumentPdf } from "../../../utils/billingDocumentPdf";
import { colors, spacing, radius, typography } from "../theme";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n";

const fetchInvoice = id => parentService.getInvoiceDocument(id);
const fetchReceipt = id => parentService.getReceipt(id);

export default function FeeDocument({ kind = "invoice" }) {
  const { t } = useTranslation("parent");
  const { invoiceId, paymentId } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const holder = useRef(null);

  const isReceipt = kind === "receipt";
  const id = isReceipt ? paymentId : invoiceId;

  const [doc,    setDoc]    = useState(null);   // the loaded payload
  const [status, setStatus] = useState("idle"); // idle | making | ready | done | error
  const [note,   setNote]   = useState("");
  const pdf = useRef(null);                     // Promise<Blob>, made once per document

  const filename = doc
    ? pdfFilename(isReceipt ? doc.payment?.receiptNumber : doc.invoice?.invoiceNumber, kind)
    : "";

  const makePdf = useCallback(() => {
    if (!pdf.current) {
      const el = holder.current?.querySelector(".yd-doc");
      pdf.current = renderDocumentPdf(el).catch(err => { pdf.current = null; throw err; });
    }
    return pdf.current;
  }, []);

  const save = useCallback(async () => {
    setNote("");
    setStatus("making");
    try {
      const blob = await makePdf();
      const how = await deliverPdf(blob, filename);
      setStatus("done");
      setNote(how === "downloaded" ? i18n.t("parent:feeDoc.savedAs", { filename }) : "");
    } catch (err) {
      if (err?.name === "AbortError") { setStatus("idle"); return; }      // closed the share sheet
      if (err?.name === "NotAllowedError") { setStatus("ready"); return; } // needs a fresh tap
      console.error("[fees] PDF", err);
      setStatus("error");
      setNote(i18n.t("parent:feeDoc.pdfFailed"));
    }
  }, [filename, makePdf]);

  // Arriving from the bottom of the Fees list must not land mid-document.
  useEffect(() => {
    holder.current?.closest("main")?.scrollTo?.(0, 0);
  }, [id]);

  // Once the bill is on screen: prepare the file, and honour ?download=1.
  useEffect(() => {
    if (!doc) return undefined;
    const wantsDownload = params.get("download") === "1";
    const t = setTimeout(() => {
      if (wantsDownload) {
        setParams({}, { replace: true });
        // iOS cannot open the share sheet without a tap, so there the file is
        // made and the button waits, labelled for what it will now do.
        if (isIOS()) {
          setStatus("making");
          makePdf().then(() => setStatus("ready"), () => setStatus("error"));
        } else {
          save();
        }
      } else {
        makePdf().catch(() => { /* reported if the parent taps Download */ });
      }
    }, 150); // after the document has painted
    return () => clearTimeout(t);
    // Runs once per loaded document; params/save are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  const label = {
    idle:   t("feeDoc.download"),
    making: t("feeDoc.preparing"),
    ready:  isIOS() ? t("feeDoc.saveShare") : t("feeDoc.download"),
    done:   t("feeDoc.again"),
    error:  t("common:actions.retry"),
  }[status];

  return (
    <div style={{ padding: spacing.lg, display: "grid", gap: spacing.md }}>
      <div style={{ display: "flex", alignItems: "center", gap: spacing.sm }}>
        <button
          type="button"
          onClick={() => navigate("/parent-fees")}
          style={{
            minHeight: 44, padding: `0 ${spacing.md}px 0 ${spacing.sm}px`,
            background: "none", border: "none", cursor: "pointer", font: "inherit",
            fontSize: typography.size.sm, fontWeight: typography.weight.semibold,
            color: colors.text.secondary,
          }}
        >
          ‹ {t("modules.fees")}
        </button>
        <h1 style={{
          flex: 1, margin: 0, fontSize: typography.size.lg,
          fontWeight: typography.weight.bold, color: colors.text.primary,
        }}>
          {isReceipt ? t("fees.receipt") : t("feeDoc.invoice")}
        </h1>
        <button
          type="button"
          onClick={save}
          disabled={!doc || status === "making"}
          aria-live="polite"
          style={{
            minHeight: 44, padding: `0 ${spacing.lg}px`,
            background: colors.brand.primary, color: colors.brand.onPrimary,
            border: "none", borderRadius: radius.pill, cursor: "pointer",
            fontSize: typography.size.sm, fontWeight: typography.weight.semibold,
            opacity: !doc || status === "making" ? 0.6 : 1,
          }}
        >
          {label}
        </button>
      </div>

      {note && (
        <p role="status" style={{
          margin: 0, textAlign: "right", fontSize: typography.size.xs,
          color: status === "error" ? colors.dangerStrong : colors.text.muted,
        }}>
          {note}
        </p>
      )}

      {/* minWidth 0: a grid item otherwise grows to the bill's widest row
          and pushes the page sideways, instead of letting the table scroll
          inside the document as billing.css intends on a phone. */}
      <div ref={holder} className="yd-doc-fit" style={{ minWidth: 0 }}>
        {isReceipt
          ? <ReceiptDocumentView paymentId={id} load={fetchReceipt} onLoaded={setDoc} />
          : <InvoiceDocumentView invoiceId={id} load={fetchInvoice} onLoaded={setDoc} />}
      </div>
    </div>
  );
}
