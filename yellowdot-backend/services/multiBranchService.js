/**
 * multiBranchService.js — Multi-branch dashboard · one row of figures per centre
 * ─────────────────────────────────────────────────────────────────────────────
 * Read-only. Every figure comes from the service that owns it — the same ones
 * Report Center and Expense & Profit use — called once per school, so a
 * centre's column always agrees with that centre's own pages:
 *
 *   enrolment   active children, batch capacity, occupancy, joined this month
 *   attendance  today (current month only) and the month's rate
 *   fees        the month's billing, outstanding and overdue today
 *   profit      fee income − approved expenses − payroll (profitService)
 *   admissions  the month's enquiry funnel
 *   staff       present today, checklist completion, open incidents
 *
 * Which schools a caller may see is decided by centreGroupService.schoolsFor;
 * this file is handed the list and trusts it. One centre failing (a section
 * throws) never blanks the others: that section reads `null` for that centre
 * and its name is listed in `errors`.
 */

const { schoolToday } = require("../utils/schoolDate");
const reports = require("./reportCenterService");
const profit = require("./profitService");
const batches = require("./batchService");
const staffAttendance = require("./staffAttendanceService");
const checklists = require("./staffChecklistService");
const incidents = require("./incidentService");
const tenants = require("./tenantService");
const { periodEnd } = require("./billingMoney");

class MultiBranchError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "MultiBranchError";
    this.status = status;
    this.code = code;
  }
}

const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ""));
const rate = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
const OPEN_INCIDENT = new Set(["open", "under_review"]);

/** The month's date range: to today for the current month, the whole month before it. */
function monthRange(month, today = schoolToday()) {
  const current = today.slice(0, 7);
  const m = month || current;
  if (!isMonth(m)) throw new MultiBranchError("Pick a month as YYYY-MM.", 400, "BAD_PERIOD");
  if (m > current) throw new MultiBranchError("That month has not started yet.", 400, "FUTURE_MONTH");
  return { month: m, from: `${m}-01`, to: m === current ? today : periodEnd(m), isCurrent: m === current };
}

/** Run one section; a failure becomes null plus a note, never a thrown request. */
async function section(name, errors, fn) {
  try { return await fn(); }
  catch (e) {
    errors.push(name);
    console.warn(`[multi-branch] ${name} failed: ${e?.message}`);
    return null;
  }
}

async function nameOf(schoolId) {
  try {
    const t = await tenants.getById(schoolId);
    return { name: (t && (t.schoolName || t.name)) || schoolId, status: (t && t.status) || "" };
  } catch {
    return { name: schoolId, status: "" };
  }
}

