/**
 * reportCenterService.js — Report Center (desktop only) · the numbers
 * ─────────────────────────────────────────────────────────────────────
 * One place for the school's reports, read-only. Nothing here owns data or
 * writes a collection: every figure is computed from the modules that keep
 * it, through their own services, so a report can never disagree with the
 * page it summarises.
 *
 *   attendance — student attendance by child, class and day     (attendance)
 *   fees       — this month's billing, dues by child and class  (billingService)
 *   staff      — staff attendance for a month, leave for a year (staffAttendance/leaveService)
 *   admissions — enquiry funnel for a period, enrolment by class (enquiryService, students)
 *   checklists — staff checklist completion by checklist and person (staffChecklistService)
 *   vaccination — overdue doses, parent reports to verify, growth flags (vaccinationService)
 *
 * Who may see which section is decided in the route, not here.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const billing = require("./billingService");
const schoolRules = require("./schoolRulesService");
const enquiries = require("./enquiryService");
const staffAttendance = require("./staffAttendanceService");
const leave = require("./leaveService");
const checklistSvc = require("./staffChecklistService");
const vaccinationSvc = require("./vaccinationService");

class ReportError extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** A range longer than this is a year-end export, not a screen: one query per day. */
const MAX_DAYS = 92;

const isRealDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ""));

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** { from, to } checked, defaulting to this month so far. */
function resolveRange({ from, to } = {}, today = schoolToday()) {
  const start = isRealDate(from) ? from : `${today.slice(0, 7)}-01`;
  const end = isRealDate(to) ? to : today;
  if (start > end) throw new ReportError("The start date is after the end date.", 400, "BAD_RANGE");
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    days.push(d);
    if (days.length > MAX_DAYS) {
      throw new ReportError(`Pick a range of ${MAX_DAYS} days or fewer.`, 400, "RANGE_TOO_LONG");
    }
  }
  return { from: start, to: end, days };
}

const rate = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const byName = (a, b) => String(a || "").localeCompare(String(b || ""));
const isActive = d => String(d.status || "Active").toLowerCase() === "active";

async function studentsOf(schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs.map(doc => {
    const d = doc.data();
    return {
      studentId: d.studentId || doc.id,
      studentName: d.studentName || d.Student_Name || "",
      class: d.class || d.Class || "",
      centerId: d.centerId || "",
      active: isActive(d),
      admissionDate: d.admissionDate || "",
      createdAt: d.createdAt || "",
    };
  });
}

// ── Student attendance ──────────────────────────────────────────────────────

/**
 * Attendance from `from` to `to`. A child counts as attended when marked
 * Present or Late. A day the school marked nobody is not a school day, so it
 * lowers no one's rate. Active children never marked in the range are listed
 * with zero marks rather than left out, which is the row a principal wants.
 */
