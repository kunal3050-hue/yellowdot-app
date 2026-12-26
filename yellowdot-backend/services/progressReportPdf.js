/**
 * progressReportPdf.js — a progress report as the PDF a parent keeps
 * ─────────────────────────────────────────────────────────────────────
 * Renders what assessmentService returns, so the PDF cannot disagree with the
 * screen. Plain on purpose, like billingDocumentPdf.js: Helvetica (WinAnsi, so
 * text is folded to characters it can print), no logo, no remote images.
 *
 * Layout: letterhead · child, class, term · one block per learning area
 * (each skill with its rating, then the teacher's remark for the area) ·
 * highlights from Child Journey · the remark for the term · who wrote and
 * approved it · the rating key.
 */

const PDFDocument = require("pdfkit");
const { LEARNING_AREAS, AGE_GROUPS } = require("./lessonPlanService");
const { RATINGS } = require("./assessmentService");

const INK = { body: "#1f1d18", muted: "#666666", rule: "#d9d4c7", band: "#f6f3ea" };
const RATING = Object.fromEntries(RATINGS.map(r => [r.id, r]));
const AGE = Object.fromEntries(AGE_GROUPS.map(a => [a.id, a.label]));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Helvetica has no glyphs beyond WinAnsi: fold the usual suspects, drop the rest. */
function ascii(s) {
  return String(s || "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...").replace(/·/g, "-")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
}

function prettyDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso || "")) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function toBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: "Progress report" } });
    const chunks = [];
    doc.on("data", c => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try { build(doc); doc.end(); } catch (e) { reject(e); }
  });
}

/** Start a new page if fewer than `h` points are left. */
function room(doc, h) {
  if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
}

function rule(doc) {
  const { left, right } = doc.page.margins;
  doc.moveTo(left, doc.y).lineTo(doc.page.width - right, doc.y).strokeColor(INK.rule).lineWidth(0.7).stroke();
}

/**
 * @param report  assessmentService report (published, or staff preview)
 * @param school  billingService.getLetterhead() result
 */
function renderProgressReport(report, school) {
  return toBuffer(doc => {
    const { left, right } = doc.page.margins;
    const width = doc.page.width - left - right;

    // Letterhead
    doc.fillColor(INK.body).font("Helvetica-Bold").fontSize(16).text(ascii(school?.name || "School"));
    const contact = [school?.address, school?.phone, school?.email].map(s => ascii(s).trim()).filter(Boolean);
    if (contact.length) doc.font("Helvetica").fontSize(8).fillColor(INK.muted).text(contact.join("  -  "));
    doc.moveDown(0.6);
    doc.font("Helvetica-Bold").fontSize(13).fillColor(INK.body).text("Progress Report");
    doc.moveDown(0.4);

    // Who and when
    const facts = [
      ["Child", report.studentName],
      ["Class", [report.className, AGE[report.ageGroup]].filter(Boolean).join("  -  ")],
      ["Term", `${report.termLabel}, ${report.academicYear}  (${prettyDate(report.termStart)} to ${prettyDate(report.termEnd)})`],
    ];
    facts.forEach(([k, v]) => {
      doc.font("Helvetica").fontSize(9).fillColor(INK.muted).text(`${k}: `, { continued: true })
        .font("Helvetica-Bold").fillColor(INK.body).text(ascii(v));
    });
    if (report.status !== "published") {
      doc.moveDown(0.3).font("Helvetica-Bold").fontSize(9).fillColor("#b45309").text("DRAFT - not yet published to parents");
    }
    doc.moveDown(0.6);
    rule(doc);
    doc.moveDown(0.6);

    // One block per learning area
    for (const area of LEARNING_AREAS) {
      const skills = (report.skills || []).filter(s => s.area === area.id);
      const remark = report.areaRemarks?.[area.id];
      if (!skills.length && !remark) continue;
      room(doc, 40 + skills.length * 16);
      const top = doc.y;
      doc.rect(left, top, width, 18).fill(INK.band);
      doc.fillColor(INK.body).font("Helvetica-Bold").fontSize(10).text(ascii(area.label), left + 6, top + 5);
      doc.y = top + 24;
      for (const s of skills) {
        const r = RATING[report.ratings?.[s.id]];
        const y = doc.y;
        doc.font("Helvetica").fontSize(9).fillColor(INK.body).text(ascii(s.label), left + 6, y, { width: width - 130 });
        const after = doc.y;
        doc.font("Helvetica-Bold").fontSize(9).fillColor(r && r.id !== "not_observed" ? INK.body : INK.muted)
          .text(r ? r.label : "-", left + width - 120, y, { width: 114, align: "right" });
        doc.y = Math.max(after, doc.y) + 3;
      }
      if (remark) {
        doc.font("Helvetica-Oblique").fontSize(9).fillColor(INK.muted).text(ascii(remark), left + 6, doc.y + 2, { width: width - 12 });
      }
      doc.x = left;
      doc.moveDown(0.8);
    }

    // Highlights from Child Journey
    if (report.highlights?.length) {
      room(doc, 60);
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK.body).text("Moments from the term", left);
      doc.moveDown(0.3);
      for (const h of report.highlights) {
        room(doc, 30);
        doc.font("Helvetica-Bold").fontSize(8).fillColor(INK.muted).text(prettyDate(h.date), left + 6);
        doc.font("Helvetica").fontSize(9).fillColor(INK.body).text(ascii(h.text), left + 6, doc.y, { width: width - 12 });
        doc.moveDown(0.4);
      }
      doc.moveDown(0.4);
    }

    // Remark for the term
    if (report.overallRemark) {
      room(doc, 70);
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK.body).text("Teacher's remark", left);
      doc.moveDown(0.3);
      doc.font("Helvetica").fontSize(9.5).fillColor(INK.body).text(ascii(report.overallRemark), left, doc.y, { width, lineGap: 2 });
      doc.moveDown(1);
    }

    // Signatures
    room(doc, 60);
    rule(doc);
    doc.moveDown(0.6);
    const y = doc.y;
    doc.font("Helvetica").fontSize(8).fillColor(INK.muted).text("Class teacher", left, y);
    doc.font("Helvetica-Bold").fontSize(9).fillColor(INK.body).text(ascii(report.teacherName || "-"), left, doc.y);
    doc.font("Helvetica").fontSize(8).fillColor(INK.muted).text("Approved by", left + width / 2, y);
    doc.font("Helvetica-Bold").fontSize(9).fillColor(INK.body)
      .text(ascii(report.publishedByName ? `${report.publishedByName}, ${prettyDate(report.publishedAt)}` : "-"), left + width / 2, doc.y);
    doc.x = left;
    doc.moveDown(1.2);

    // Key
    room(doc, 30);
    doc.font("Helvetica").fontSize(7.5).fillColor(INK.muted).text(
      "Beginning: starting to show this skill with help.  Developing: shows it some of the time.  " +
      "Achieved: shows it confidently.  Exceeding: goes beyond what is expected for the age.  " +
      "Not observed yet: no chance to see it this term.", left, doc.y, { width });
  });
}

module.exports = { renderProgressReport, ascii };
