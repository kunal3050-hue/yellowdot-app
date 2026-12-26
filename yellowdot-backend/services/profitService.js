/**
 * profitService.js — Expense & Profit · the month's profit, read-only
 * ─────────────────────────────────────────────────────────────────────────────
 *   Income   = fee payments recorded in Billing (feePayments, by paymentDate),
 *              not reversed, minus refunds paid back to families (feeRefunds,
 *              by payout date)
 *   Expenses = approved expenses (expenses, by date)
 *   Payroll  = gross of payroll runs for that year/month that are processed or
 *              locked (not draft, not reversed) — the cost to the school
 *   Profit   = Income − Expenses − Payroll
 *
 * Salaries are not an expense category, so a salary is never counted twice.
 * Nothing here writes: Billing and Payroll own their data.
 *
 * `computeMonths` is pure so the arithmetic is tested without Firestore. Every
 * sum is in integer paise (billingMoney), so ₹0.10 + ₹0.20 is ₹0.30, not
 * ₹0.30000000000000004.
 */

const billing  = require("./billingService");
const payroll  = require("./payrollService");
const expenses = require("./expenseService");
const refundsSvc = require("./feeRefundService");
const { sumMoney, subtractMoney, isPeriod, periodEnd, periodOf } = require("./billingMoney");

const COUNTED_RUNS = new Set(["processed", "locked"]);
const MAX_TREND_MONTHS = 24;

class ProfitError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "ProfitError";
    this.status = status;
    this.code = code;
  }
}

/** "YYYY-MM" n months before `month` (n may be 0). */
function shiftMonth(month, n) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 - n, 1);
  return periodOf(d);
}

/** Oldest first: the `count` months ending with `endMonth`. */
function monthsEnding(endMonth, count) {
  return Array.from({ length: count }, (_, i) => shiftMonth(endMonth, count - 1 - i));
}

const margin = (profit, income) => (income > 0 ? Math.round((profit / income) * 1000) / 10 : null);

/**
 * Pure. One row per month in `months`, from already-loaded payments,
 * approved expenses and payroll runs.
 */
function computeMonths(months, { payments = [], approvedExpenses = [], runs = [], refunds = [] }) {
  return months.map(month => {
    const paid = payments.filter(p => !p.reversed && (p.paymentDate || "").startsWith(month));
    const spent = approvedExpenses.filter(e => e.status === "approved" && (e.date || "").startsWith(month));
    const [y, m] = month.split("-").map(Number);
    const monthRuns = runs.filter(r => COUNTED_RUNS.has(r.status) && Number(r.year) === y && Number(r.month) === m);
    const payrollRows = monthRuns.map(r => ({ gross: r.totals?.gross || 0 }));

    const refunded = refunds.filter(r => r.status === "paid" && (r.paidOutDate || "").startsWith(month));
    const feesCollected = sumMoney(paid, "amount");
    const refundTotal = sumMoney(refunded, "amount");
    const income = subtractMoney(feesCollected, refundTotal);
    const expenseTotal = sumMoney(spent, "amount");
    const payrollTotal = sumMoney(payrollRows, "gross");
    const costs = sumMoney([{ v: expenseTotal }, { v: payrollTotal }], "v");
    const profit = subtractMoney(income, costs);

    return {
      month,
      income, paymentsCount: paid.length,
      feesCollected, refunds: refundTotal, refundsCount: refunded.length,
      expenses: expenseTotal, expensesCount: spent.length,
      payroll: payrollTotal, payrollRuns: monthRuns.map(r => ({ runId: r.runId, status: r.status })),
      costs, profit, margin: margin(profit, income),
    };
  });
}

/** Expenses for one month, by category (approved only). */
function byCategory(approvedExpenses, month) {
  const rows = approvedExpenses.filter(e => (e.date || "").startsWith(month));
  return expenses.summarise(rows).byCategory;
}

async function load(schoolId, from, to) {
  const [payments, approvedExpenses, runs, refunds] = await Promise.all([
    billing.listPayments({ schoolId, from, to, includeReversed: false }),
    expenses.approvedBetween(schoolId, from, to),
    payroll.listRuns({ schoolId }),
    refundsSvc.paidBetween(schoolId, from, to),
  ]);
  return { payments, approvedExpenses, runs, refunds };
}

/** The P&L for one month, with expenses by category and how income came in. */
async function month(schoolId, monthStr = periodOf()) {
  if (!isPeriod(monthStr)) throw new ProfitError("Month must be YYYY-MM.");
  const data = await load(schoolId, `${monthStr}-01`, periodEnd(monthStr));
  const [row] = computeMonths([monthStr], data);

  const modes = {};
  for (const p of data.payments) modes[p.paymentMode || "other"] = (modes[p.paymentMode || "other"] || []).concat(p);
  const incomeByMode = Object.entries(modes)
    .map(([mode, list]) => ({ mode, count: list.length, total: sumMoney(list, "amount") }))
    .sort((a, b) => b.total - a.total);

  const pending = await expenses.monthSummary(schoolId, monthStr);
  return {
    ...row,
    expensesByCategory: byCategory(data.approvedExpenses, monthStr),
    incomeByMode,
    pendingExpenses: { count: pending.pendingCount, total: pending.pendingTotal },
  };
}

/** Month-by-month P&L for the `months` months ending with `endMonth`, oldest first. */
async function trend(schoolId, { endMonth = periodOf(), months = 12 } = {}) {
  if (!isPeriod(endMonth)) throw new ProfitError("Month must be YYYY-MM.");
  const count = Number(months);
  if (!Number.isInteger(count) || count < 1 || count > MAX_TREND_MONTHS) {
    throw new ProfitError(`Choose between 1 and ${MAX_TREND_MONTHS} months.`);
  }
  const list = monthsEnding(endMonth, count);
  const data = await load(schoolId, `${list[0]}-01`, periodEnd(endMonth));
  const rows = computeMonths(list, data);
  const totals = {
    income:   sumMoney(rows, "income"),
    refunds:  sumMoney(rows, "refunds"),
    expenses: sumMoney(rows, "expenses"),
    payroll:  sumMoney(rows, "payroll"),
  };
  totals.profit = subtractMoney(totals.income, sumMoney([{ v: totals.expenses }, { v: totals.payroll }], "v"));
  totals.margin = margin(totals.profit, totals.income);
  return { from: list[0], to: endMonth, months: rows, totals };
}

module.exports = { ProfitError, MAX_TREND_MONTHS, COUNTED_RUNS, shiftMonth, monthsEnding, computeMonths, month, trend };