async function studentAttendance(schoolId, { from, to, class: cls, centerId } = {}) {
  const range = resolveRange({ from, to });
  const { minAttendance } = await schoolRules.getAttendanceRules(schoolId);
  // Two equality filters per query: served without a composite index.
  const [snaps, roster] = await Promise.all([
    Promise.all(range.days.map(day =>
      db.collection("attendance").where("schoolId", "==", schoolId).where("date", "==", day).get())),
    studentsOf(schoolId),
  ]);

  let records = snaps.flatMap(s => s.docs.map(doc => {
    const d = doc.data();
    return {
      date: d.date || "", studentId: d.studentId || "", studentName: d.studentName || "",
      class: d.class || "", centerId: d.centerId || d.center || "", status: d.status || "Absent",
    };
  }));
  if (centerId) records = records.filter(r => r.centerId === centerId);
  if (cls) records = records.filter(r => r.class === cls);

  const blank = s => ({
    studentId: s.studentId, studentName: s.studentName, class: s.class,
    marked: 0, present: 0, late: 0, absent: 0, rate: 0,
  });
  const students = new Map();
  roster
    .filter(s => s.active && (!cls || s.class === cls) && (!centerId || !s.centerId || s.centerId === centerId))
    .forEach(s => students.set(s.studentId, blank(s)));

  const days = new Map();
  for (const r of records) {
    if (!students.has(r.studentId)) students.set(r.studentId, blank(r));
    const row = students.get(r.studentId);
    const day = days.get(r.date) || { date: r.date, marked: 0, present: 0, late: 0, absent: 0 };
    row.marked++; day.marked++;
    if (r.status === "Present") { row.present++; day.present++; }
    else if (r.status === "Late") { row.late++; day.late++; }
    else { row.absent++; day.absent++; }
    days.set(r.date, day);
  }

  const byStudent = [...students.values()]
    .map(s => ({ ...s, rate: rate(s.present + s.late, s.marked) }))
    .sort((a, b) => byName(a.class, b.class) || byName(a.studentName, b.studentName));

  const classes = new Map();
  for (const s of byStudent) {
    const key = s.class || "No class";
    const c = classes.get(key) || { class: key, students: 0, marked: 0, present: 0, late: 0, absent: 0, rate: 0 };
    c.students++; c.marked += s.marked; c.present += s.present; c.late += s.late; c.absent += s.absent;
    classes.set(key, c);
  }
  const byClass = [...classes.values()]
    .map(c => ({ ...c, rate: rate(c.present + c.late, c.marked) }))
    .sort((a, b) => byName(a.class, b.class));

  const byDay = [...days.values()]
    .map(d => ({ ...d, rate: rate(d.present + d.late, d.marked) }))
    .sort((a, b) => byName(a.date, b.date));

  const marked = records.length;
  const present = records.filter(r => r.status === "Present").length;
  const late = records.filter(r => r.status === "Late").length;
  return {
    from: range.from, to: range.to,
    classes: [...new Set(roster.filter(s => s.active).map(s => s.class).filter(Boolean))].sort(byName),
    totals: {
      schoolDays: byDay.length,
      students: byStudent.length,
      marked, present, late,
      absent: marked - present - late,
      rate: rate(present + late, marked),
      // Children below the school's minimum (Settings > Attendance Rules) over
      // the range: the list a principal phones about.
      minAttendance,
      belowMinimum: byStudent.filter(s => s.marked > 0 && s.rate < minAttendance).length,
    },
    byClass, byStudent, byDay,
  };
}

// ── Fees ────────────────────────────────────────────────────────────────────

/** The month's billing and what is owed today, by child and by class. */
async function fees(schoolId, { period } = {}) {
  if (period && !isMonth(period)) throw new ReportError("Pick a month as YYYY-MM.", 400, "BAD_PERIOD");
  const [summary, owed] = await Promise.all([
    billing.getSummary({ schoolId, period }),
    billing.getOutstanding({ schoolId }),
  ]);

  const classes = new Map();
  for (const s of owed.students) {
    if (!s.invoiceCount) continue;
    const key = s.class || "No class";
    const c = classes.get(key) || { class: key, students: 0, billed: 0, paid: 0, balance: 0, overdueAmount: 0 };
    c.students++;
    // Whole paise, as billingMoney does, so a class total never drifts.
    c.billed += Math.round(s.billed * 100);
    c.paid += Math.round(s.paid * 100);
    c.balance += Math.round(s.balance * 100);
    c.overdueAmount += Math.round(s.overdueAmount * 100);
    classes.set(key, c);
  }
  const byClass = [...classes.values()]
    .map(c => ({
      ...c,
      billed: c.billed / 100, paid: c.paid / 100, balance: c.balance / 100, overdueAmount: c.overdueAmount / 100,
      collectionRate: rate(c.paid, c.billed),
    }))
    .sort((a, b) => byName(a.class, b.class));

  const dues = owed.students
    .filter(s => s.balance > 0)
    .map(s => ({
      studentId: s.studentId, studentName: s.studentName, class: s.class,
      billed: s.billed, paid: s.paid, balance: s.balance,
      overdueAmount: s.overdueAmount, oldestDueDate: s.oldestDueDate, aging: s.aging, status: s.status,
    }));

  return {
    period: summary.period,
    asOf: owed.asOf,
    month: {
      billed: summary.billedThisMonth,
      collected: summary.collectedThisMonth,
      collectedToday: summary.collectedToday,
      invoices: summary.invoicesThisMonth,
      payments: summary.paymentsThisMonth,
      collectionRate: summary.collectionRate,
    },
    totals: owed.totals,
    aging: summary.aging,
    byClass, dues,
  };
}

// ── Staff ───────────────────────────────────────────────────────────────────

