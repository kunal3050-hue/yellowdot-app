/**
 * gateRegisterPdf.js — the gate register log as a PDF to print or file
 * ─────────────────────────────────────────────────────────────────────
 * Renders what gateRegisterReportService returns, so the PDF cannot disagree
 * with the screen or the CSV. Plain on purpose, like progressReportPdf.js:
 * Helvetica (WinAnsi, so text is folded to characters it can print), no
 * remote images, A4 landscape so every column fits one line of paper.
 *
 * Layout: letterhead · title, period, filters · summary · one band per day,
 * then a row per child · every page: column headings repeated, footer with
 * who generated it, when, and "Page n of m".
 */

const PDFDocument = require("pdfkit");
const { SCHOOL_TIMEZONE } = require("../utils/schoolDate");
const { duration } = require("./gateRegisterReportService");

const INK = { body: "#1f1d18", muted: "#666666", rule: "#d9d4c7", band: "#f6f3ea", head: "#efe9da", danger: "#b42318", late: "#9a5b00" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Helvetica has no glyphs beyond WinAnsi: fold the usual suspects, drop the rest. */
function ascii(s) {
  return String(s ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...").replace(/·/g, "-")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
}

function prettyDate(iso, withDay = false) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso || "")) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const day = withDay ? `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ` : "";
  return `${day}${d} ${MONTHS[m - 1]} ${y}`;
}

const person = (name, relation) => [name, relation].filter(Boolean);

/** Columns: key, heading, width (pt), and how a row fills it ([main, sub]). */
const COLUMNS = [
  { head: "Child",          w: 128, cell: r => [r.studentName, r.class] },
  { head: "Status",         w: 52,  cell: r => [r.status] },
  { head: "In",             w: 36,  cell: r => [r.inTime || "-"] },
  { head: "Brought by",     w: 108, cell: r => (r.inTime ? (r.broughtBy ? person(r.broughtBy, r.broughtRelation) : [r.inMethod]) : ["-"]) },
  { head: "Out",            w: 36,  cell: r => [r.outTime || "-"] },
  { head: "Collected by",   w: 108, cell: r => (r.outTime ? person(r.collectedBy || "-", r.collectedRelation) : [r.noCheckout ? "No check-out recorded" : "-"]) },
  { head: "Cleared as",     w: 82,  cell: r => [r.cleared || (r.outTime ? "-" : "")] },
  { head: "Checked in by",  w: 82,  cell: r => [r.inBy || (r.inTime ? "-" : "")] },
  { head: "Checked out by", w: 82,  cell: r => [r.outBy || (r.outTime ? "-" : "")] },
  { head: "At school",      w: 52,  cell: r => [duration(r.minutes) || ""] },
];
const PAD = 4;

function toBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4", layout: "landscape", margin: 30, bufferPages: true,
      info: { Title: "Gate register", Creator: "KUE BOXS Care" },
    });
    const chunks = [];
    doc.on("data", c => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try { build(doc); doc.end(); } catch (e) { reject(e); }
  });
}

/**
 * @param report   gateRegisterReportService.gateRegister() result
 * @param school   billingService.getLetterhead() result
 * @param meta     { generatedBy, generatedAt, classLabel, childLabel }
 */
