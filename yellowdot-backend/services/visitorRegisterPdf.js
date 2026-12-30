/**
 * visitorRegisterPdf.js — the visitor register as a PDF to print or file
 * ─────────────────────────────────────────────────────────────────────
 * Renders what visitorReportService returns, in the look the owner approved
 * (registerPdfKit.js): A4 portrait, one line per visit, a thin date line above
 * each day when the period covers more than one, and the host's remarks on a
 * small grey line under the visit they belong to.
 *
 * Marks: red bar = never signed out; amber bar = remarks still pending; grey
 * text = a booking nobody came for, or a cancelled visit.
 */

const kit = require("./registerPdfKit");
const { INK, ascii, shortName } = kit;

const ROW = 13;

// Widths in points; together they fill kit.CONTENT_WIDTH.
const COLUMNS = [
  ["in", "In", 27], ["out", "Out", 27], ["visitor", "Visitor", 80], ["type", "Type", 72],
  ["purpose", "Purpose", 78], ["host", "To see", 50], ["party", "Ppl", 20], ["badge", "Badge", 30],
  ["phone", "Phone", 56], ["desk", "Desk in / out", 99],
];

/** Each cell as { text, tone, ... } for kit.cellRow. */
function cellsOf(r) {
  const greyed = r.outcome === "Did not come" || r.outcome === "Cancelled" || r.outcome === "Expected";
  const base = greyed ? "muted" : undefined;
  const cell = (text, extra = {}) => ({ text: text || "", tone: base, ...extra });

  let out = cell(r.outTime);
  if (r.neverSignedOut) out = { text: "-", tone: "danger" };
  else if (r.outcome === "On site") out = { text: "On site", tone: "late" };
  else if (greyed) out = cell("-");

  let purpose = cell(r.purpose);
  let desk = cell([r.inBy, r.outBy].map(shortName).filter(Boolean).join(" / "), { size: 7 });
  if (r.outcome === "Did not come") {
    purpose = cell(r.expectedTime ? `Booked ${r.expectedTime}, did not come` : "Booked, did not come");
    desk = cell(r.bookedBy ? `Booked by ${shortName(r.bookedBy)}` : "", { size: 7 });
  } else if (r.outcome === "Expected") {
    purpose = cell(`Expected${r.expectedTime ? ` ${r.expectedTime}` : ""} · ${r.purpose}`);
    desk = cell(r.bookedBy ? `Booked by ${shortName(r.bookedBy)}` : "", { size: 7 });
  } else if (r.outcome === "Cancelled") {
    purpose = cell(`Cancelled · ${r.purpose}`);
    desk = cell(r.cancelledBy ? `Cancelled by ${shortName(r.cancelledBy)}` : "", { size: 7 });
  }

  return {
    in: cell(r.inTime || "-"),
    out,
    visitor: cell(r.name, { suffix: r.company, strike: r.outcome === "Cancelled" }),
    type: cell(r.type),
    purpose,
    host: cell(r.hostName ? shortName(r.hostName) : "-"),
    party: cell(String(r.partySize || 1)),
    badge: cell(r.badgeNumber),
    phone: cell(r.phone),
    desk,
  };
}

/**
 * @param report   visitorReportService.visitorRegister() result
 * @param school   billingService.getLetterhead() result
 * @param meta     { generatedBy, generatedAt, typeLabel, logo: Buffer }
 */
function visitorRegisterPdf(report, school, meta = {}) {
  return kit.render("Visitor register", doc => {
    const t = report.totals;
    const bands = report.from !== report.to;

    const ruleY = kit.letterhead(doc, { school, title: "Visitor register", when: kit.period(report.from, report.to), logo: meta.logo });
    doc.y = kit.strip(doc, ruleY + 8, {
      who: meta.typeLabel || "All visitors",
      sub: t.onSite ? `${t.onSite} on site now` : "",
      counts: [["Visits", t.visits], ["People", t.people], ["Did not come", t.didNotCome],
        ["Remarks pending", t.remarksPending, "late"], ["Never signed out", t.neverSignedOut, "danger"]],
    });

    const heading = () => kit.headingRow(doc, COLUMNS, { row: ROW });
    const label = day => {
      const n = report.rows.filter(r => r.date === day && r.came).length;
      return n ? `${n} ${n === 1 ? "visit" : "visits"}` : "no visits";
    };
    let day = "";
    const newPage = () => {
      doc.addPage();
      doc.y = doc.page.margins.top;
      heading();
      if (bands && day) kit.dayBand(doc, day, "continued", { row: ROW });
    };

    const remarkIndent = COLUMNS[0][2];
    const remarkWidth = kit.CONTENT_WIDTH - remarkIndent - kit.PAD * 2;
    const remarkText = r => ascii(`Remarks${r.remarksBy ? ` (${shortName(r.remarksBy)})` : ""}: ${r.remarks}`);

    if (!report.rows.length) {
      doc.font("Helvetica-Oblique").fontSize(9).fillColor(INK.muted).text("No visitors in this period.", kit.frame(doc).left, doc.y + 4);
    } else {
      heading();
      for (const r of report.rows) {
        if (bands && r.date !== day) {
          if (doc.y + ROW * 2 > kit.frame(doc).bottom) { day = ""; newPage(); }
          day = r.date;
          kit.dayBand(doc, day, label(day), { row: ROW });
        }
        doc.font("Helvetica").fontSize(6.8);
        const remarkH = r.remarks ? doc.heightOfString(remarkText(r), { width: remarkWidth }) + 4 : 0;
        if (doc.y + ROW + remarkH > kit.frame(doc).bottom) newPage();

        const top = doc.y;
        const flag = r.neverSignedOut ? INK.bar : r.remarksPending ? INK.accent : null;
        kit.cellRow(doc, COLUMNS, cellsOf(r), { row: ROW, flag });
        if (r.remarks) {
          const { left } = kit.frame(doc);
          doc.font("Helvetica").fontSize(6.8).fillColor(INK.muted)
            .text(remarkText(r), left + remarkIndent + kit.PAD, doc.y, { width: remarkWidth });
          doc.y = top + ROW + remarkH;
        }
        kit.rule(doc);
      }
    }

    const notes = [];
    if (report.rows.some(r => r.remarks)) notes.push("Remarks are written by the person visited, after the visitor leaves.");
    if (report.rows.length) notes.push("Ppl = people in the party, including the visitor.");
    if (notes.length) kit.note(doc, notes.join(" "), newPage);

    kit.finish(doc, {
      legend: [[INK.bar, "Never signed out"], [INK.accent, "Remarks still pending"], [null, "Grey = did not come or cancelled"]],
      generatedBy: meta.generatedBy, generatedAt: meta.generatedAt,
    });
  });
}

module.exports = { visitorRegisterPdf, cellsOf, COLUMNS };