/**
 * Staff attendance for a month and approved leave for that month's year.
 * `parts` says which halves the caller may see (decided in the route).
 */
async function staff(schoolId, { month, centerId, parts = { attendance: true, leave: true } } = {}) {
  if (month && !isMonth(month)) throw new ReportError("Pick a month as YYYY-MM.", 400, "BAD_PERIOD");
  const m = month || schoolToday().slice(0, 7);
  const [year, mon] = m.split("-").map(Number);
  const [att, lv] = await Promise.all([
    parts.attendance ? staffAttendance.monthlyReport({ schoolId, centerId, year, month: mon }) : null,
    parts.leave ? leave.leaveReport({ schoolId, centerId, year }) : null,
  ]);

  const attendance = att && {
    rows: att.staffRows.map(r => ({ ...r, hoursWorked: Math.round((r.hoursWorked || 0) * 10) / 10 })),
    totals: att.staffRows.reduce((t, r) => ({
      staff: t.staff + 1,
      present: t.present + r.present,
      absent: t.absent + r.absent,
      halfDay: t.halfDay + r.halfDay,
      leave: t.leave + r.leave,
      lateMinutes: t.lateMinutes + (r.lateMinutes || 0),
    }), { staff: 0, present: 0, absent: 0, halfDay: 0, leave: 0, lateMinutes: 0 }),
  };
  const leaveOut = lv && {
    year: lv.year,
    requests: lv.totalRequests,
    daysTaken: lv.rows.reduce((t, r) => t + (r.totalDays || 0), 0),
    rows: lv.rows.map(r => ({
      staffId: r.staffId, displayName: r.displayName, employeeCode: r.employeeCode,
      departmentName: r.departmentName, totalDays: r.totalDays, byType: r.byType,
    })),
  };
  return { month: m, attendance, leave: leaveOut };
}

// ── Admissions & enrolment ──────────────────────────────────────────────────

const labelled = (list, counts = {}) => list.map(({ id, label }) => ({ id, label, value: counts[id] || 0 }));

/** The enquiry funnel for a period, and who is enrolled today, by class. */
async function admissions(schoolId, { from, to } = {}) {
  const range = { from: isRealDate(from) ? from : undefined, to: isRealDate(to) ? to : undefined };
  let funnel;
  try {
    funnel = await enquiries.summary(schoolId, range);
  } catch (err) {
    if (err instanceof enquiries.EnquiryError) throw new ReportError(err.message, err.status, err.code);
    throw err;
  }
  const roster = await studentsOf(schoolId);
  const day = s => String(s || "").slice(0, 10);
  const joinedIn = s => {
    const d = day(s.admissionDate) || day(s.createdAt);
    return d >= funnel.from && d <= funnel.to;
  };

  const classes = new Map();
  for (const s of roster.filter(r => r.active)) {
    const key = s.class || "No class";
    const c = classes.get(key) || { class: key, enrolled: 0, joined: 0 };
    c.enrolled++;
    if (joinedIn(s)) c.joined++;
    classes.set(key, c);
  }
  const enrolment = [...classes.values()].sort((a, b) => byName(a.class, b.class));

  return {
    from: funnel.from, to: funnel.to,
    funnel: {
      received: funnel.received, admitted: funnel.admitted, lost: funnel.lost, open: funnel.open,
      conversion: funnel.conversion, admittedInPeriod: funnel.admittedInPeriod,
      followUpsDue: funnel.followUpsDue,
    },
    // Labelled rows, in the module's own order, so the page needs no copy of them.
    reached: labelled(enquiries.STAGES.filter(s => s.id in (funnel.reached || {})), funnel.reached),
    bySource: labelled(enquiries.SOURCES, funnel.bySource),
    lostReasons: labelled(enquiries.LOST_REASONS, funnel.lostReasons),
    openByStage: labelled(enquiries.STAGES.filter(s => enquiries.OPEN_STAGES.includes(s.id)), funnel.openByStage),
    enrolment,
    totals: {
      enrolled: enrolment.reduce((t, c) => t + c.enrolled, 0),
      joined: enrolment.reduce((t, c) => t + c.joined, 0),
      left: roster.filter(r => !r.active).length,
    },
  };
}

// ── Staff checklists ────────────────────────────────────────────────────────

const STATE_LABEL = { done: "Done", late: "Done late", open: "Open", overdue: "Overdue", missed: "Missed" };

