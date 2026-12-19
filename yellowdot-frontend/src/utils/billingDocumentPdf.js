/**
 * billingDocumentPdf.js — the rendered bill or receipt, as a PDF file
 * ─────────────────────────────────────────────────────────────────────────────
 * Used by the parent app, where "Download" has to work inside an installed PWA
 * on iOS Safari and Android Chrome. The staff pages print instead (Receipt.jsx
 * explains why), and print is the wrong tool on a phone:
 *
 *   • iOS turns a print into a PDF only through a hidden pinch on the preview
 *     thumbnail, and window.print() from a home-screen web app has been
 *     unreliable across iOS releases. A parent asked to "download the
 *     receipt" will not find either.
 *   • Android's print dialog does offer "Save as PDF", but behind a printer
 *     picker that reads like it is about to send something to a printer.
 *
 * So the file is made here, from the SAME rendered BillingDocument the parent
 * is looking at: html2canvas photographs the `.yd-doc` element and jsPDF puts
 * that picture on A4. There is no second layout to drift from the screen —
 * the objection that retired the old jsPDF receipts, which drew their own.
 * The trade-off is that the PDF is an image of the bill: its text is not
 * selectable. For a fee receipt that is shown, forwarded and filed, that is
 * the right side of the trade.
 *
 * Delivery then differs by platform, because downloads do:
 *   • iOS — the Web Share sheet with the PDF attached ("Save to Files",
 *     WhatsApp, Mail). A blob download from a home-screen app on iOS opens a
 *     viewer with no way back, which is worse than not downloading at all.
 *   • Everything else — an ordinary download, which lands in Downloads on
 *     Android (with the usual notification to open it) and on desktop.
 *
 * Both libraries are already dependencies and are imported on demand, so the
 * Fees screen does not pay for them until a parent asks for a file.
 */

// The width the document is laid out at for the file: its own max-width on a
// desktop, so the PDF is the full two-column bill rather than the narrow
// phone layout the parent happens to be viewing it in.
const DOC_WIDTH    = 820;
const LAYOUT_WIDTH = 1024; // > the 720 / 900 px breakpoints in billing.css

const A4_W   = 210;
const A4_H   = 297;
const MARGIN = 8;

/** iPhone, iPod, or an iPad that reports itself as a Mac. */
export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** A file name a phone's Files app will show sensibly. */
export function pdfFilename(ref, fallback = "document") {
  const base = String(ref || fallback).trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${base || fallback}.pdf`;
}

/**
 * Render a `.yd-doc` element to a PDF Blob.
 * @param {HTMLElement} element the BillingDocument <article>
 */
export async function renderDocumentPdf(element) {
  if (!element) throw new Error("There is no document on screen to save.");

  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ]);

  // A web font that has not arrived is drawn in the fallback face.
  if (document.fonts?.ready) await document.fonts.ready;

  const canvas = await html2canvas(element, {
    // The clone is laid out in a frame this wide, so the media queries that
    // shape the phone view do not apply to the file.
    windowWidth: LAYOUT_WIDTH,
    scale: 2,
    useCORS: true,           // a school logo on another host; dropped if it refuses
    backgroundColor: "#FFFFFF",
    logging: false,
    onclone: (_doc, clone) => {
      clone.classList.add("yd-doc--export");
      clone.style.width    = `${DOC_WIDTH}px`;
      clone.style.maxWidth = `${DOC_WIDTH}px`;
    },
  });

  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const img = canvas.toDataURL("image/jpeg", 0.92);

  const w = A4_W - MARGIN * 2;
  const h = (canvas.height * w) / canvas.width;
  const pageH = A4_H - MARGIN * 2;

  // One page in practice; a very long bill continues on the next sheet with
  // the same picture shifted up, rather than being shrunk to illegibility.
  let offset = 0;
  pdf.addImage(img, "JPEG", MARGIN, MARGIN, w, h);
  while (h - offset > pageH + 0.5) {
    offset += pageH;
    pdf.addPage();
    pdf.addImage(img, "JPEG", MARGIN, MARGIN - offset, w, h);
  }

  return pdf.output("blob");
}

/**
 * Hand a PDF to the parent. Resolves "shared" | "downloaded".
 *
 * On iOS this MUST run inside a tap: navigator.share refuses without a fresh
 * user gesture and throws NotAllowedError, which the caller should answer by
 * offering a button that calls this again. AbortError means the parent closed
 * the share sheet, which is not a failure.
 */
export async function deliverPdf(blob, filename) {
  const file = typeof File === "function"
    ? new File([blob], filename, { type: "application/pdf" })
    : null;

  if (isIOS() && file && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: filename });
    return "shared";
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoked late: some browsers read the blob after click() has returned.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "downloaded";
}