/** One centre's figures for `range`. */
async function centre(schoolId, range) {
  const errors = [];
  const run = (name, fn) => section(name, errors, fn);

  const [who, enrolment, attendance, fees, money, staff] = await Promise.all([
    nameOf(schoolId),

    run("enrolment", async () => {
      const [adm, list] = await Promise.all([
        reports.admissions(schoolId, { from: range.from, to: range.to }),
        batches.list(schoolId),
      ]);
      const capacity = list.filter(b => b.status !== "Inactive").reduce((t, b) => t + (b.capacity || 0), 0);
      return {
        active: adm.totals.enrolled,
        joined: adm.totals.joined,
        capacity: capacity || null,
        occupancy: capacity ? rate(adm.totals.enrolled, capacity) : null,
        _funnel: adm.funnel,
      };
    }),

    run("attendance", async () => {
      const [month, today] = await Promise.all([
        reports.studentAttendance(schoolId, { from: range.from, to: range.to }),
        range.isCurrent ? reports.studentAttendance(schoolId, { from: range.to, to: range.to }) : null,
      ]);
      return {
        monthRate: month.totals.marked ? month.totals.rate : null,
        schoolDays: month.totals.schoolDays,
        belowMinimum: month.totals.belowMinimum,
        minAttendance: month.totals.minAttendance,
        today: today && {
          marked: today.totals.marked,
          attended: today.totals.present + today.totals.late,
          rate: today.totals.marked ? today.totals.rate : null,
        },
      };
    }),

    run("fees", async () => {
      const f = await reports.fees(schoolId, { period: range.month });
      return {
        billed: f.month.billed,
        collected: f.month.collected,
        collectionRate: f.month.collectionRate,
        outstanding: f.totals.outstanding,
        overdueAmount: f.totals.overdueAmount,
        overdueCount: f.totals.overdueCount,
      };
    }),

    run("profit", async () => {
      const p = await profit.month(schoolId, range.month);
      return { income: p.income, expenses: p.expenses, payroll: p.payroll, profit: p.profit, margin: p.margin };
    }),

    run("staff", async () => {
      const [today, comp, open] = await Promise.all([
        range.isCurrent ? staffAttendance.todaySnapshot({ schoolId }) : null,
        checklists.compliance(schoolId, { from: range.from, to: range.to }),
        incidents.getIncidents({ schoolId }),
      ]);
      return {
        onRoll: today ? today.total : null,
        presentToday: today ? today.present + today.halfDay : null,
        onLeaveToday: today ? today.leave : null,
        checklistRate: comp.totals.total - comp.totals.open > 0 ? comp.totals.rate : null,
        checklistsOverdue: comp.totals.overdue,
        checklistsMissed: comp.totals.missed,
        openIncidents: open.filter(i => OPEN_INCIDENT.has(i.status || "open")).length,
      };
    }),
  ]);

  // Admissions reuses the funnel the enrolment section already fetched.
  let admissionsOut = null;
  if (enrolment && enrolment._funnel) {
    const f = enrolment._funnel;
    admissionsOut = {
      received: f.received, admitted: f.admittedInPeriod ?? f.admitted, open: f.open,
      lost: f.lost, conversion: f.conversion, followUpsDue: f.followUpsDue,
    };
    delete enrolment._funnel;
  } else if (errors.includes("enrolment")) {
    errors.push("admissions");
  }

  return {
    schoolId, name: who.name, status: who.status,
    enrolment, attendance, fees, profit: money, admissions: admissionsOut, staff, errors,
  };
}

const sum = (rows, pick) => {
  const vals = rows.map(pick).filter(v => typeof v === "number");
  return vals.length ? vals.reduce((t, v) => t + v, 0) : null;
};
const paise = (rows, pick) => {
  const vals = rows.map(pick).filter(v => typeof v === "number");
  return vals.length ? vals.reduce((t, v) => t + Math.round(v * 100), 0) / 100 : null;
};

/** Totals across centres. Pure, so it is tested without Firestore. */
function totalsOf(centres) {
  const enrolled = sum(centres, c => c.enrolment?.active);
  const capacity = sum(centres, c => c.enrolment?.capacity);
  // Occupancy only over centres that have set a capacity: a centre with no
  // batches would otherwise add children with no places and pass 100%.
  const placed = sum(centres, c => (c.enrolment?.capacity ? c.enrolment.active : null));
  const billed = paise(centres, c => c.fees?.billed);
  const collected = paise(centres, c => c.fees?.collected);
  const income = paise(centres, c => c.profit?.income);
  const profitTotal = paise(centres, c => c.profit?.profit);
  const marked = sum(centres, c => c.attendance?.today?.marked);
  const attended = sum(centres, c => c.attendance?.today?.attended);
  const received = sum(centres, c => c.admissions?.received);
  const admitted = sum(centres, c => c.admissions?.admitted);
  return {
    centres: centres.length,
    enrolled, joined: sum(centres, c => c.enrolment?.joined), capacity,
    occupancy: capacity ? rate(placed || 0, capacity) : null,
    todayMarked: marked, todayAttended: attended, todayRate: marked ? rate(attended || 0, marked) : null,
    billed, collected, collectionRate: billed ? rate(collected || 0, billed) : null,
    outstanding: paise(centres, c => c.fees?.outstanding),
    overdueAmount: paise(centres, c => c.fees?.overdueAmount),
    income,
    expenses: paise(centres, c => c.profit?.expenses),
    payroll: paise(centres, c => c.profit?.payroll),
    profit: profitTotal,
    margin: income ? rate(profitTotal || 0, income) : null,
    enquiries: received, admitted,
    conversion: received ? rate(admitted || 0, received) : null,
    followUpsDue: sum(centres, c => c.admissions?.followUpsDue),
    staffOnRoll: sum(centres, c => c.staff?.onRoll),
    staffPresent: sum(centres, c => c.staff?.presentToday),
    checklistsOverdue: sum(centres, c => c.staff?.checklistsOverdue),
    openIncidents: sum(centres, c => c.staff?.openIncidents),
  };
}