/** Completion over a range; the same numbers as the Checklists page's History tab. */
async function checklists(schoolId, { from, to } = {}) {
  const { from: start, to: end } = resolveRange({ from, to });
  let c;
  try { c = await checklistSvc.compliance(schoolId, { from: start, to: end }); }
  catch (e) {
    if (e && e.name === "ChecklistError") throw new ReportError(e.message, e.status, e.code);
    throw e;
  }
  const kindLabel = Object.fromEntries(checklistSvc.KINDS.map(k => [k.id, k.label]));
  return {
    from: c.from, to: c.to, totals: c.totals,
    byChecklist: c.byChecklist.map(r => ({ ...r, kindLabel: kindLabel[r.kind] || r.kind })),
    byPerson: c.byPerson,
    runs: c.runs.map(r => ({
      dueDate: r.dueDate, dueTime: r.dueTime, title: r.title, kindLabel: kindLabel[r.kind] || r.kind,
      people: r.subject ? `${r.assigneeNames.join(", ")} (for ${r.subject.name})` : r.assigneeNames.join(", "),
      className: r.className, done: r.doneCount, total: r.total, state: STATE_LABEL[r.state] || r.state,
      completedAt: r.completedAt,
    })),
  };
}

// ── Vaccination & growth ────────────────────────────────────────────────────

/** As of today: every overdue dose, parent reports to check, and children outside the WHO 3rd–97th weight. */
async function vaccination(schoolId) {
  const [kids, pending] = await Promise.all([vaccinationSvc.overview(schoolId), vaccinationSvc.pendingReports(schoolId)]);
  const classOf = Object.fromEntries(kids.map(k => [k.studentId, k.className]));
  const overdue = [];
  for (const k of kids) for (const d of k.overdue) {
    overdue.push({ child: k.studentName, className: k.className, vaccine: d.name, dueDate: d.dueDate });
  }
  overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.child.localeCompare(b.child));
  const flags = kids.filter(k => k.lastGrowth && k.lastGrowth.flag).map(k => ({
    child: k.studentName, className: k.className, date: k.lastGrowth.date,
    heightCm: k.lastGrowth.heightCm ?? "", weightKg: k.lastGrowth.weightKg ?? "",
    weightPercentile: k.lastGrowth.weightPercentile, flag: k.lastGrowth.flag === "low" ? "Below 3rd" : "Above 97th",
  }));
  const measured = kids.filter(k => k.lastGrowth).length;
  return {
    totals: {
      children: kids.length,
      childrenOverdue: kids.filter(k => k.overdue.length).length,
      noCard: kids.filter(k => !k.cardEntered).length,
      overdueDoses: overdue.length,
      toVerify: pending.length,
      measured, flagged: flags.length,
    },
    overdue,
    toVerify: pending.map(r => ({ child: r.studentName, className: classOf[r.studentId] || "", vaccine: r.name, givenOn: r.givenOn, reportedAt: r.reportedAt, reportedBy: r.reportedByName, photo: r.hasPhoto ? "Yes" : "No" })),
    flags,
  };
}

// ── CSV ─────────────────────────────────────────────────────────────────────

/**
 * The tables each section can download, and their columns.
 * [key, heading]: rows are read by key, so the CSV is exactly what the
 * screen's table shows.
 */
