/**
 * billingDocumentPdf.js — the invoice and the receipt as a PDF a parent keeps
 * ─────────────────────────────────────────────────────────────────────────────
 * Renders the documents `billingService.getInvoiceDocument()` and
 * `getReceipt()` assemble, so the figures here cannot disagree with the screen:
 * both read the same function, and nothing in this file computes money.
 *
 * ── This is a second rendering path, knowingly ───────────────────────────────
 * The on-screen invoice and receipt are HTML with a print stylesheet
 * (`yellowdot-frontend/src/styles/billing.css`), and `Receipt.jsx` records why:
 * an audit found the previous implementation had a `501 Not Implemented` server
 * endpoint alongside two different client-side PDF fakes, and collapsing that
 * to one path was the fix. This file adds a second one back, for a reason that
 * did not exist then — a parent needs the document in their inbox, as a file
 * they can keep and forward, without signing in. In India a school fee receipt
 * is also what a parent files for the 80C deduction.
 *
 * What that costs: **layout drift**. Change the HTML document and this does not
 * follow. The mitigation is to keep this deliberately plainer than the screen —
 * no logo, no colour, no clever layout — so there is less to drift. If the two
 * ever need to look identical, print the real page with a headless browser
 * instead of extending this.
 *
 * ── Why the invoice is stamped rather than labelled ──────────────────────────
 * An invoice's status is derived, not stored: `Pending` becomes `Paid` the
 * moment money lands. A PDF cannot know that, so printing "PENDING" would mean
 * every attachment claims the bill is unpaid forever. The invoice is stamped
 * with the date its figures were true and says so in words; the mail body
 * carries the link to the live balance.
 */

const PDFDocument = require("pdfkit");
const { today } = require("./billingMoney");

const PAGE = { size: "A4", margin: 40 };
const INK = { body: "#000000", muted: "#666666", rule: "#cccccc" };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
                "August", "September", "October", "November", "December"];