function gateRegisterPdf(report, school, meta = {}) {
  return toBuffer(doc => {
    const { left } = doc.page.margins;
    const width = COLUMNS.reduce((t, c) => t + c.w, 0);
    const bottom = () => doc.page.height - doc.page.margins.bottom - 18;   // room for the footer

    // ── Letterhead and title ─────────────────────────────────────────
    doc.fillColor(INK.body).font("Helvetica-Bold").fontSize(15).text(ascii(school?.name || "School"), left, doc.page.margins.top);
    const contact = [school?.address, school?.phone, school?.email].filter(Boolean).map(ascii);
    if (contact.length) doc.font("Helvetica").fontSize(8).fillColor(INK.muted).text(contact.join("  -  "));
    doc.moveDown(0.5);
    doc.font("Helvetica-Bold").fontSize(13).fillColor(INK.body).text("Gate register");
    const scope = [
      report.from === report.to ? prettyDate(report.from, true) : `${prettyDate(report.from)} to ${prettyDate(report.to)}`,
      meta.classLabel ? `Class: ${meta.classLabel}` : "Every class",
      meta.childLabel ? `Child: ${meta.childLabel}` : "",
    ].filter(Boolean).map(ascii).join("   -   ");
    doc.font("Helvetica").fontSize(9).fillColor(INK.muted).text(scope);

    // ── Summary ──────────────────────────────────────────────────────
    const t = report.totals;
    doc.moveDown(0.4).font("Helvetica").fontSize(9).fillColor(INK.body).text(
      `${t.days} day${t.days === 1 ? "" : "s"}  -  ${t.children} children  -  ${t.checkIns} check-ins  -  ${t.checkOuts} check-outs  -  ` +
      `${t.late} late  -  ${t.absent} absent  -  ${t.parentApproved} collected with parent approval`,
    );
    if (t.noCheckout) {
      doc.font("Helvetica-Bold").fillColor(INK.danger)
        .text(`${t.noCheckout} time${t.noCheckout === 1 ? "" : "s"} a child was checked in with no check-out recorded. These rows are marked in red.`);
    }
    doc.moveDown(0.6);

    // ── Table ────────────────────────────────────────────────────────
    const heading = () => {
      const y = doc.y;
      doc.rect(left, y, width, 18).fill(INK.head);
      let x = left;
      doc.font("Helvetica-Bold").fontSize(8).fillColor(INK.body);
      for (const c of COLUMNS) { doc.text(c.head, x + PAD, y + 5, { width: c.w - PAD * 2, lineBreak: false }); x += c.w; }
      doc.y = y + 18;
    };
    let day = "";
    const band = (continued = false) => {
      const count = report.rows.filter(x => x.date === day).length;
      const y = doc.y;
      doc.rect(left, y, width, 16).fill(INK.band);
      const label = continued
        ? `${prettyDate(day, true)}   -   continued`
        : `${prettyDate(day, true)}   -   ${count} ${count === 1 ? "child" : "children"}`;
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK.body).text(label, left + PAD, y + 4, { lineBreak: false });
      doc.y = y + 16;
    };
    // A day that runs onto the next page says so under the headings.
    const fresh = (continuing = true) => {
      doc.addPage(); doc.y = doc.page.margins.top; heading();
      if (continuing && day) band(true);
    };

    const heightOf = r => Math.max(...COLUMNS.map(c => {
      const [main, sub] = c.cell(r);
      doc.font("Helvetica").fontSize(8);
      let h = doc.heightOfString(ascii(main), { width: c.w - PAD * 2 });
      if (sub) h += doc.fontSize(7).heightOfString(ascii(sub), { width: c.w - PAD * 2 }) + 1;
      return h;
    })) + PAD * 2;

    if (!report.rows.length) {
      doc.font("Helvetica-Oblique").fontSize(10).fillColor(INK.muted).text("No one came through the gate in this period.");
    } else {
      heading();
      for (const r of report.rows) {
        if (r.date !== day) {
          if (doc.y + 16 + 30 > bottom()) fresh(false);
          day = r.date;
          band();
        }

        const h = heightOf(r);
        if (doc.y + h > bottom()) fresh();
        const y = doc.y;
        let x = left;
        COLUMNS.forEach((c, i) => {
          const [main, sub] = c.cell(r);
          const alarm = r.noCheckout && (c.head === "Collected by" || c.head === "Out");
          const tone = alarm || (c.head === "Status" && r.status === "Absent") ? INK.danger
            : c.head === "Status" && r.status === "Late" ? INK.late : INK.body;
          doc.font(i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(8).fillColor(tone)
            .text(ascii(main), x + PAD, y + PAD, { width: c.w - PAD * 2 });
          if (sub) doc.font("Helvetica").fontSize(7).fillColor(INK.muted).text(ascii(sub), x + PAD, doc.y + 1, { width: c.w - PAD * 2 });
          x += c.w;
        });
        if (r.noCheckout) doc.rect(left, y, 2, h).fill(INK.danger);
        doc.y = y + h;
        doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor(INK.rule).lineWidth(0.5).stroke();
      }
    }

    // ── Footer on every page ─────────────────────────────────────────
    const range = doc.bufferedPageRange();
    const at = (meta.generatedAt ? new Date(meta.generatedAt) : new Date())
      .toLocaleString("en-IN", { timeZone: SCHOOL_TIMEZONE, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
    const by = ascii(meta.generatedBy ? `Generated by ${meta.generatedBy} on ${at}` : `Generated on ${at}`);
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      const y = doc.page.height - doc.page.margins.bottom - 10;
      // Writing below the bottom margin would make pdfkit add a page; lift it.
      const keep = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font("Helvetica").fontSize(7).fillColor(INK.muted);
      doc.text(by, left, y, { width: width / 2, lineBreak: false });
      doc.text(`Page ${i + 1} of ${range.count}`, left + width / 2, y, { width: width / 2, align: "right", lineBreak: false });
      doc.page.margins.bottom = keep;
    }
  });
}

module.exports = { gateRegisterPdf, COLUMNS };