const TABLES = {
  attendance: {
    students: { pick: r => r.byStudent, cols: [["studentName", "Child"], ["class", "Class"], ["marked", "Days marked"], ["present", "Present"], ["late", "Late"], ["absent", "Absent"], ["rate", "Attendance %"]] },
    classes:  { pick: r => r.byClass,   cols: [["class", "Class"], ["students", "Children"], ["marked", "Marks"], ["present", "Present"], ["late", "Late"], ["absent", "Absent"], ["rate", "Attendance %"]] },
    days:     { pick: r => r.byDay,     cols: [["date", "Date"], ["marked", "Marked"], ["present", "Present"], ["late", "Late"], ["absent", "Absent"], ["rate", "Attendance %"]] },
  },
  fees: {
    dues:    { pick: r => r.dues,    cols: [["studentName", "Child"], ["class", "Class"], ["billed", "Billed"], ["paid", "Paid"], ["balance", "Balance"], ["overdueAmount", "Overdue"], ["oldestDueDate", "Oldest due"], ["aging", "Days overdue"], ["status", "Status"]] },
    classes: { pick: r => r.byClass, cols: [["class", "Class"], ["students", "Children billed"], ["billed", "Billed"], ["paid", "Paid"], ["balance", "Balance"], ["overdueAmount", "Overdue"], ["collectionRate", "Collected %"]] },
  },
  staff: {
    attendance: { pick: r => r.attendance?.rows, cols: [["displayName", "Name"], ["employeeCode", "Code"], ["departmentName", "Department"], ["present", "Present"], ["absent", "Absent"], ["halfDay", "Half days"], ["leave", "Leave"], ["lateMinutes", "Late (min)"], ["overtimeMinutes", "Overtime (min)"], ["hoursWorked", "Hours"]] },
    leave:      { pick: r => r.leave?.rows,      cols: [["displayName", "Name"], ["employeeCode", "Code"], ["departmentName", "Department"], ["totalDays", "Days taken"]] },
  },
  admissions: {
    enrolment: { pick: r => r.enrolment, cols: [["class", "Class"], ["enrolled", "Enrolled"], ["joined", "Joined in period"]] },
    sources:   { pick: r => r.bySource,  cols: [["label", "Source"], ["value", "Enquiries"]] },
  },
  vaccination: {
    overdue:  { pick: r => r.overdue,  cols: [["child", "Child"], ["className", "Class"], ["vaccine", "Vaccine"], ["dueDate", "Due date"]] },
    toVerify: { pick: r => r.toVerify, cols: [["child", "Child"], ["className", "Class"], ["vaccine", "Vaccine"], ["givenOn", "Given on"], ["reportedBy", "Reported by"], ["reportedAt", "Reported at"], ["photo", "Card photo"]] },
    flags:    { pick: r => r.flags,    cols: [["child", "Child"], ["className", "Class"], ["date", "Measured on"], ["heightCm", "Height (cm)"], ["weightKg", "Weight (kg)"], ["weightPercentile", "Weight percentile (WHO)"], ["flag", "Flag"]] },
  },
  checklists: {
    checklists: { pick: r => r.byChecklist, cols: [["title", "Checklist"], ["kindLabel", "Kind"], ["total", "Runs"], ["done", "On time"], ["late", "Late"], ["overdue", "Overdue"], ["missed", "Missed"], ["open", "Not due yet"], ["rate", "Completed %"], ["onTimeRate", "On time %"]] },
    people:     { pick: r => r.byPerson,    cols: [["name", "Name"], ["total", "Runs"], ["done", "On time"], ["late", "Late"], ["overdue", "Overdue"], ["missed", "Missed"], ["open", "Not due yet"], ["rate", "Completed %"], ["onTimeRate", "On time %"]] },
    runs:       { pick: r => r.runs,        cols: [["dueDate", "Due date"], ["dueTime", "Due by"], ["title", "Checklist"], ["kindLabel", "Kind"], ["people", "Assigned to"], ["className", "Class"], ["done", "Items done"], ["total", "Items"], ["state", "Status"], ["completedAt", "Completed at"]] },
  },
  // Built by tallyExportService; the same vouchers as the Tally XML.
  tally: {
    entries:  { pick: r => r.entries,  cols: [["date", "Date"], ["voucherType", "Voucher type"], ["voucherNumber", "Voucher no."], ["ledger", "Ledger"], ["debit", "Debit"], ["credit", "Credit"], ["narration", "Narration"], ["reference", "Reference"]] },
    vouchers: { pick: r => r.vouchers, cols: [["date", "Date"], ["type", "Voucher type"], ["number", "Voucher no."], ["party", "Party"], ["amount", "Amount"], ["reference", "Reference"], ["narration", "Narration"]] },
  },
};

/** A spreadsheet opening this file must never run a cell as a formula. */
function cell(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows, cols) {
  const lines = [cols.map(([, h]) => cell(h)).join(",")];
  for (const r of rows || []) lines.push(cols.map(([k]) => cell(r[k])).join(","));
  // BOM: Excel otherwise reads ₹ and Devanagari names as mojibake.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

module.exports = {
  ReportError, MAX_DAYS, TABLES,
  resolveRange, toCsv,
  studentAttendance, fees, staff, admissions, checklists, vaccination,
};