/** The digits alone, grouped the Indian way: 7000 → "7,000". */
function grouped(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/** Rupees, grouped the Indian way. Mirrors the frontend's `inr()`. */
function inr(value) {
  return `₹${grouped(value)}`;
}

/**
 * Rupees for the PDF, as "Rs. 7,000".
 *
 * NOT the ₹ sign: pdfkit's built-in Helvetica is a standard Type 1 font with
 * WinAnsi encoding, which has no U+20B9 — it renders as a stray mark before
 * the digits, so every amount on the page reads as nonsense. The fix would be
 * to embed a Unicode font, which means committing a ~700 KB binary to a public
 * repository to print one glyph. "Rs." is what most Indian fee receipts print
 * anyway. The mail body, which is HTML, keeps the ₹ sign via `inr()`.
 */
function rupees(value) {
  return `Rs. ${grouped(value)}`;
}

/** "2026-12-05" → "5 Dec 2026". Parsed as parts, never as a Date string. */
function prettyDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

/** "2026-12" → "December 2026". */
function prettyPeriod(period) {
  if (typeof period !== "string" || !/^\d{4}-\d{2}$/.test(period)) return "";
  const [y, m] = period.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

const MODE_LABELS = {
  cash: "Cash", upi: "UPI", card: "Card",
  bank_transfer: "Bank transfer", cheque: "Cheque", other: "Other",
};

/** Run a pdfkit document to a Buffer. */
function toBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument(PAGE);
    const chunks = [];
    doc.on("data", c => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      build(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Who issued this, at the top of the page. No logo on purpose: fetching a
 * remote image would put a network call inside a five-hundred-invoice billing
 * run, and the stored URL is whatever a school pasted in.
 */
function letterhead(doc, school, title) {
  doc.fillColor(INK.body).font("Helvetica-Bold").fontSize(16)
    .text(school?.name || "School", { continued: false });

  const contact = [school?.address, school?.phone, school?.email, school?.website]
    .map(s => String(s || "").trim()).filter(Boolean);
  if (contact.length) {
    doc.font("Helvetica").fontSize(8).fillColor(INK.muted)
      .text(contact.join("  ·  "));
  }

  doc.moveDown(0.8);
  doc.fillColor(INK.body).font("Helvetica-Bold").fontSize(13).text(title);
  doc.moveDown(0.4);
  rule(doc);
}

/**
 * Put the text cursor back at the left margin, full width.
 *
 * pdfkit remembers the `x` and `width` of the last positioned `text()` call,
 * so every table and field block leaves the cursor parked in whatever narrow
 * column it finished in. Without this, the paragraphs after a table wrap
 * inside a 90pt column and break words down the right-hand edge.
 */
function fullWidth(doc) {
  doc.x = doc.page.margins.left;
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function rule(doc) {
  const y = doc.y;
  fullWidth(doc);
  doc.moveTo(doc.page.margins.left, y)
    .lineTo(doc.page.width - doc.page.margins.right, y)
    .strokeColor(INK.rule).lineWidth(0.5).stroke();
  doc.moveDown(0.6);
}

/** A two-column block of label/value pairs, skipping empty values. */
function fieldBlock(doc, pairs) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const colWidth = width / 2;

  const rows = pairs.filter(([, v]) => String(v || "").trim() !== "");
  for (let i = 0; i < rows.length; i += 2) {
    const y = doc.y;
    for (let c = 0; c < 2; c++) {
      const row = rows[i + c];
      if (!row) continue;
      const x = left + c * colWidth;
      doc.font("Helvetica").fontSize(8).fillColor(INK.muted)
        .text(row[0], x, y, { width: colWidth - 12 });
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK.body)
        .text(String(row[1]), x, y + 11, { width: colWidth - 12 });
    }
    doc.y = y + 28;
  }
  fullWidth(doc);
  doc.moveDown(0.2);
}

/** The itemised lines, with a right-aligned amount column. */
function lineTable(doc, rows, { totals = [] } = {}) {
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const amountW = 90;
  const dueW = 80;
  const labelW = right - left - amountW - dueW;

  const header = (y) => {
    doc.font("Helvetica-Bold").fontSize(8).fillColor(INK.muted);
    doc.text("ITEM", left, y, { width: labelW });
    doc.text("DUE", left + labelW, y, { width: dueW });
    doc.text("AMOUNT", left + labelW + dueW, y, { width: amountW, align: "right" });
    doc.y = y + 14;
    rule(doc);
  };

  header(doc.y);

  for (const r of rows) {
    // Keep a row whole rather than splitting a fee across two pages.
    if (doc.y > doc.page.height - doc.page.margins.bottom - 70) {
      doc.addPage();
      header(doc.y);
    }
    const y = doc.y;
    doc.font("Helvetica").fontSize(10).fillColor(INK.body);
    doc.text(r.label || "—", left, y, { width: labelW });
    doc.font("Helvetica").fontSize(9).fillColor(INK.muted);
    doc.text(r.due || "With the invoice", left + labelW, y, { width: dueW });
    doc.font("Helvetica").fontSize(10).fillColor(INK.body);
    doc.text(rupees(r.amount), left + labelW + dueW, y, { width: amountW, align: "right" });
    doc.y = Math.max(doc.y, y + 16);
  }

  doc.moveDown(0.3);
  rule(doc);

  for (const t of totals) {
    const y = doc.y;
    doc.font(t.strong ? "Helvetica-Bold" : "Helvetica").fontSize(t.strong ? 11 : 10)
      .fillColor(INK.body);
    doc.text(t.label, left + labelW - 60, y, { width: dueW + 60, align: "right" });
    doc.text(rupees(t.amount), left + labelW + dueW, y, { width: amountW, align: "right" });
    doc.y = y + (t.strong ? 18 : 15);
  }
  fullWidth(doc);
}

/** The small print at the bottom of either document. */
function footer(doc, settings, note) {
  doc.moveDown(1);
  rule(doc);
  const width = fullWidth(doc);
  doc.font("Helvetica").fontSize(8).fillColor(INK.muted);
  if (note) doc.text(note, { width });
  const receiptFooter = String(settings?.receiptFooter || "").trim();
  if (receiptFooter) doc.text(receiptFooter, { width });
}

/**
 * The invoice as a file. `asOf` stamps when the figures were true — see the
 * header comment on why this is a stamp and not a status.
 */
function renderInvoice({ invoice, settings, school } = {}, { asOf = today() } = {}) {
  if (!invoice) throw new Error("renderInvoice needs an invoice.");

  return toBuffer((doc) => {
    letterhead(doc, school, invoice.voided ? "Invoice (withdrawn)" : "Invoice");

    fieldBlock(doc, [
      ["Invoice number", invoice.invoiceNumber || invoice.invoiceId],
      ["For", invoice.studentName],
      ["Billing period", prettyPeriod(invoice.period)],
      ["Class", invoice.class],
      ["Raised on", prettyDate(invoice.invoiceDate)],
      ["Payable by", prettyDate(invoice.dueDate)],
      ...(invoice.gstin ? [["GSTIN", invoice.gstin]] : []),
    ]);

    lineTable(
      doc,
      (invoice.lines || []).map(l => ({
        label: l.label,
        due: prettyDate(l.dueDate),
        amount: l.amount,
      })),
      {
        totals: [
          ...((invoice.adjustments || []).length || (invoice.taxRows || []).length
            ? [{ label: (invoice.taxRows || []).length ? "Before GST" : "Subtotal", amount: invoice.subtotal }]
            : []),
          // GST per fee type, CGST and SGST half the rate each (feePricing.computeGst).
          ...(invoice.taxRows || []).flatMap(t => [
            { label: `CGST ${t.rate / 2}% on ${t.feeType}`, amount: t.cgst },
            { label: `SGST ${t.rate / 2}% on ${t.feeType}`, amount: t.sgst },
          ]),
          ...((invoice.adjustments || []).length
            ? [{ label: "Credit notes", amount: invoice.adjustmentTotal }]
            : []),
          { label: "Total", amount: invoice.totalAmount, strong: true },
          { label: "Received", amount: invoice.paidAmount },
          { label: `Balance as at ${prettyDate(asOf)}`, amount: invoice.balance, strong: true },
        ],
      },
    );

    if (invoice.voided) {
      const w = fullWidth(doc);
      doc.moveDown(0.6);
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK.body)
        .text("This invoice has been withdrawn and nothing is owed on it.", { width: w });
      if (invoice.voidReason) {
        doc.font("Helvetica").fontSize(9).fillColor(INK.muted)
          .text(invoice.voidReason, { width: w });
      }
    }

    const upi = String(settings?.upiId || "").trim();
    if (!invoice.voided && Number(invoice.balance) > 0 && upi) {
      const w = fullWidth(doc);
      doc.moveDown(0.6);
      doc.font("Helvetica").fontSize(9).fillColor(INK.muted)
        .text(`Payable by UPI to ${upi}${settings?.upiName ? ` (${settings.upiName})` : ""}.`,
          { width: w });
    }

    footer(
      doc,
      settings,
      `The balance shown was true on ${prettyDate(asOf)}. `
      + "If you have paid since, please treat this as settled and check the app for the current figure.",
    );
  });
}

/**
 * The receipt as a file. No stamp needed: a receipt records a payment that
 * happened, so it is correct forever.
 */
function renderReceipt({ payment, invoice, settings, school } = {}) {
  if (!payment) throw new Error("renderReceipt needs a payment.");

  return toBuffer((doc) => {
    letterhead(doc, school, payment.reversed ? "Receipt (reversed)" : "Receipt");

    fieldBlock(doc, [
      ["Receipt number", payment.receiptNumber || payment.paymentId],
      ["Received from", payment.studentName ? `Parent of ${payment.studentName}` : ""],
      ["Amount received", rupees(payment.amount)],
      ["Received on", prettyDate(payment.paymentDate)],
      ["Paid by", MODE_LABELS[payment.paymentMode] || payment.paymentMode],
      ["Reference", payment.reference],
      ["Against invoice", payment.invoiceNumber || payment.invoiceId],
      ["Billing period", invoice ? prettyPeriod(invoice.period) : ""],
    ]);

    if (invoice) {
      rule(doc);
      const left = doc.page.margins.left;
      const right = doc.page.width - doc.page.margins.right;
      for (const [label, amount, strong] of [
        ["Invoice total", invoice.totalAmount, false],
        ["Received in total", invoice.paidAmount, false],
        ["Still outstanding", invoice.balance, true],
      ]) {
        const y = doc.y;
        doc.font(strong ? "Helvetica-Bold" : "Helvetica").fontSize(strong ? 11 : 10)
          .fillColor(INK.body);
        doc.text(label, left, y, { width: right - left - 100 });
        doc.text(rupees(amount), right - 100, y, { width: 100, align: "right" });
        doc.y = y + (strong ? 18 : 15);
      }
      fullWidth(doc);
    }

    if (payment.reversed) {
      const w = fullWidth(doc);
      doc.moveDown(0.6);
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK.body)
        .text("This payment has been reversed, so this receipt no longer stands.",
          { width: w });
      if (payment.reversalReason) {
        doc.font("Helvetica").fontSize(9).fillColor(INK.muted)
          .text(payment.reversalReason, { width: w });
      }
    }

    footer(doc, settings, "Thank you. This is a computer-generated receipt.");
  });
}

module.exports = {
  renderInvoice,
  renderReceipt,
  // exported for tests
  inr, rupees, grouped, prettyDate, prettyPeriod,
};
