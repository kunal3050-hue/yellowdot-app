/**
 * gateRegisterPdf.js — the gate register log as a PDF to print or file
 * ─────────────────────────────────────────────────────────────────────
 * Renders what gateRegisterReportService returns, so the PDF cannot disagree
 * with the screen or the CSV. Compact A4 portrait, one line per child per day,
 * so a whole school's day fits on one sheet. The shared look (letterhead,
 * counts, footer, signature line) is in registerPdfKit.js.
 *
 * Two shapes, from the same columns:
 *   one child   a row per day, the date first; the child's pickup list below
 *   many        a row per child, class beside the name; a thin date line
 *               above each day when the period covers more than one
 */

const kit = require("./registerPdfKit");
const { INK, prettyDate, shortName, isWeekend, loadLogo } = kit;

const LONG_DAY = 10 * 60;        // minutes: a stay longer than this is marked
const ROW = 13;

const known = s => (s && !/^unknown$/i.test(String(s).trim()) ? String(s).trim() : "");
const withRelation = (name, relation) => {
  const n = known(name);
  if (!n) return "";
  const r = known(relation);
  return r ? `${n} (${r})` : n;
};

/** "13:59" — hours and minutes at school. */
function hours(minutes) {
  if (minutes === null || minutes === undefined) return "";
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

const CLEARED = { "On pickup list": "Pickup list", "Approved by parent": "Parent approved" };

/** Each cell as { text, tone } — tone is "muted", "danger", "late" or the body ink. */
function cellsOf(r) {
  const muted = text => ({ text, tone: "muted" });
  const danger = text => ({ text, tone: "danger" });
  const plain = text => ({ text });

  let brought = plain("");
  if (r.inTime) {
    const person = withRelation(r.broughtBy, r.broughtRelation);
    if (r.inMethod === "Register") brought = muted("Register only");
    else if (r.inMethod === "Badge scan" && !known(r.broughtBy)) brought = muted("Badge scan");
    else if (/^staff$/i.test(r.broughtRelation || "")) brought = muted("Staff check-in");
    else brought = person ? plain(person) : muted("Not recorded");
  }

  let out = plain(r.outTime || (r.inTime ? "" : "-"));
  let collected = plain("");
  if (r.noCheckout) { out = danger("-"); collected = danger("No check-out"); }
  else if (r.outTime) {
    const who = withRelation(r.collectedBy, r.collectedRelation);
    collected = who ? plain(who) : muted("Not recorded");
  }

  const staff = [r.inBy, r.outBy].map(shortName).filter(Boolean).join(" / ");
  const status = r.status === "Absent" ? danger("Absent")
    : r.status === "Late" ? { text: "Late", tone: "late" }
    : r.status === "Not marked" ? muted("Not marked") : plain(r.status);
  const long = (r.minutes || 0) > LONG_DAY;

  return {
    child: plain(r.studentName),
    class: muted(r.class || ""),
    date: plain(prettyDate(r.date, { day: true, year: false })),
    status,
    in: r.inTime ? plain(r.inTime) : muted("-"),
    brought,
    out,
    collected,
    cleared: plain(CLEARED[r.cleared] || r.cleared || ""),
    // A size smaller, so two names fit.
    staff: { text: staff, size: 7 },
    hours: { text: hours(r.minutes), tone: long ? "late" : undefined, align: "right" },
  };
}

// Widths in points; together they fill kit.CONTENT_WIDTH.
const MANY = [
  ["child", "Child", 74], ["class", "Class", 44], ["status", "Status", 34], ["in", "In", 27],
  ["brought", "Brought by", 72], ["out", "Out", 27], ["collected", "Collected by", 74],
  ["cleared", "Cleared as", 64], ["staff", "Staff in / out", 93], ["hours", "Hours", 30],
];
const ONE = [
  ["date", "Date", 56], ["status", "Status", 40], ["in", "In", 28], ["brought", "Brought by", 80],
  ["out", "Out", 28], ["collected", "Collected by", 92], ["cleared", "Cleared as", 70],
  ["staff", "Staff in / out", 113], ["hours", "Hours", 32],
];

/**
 * @param report   gateRegisterReportService.gateRegister() result
 * @param school   billingService.getLetterhead() result
 * @param meta     { generatedBy, generatedAt, classLabel, childLabel, pickupList: ["Kunal (Father)"], logo: Buffer }
 */
function gateRegisterPdf(report, school, meta = {}) {
  return kit.render("Gate register", doc => {
    const oneChild = Boolean(meta.childLabel);
    const columns = oneChild ? ONE : MANY;
    const t = report.totals;
    const bands = !oneChild && report.from !== report.to;

    const ruleY = kit.letterhead(doc, { school, title: "Gate register", when: kit.period(report.from, report.to), logo: meta.logo });
    doc.y = kit.strip(doc, ruleY + 8, {
      who: oneChild ? meta.childLabel : (meta.classLabel || "All classes"),
      sub: oneChild ? (report.rows[0]?.class || "") : `${t.children} ${t.children === 1 ? "child" : "children"}`,
      counts: oneChild
        ? [["Days", t.checkIns], ["Checked out", t.checkOuts], ["Late", t.late, "late"], ["Parent-approved", t.parentApproved], ["No check-out", t.noCheckout, "danger"]]
        : [["Checked in", t.checkIns], ["Checked out", t.checkOuts], ["Late", t.late, "late"], ["Absent", t.absent], ["No check-out", t.noCheckout, "danger"]],
    });

    const heading = () => kit.headingRow(doc, columns, { row: ROW, right: ["hours"] });
    const count = day => { const n = report.rows.filter(r => r.date === day).length; return `${n} ${n === 1 ? "child" : "children"}`; };
    let day = "";
    const newPage = () => {
      doc.addPage();
      doc.y = doc.page.margins.top;
      heading();
      if (bands && day) kit.dayBand(doc, day, "continued", { row: ROW });
    };

    if (!report.rows.length) {
      doc.font("Helvetica-Oblique").fontSize(9).fillColor(INK.muted).text("No one came through the gate in this period.", kit.frame(doc).left, doc.y + 4);
    } else {
      heading();
      for (const r of report.rows) {
        if (bands && r.date !== day) {
          if (doc.y + ROW * 2 > kit.frame(doc).bottom) { day = ""; newPage(); }
          day = r.date;
          kit.dayBand(doc, day, count(day), { row: ROW });
        }
        if (doc.y + ROW > kit.frame(doc).bottom) newPage();
        const flag = r.noCheckout ? INK.bar
          : ((r.minutes || 0) > LONG_DAY || (oneChild && isWeekend(r.date))) ? INK.accent : null;
        kit.cellRow(doc, columns, cellsOf(r), { row: ROW, flag });
        kit.rule(doc);
      }
    }

    const notes = [];
    if (oneChild && meta.pickupList?.length) notes.push(`On the pickup list: ${meta.pickupList.join(", ")}.`);
    if (report.rows.some(r => r.inMethod === "Register" && r.inTime)) notes.push("Register only = marked present in the register, never scanned at the gate.");
    if (notes.length) kit.note(doc, notes.join("   "), newPage);

    kit.finish(doc, {
      legend: [[INK.bar, "No check-out"], [INK.accent, oneChild ? "Weekend or over 10 hours" : "Over 10 hours"]],
      generatedBy: meta.generatedBy, generatedAt: meta.generatedAt,
    });
  });
}

module.exports = { gateRegisterPdf, loadLogo, cellsOf, shortName, MANY, ONE };