/** The whole dashboard for the schools `schoolIds` (the caller's own first). */
async function dashboard(schoolIds, { month } = {}) {
  const range = monthRange(month);
  const centres = await Promise.all(schoolIds.map(id => centre(id, range)));
  return {
    month: range.month, from: range.from, to: range.to, isCurrent: range.isCurrent,
    centres, totals: totalsOf(centres),
  };
}

/** One flat row per centre, then an "All centres" row, for the CSV. */
function csvRows(d) {
  const rows = d.centres.map(c => ({
    name: c.name,
    enrolled: c.enrolment?.active, capacity: c.enrolment?.capacity, occupancy: c.enrolment?.occupancy,
    joined: c.enrolment?.joined,
    todayRate: c.attendance?.today?.rate, monthRate: c.attendance?.monthRate,
    billed: c.fees?.billed, collected: c.fees?.collected, collectionRate: c.fees?.collectionRate,
    outstanding: c.fees?.outstanding, overdue: c.fees?.overdueAmount,
    income: c.profit?.income, expenses: c.profit?.expenses, payroll: c.profit?.payroll,
    profit: c.profit?.profit, margin: c.profit?.margin,
    enquiries: c.admissions?.received, admitted: c.admissions?.admitted, conversion: c.admissions?.conversion,
    staffPresent: c.staff?.presentToday, staffOnRoll: c.staff?.onRoll,
    checklistRate: c.staff?.checklistRate, checklistsOverdue: c.staff?.checklistsOverdue,
    openIncidents: c.staff?.openIncidents,
  }));
  const t = d.totals;
  rows.push({
    name: "All centres",
    enrolled: t.enrolled, capacity: t.capacity, occupancy: t.occupancy, joined: t.joined,
    todayRate: t.todayRate, billed: t.billed, collected: t.collected, collectionRate: t.collectionRate,
    outstanding: t.outstanding, overdue: t.overdueAmount,
    income: t.income, expenses: t.expenses, payroll: t.payroll, profit: t.profit, margin: t.margin,
    enquiries: t.enquiries, admitted: t.admitted, conversion: t.conversion,
    staffPresent: t.staffPresent, staffOnRoll: t.staffOnRoll,
    checklistsOverdue: t.checklistsOverdue, openIncidents: t.openIncidents,
  });
  return rows;
}

const CSV_COLS = [
  ["name", "Centre"], ["enrolled", "Children"], ["capacity", "Capacity"], ["occupancy", "Occupancy %"],
  ["joined", "Joined this month"], ["todayRate", "Attendance today %"], ["monthRate", "Attendance month %"],
  ["billed", "Billed (₹)"], ["collected", "Collected (₹)"], ["collectionRate", "Collected %"],
  ["outstanding", "Outstanding (₹)"], ["overdue", "Overdue (₹)"],
  ["income", "Fee income (₹)"], ["expenses", "Expenses (₹)"], ["payroll", "Payroll (₹)"],
  ["profit", "Profit (₹)"], ["margin", "Margin %"],
  ["enquiries", "Enquiries"], ["admitted", "Admitted"], ["conversion", "Conversion %"],
  ["staffPresent", "Staff present today"], ["staffOnRoll", "Staff on roll"],
  ["checklistRate", "Checklists done %"], ["checklistsOverdue", "Checklists overdue"],
  ["openIncidents", "Open incidents"],
];

module.exports = { MultiBranchError, monthRange, totalsOf, centre, dashboard, csvRows, CSV_COLS };
