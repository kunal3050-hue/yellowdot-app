/**
 * expenseView.js — what Expense & Profit works out from what the API returns:
 * the count views, last month's regular bills, what a payee was last time, and
 * the 12-month sentence. No money is computed here that the server also
 * computes; totals and profit always come from /api/profit.
 */

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = LONG.map(m => m.slice(0, 3));
const parts = ym => ym.split("-").map(Number);

/** "January 2027" */
export const longMonth = ym => `${LONG[parts(ym)[1] - 1]} ${parts(ym)[0]}`;
/** "January" */
export const monthName = ym => LONG[parts(ym)[1] - 1];
export const shortMonth = ym => SHORT[parts(ym)[1] - 1];
export const shiftMonth = (ym, n) => {
  const [y, m] = parts(ym);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
};
/** The 12 months ending with `end`: "Jan – Dec 2026" or "Feb 2026 – Jan 2027". */
export function yearLabel(end) {
  const from = shiftMonth(end, -11);
  const [fy] = parts(from), [ty] = parts(end);
  return fy === ty ? `${shortMonth(from)} – ${shortMonth(end)} ${ty}` : `${shortMonth(from)} ${fy} – ${shortMonth(end)} ${ty}`;
}

const nameKey = s => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
const sum = rows => Math.round(rows.reduce((a, r) => a + r.amount * 100, 0)) / 100;

/** The counts that are also the filter. Waiting ones come first in "All". */
export function viewsOf(rows) {
  const waiting = rows.filter(r => r.status === "pending");
  return [
    { id: "all",      label: "All",        rows: [...waiting, ...rows.filter(r => r.status !== "pending")] },
    { id: "waiting",  label: "Waiting",    rows: waiting, warn: true },
    // A rejected expense does not count, so its missing receipt is not a job.
    { id: "receipt",  label: "No receipt", rows: rows.filter(r => !r.receipt && r.status !== "rejected"), warn: true },
    { id: "rejected", label: "Rejected",   rows: rows.filter(r => r.status === "rejected") },
  ];
}
export const waitingTotal = rows => sum(rows.filter(r => r.status === "pending"));

export function matches(row, query) {
  const q = nameKey(query);
  return !q || [row.paidTo, row.categoryLabel, row.note, row.createdByName, String(row.amount)].some(v => nameKey(v).includes(q));
}

/**
 * The kinds of bill a school pays every month. A party or a new table is not
 * offered again just because it was bought last month.
 */
const REGULAR = new Set(["rent", "utilities", "internet", "food", "cleaning", "transport", "software", "professional"]);
const billKey = r => `${r.category}|${nameKey(r.paidTo)}`;

/** Last month's approved regular bills not yet added this month, biggest first; one line per payee, at its latest amount. */
export function regularBills(lastMonth, thisMonth) {
  const have = new Set(thisMonth.map(billKey));
  const out = new Map();
  for (const r of [...lastMonth].sort((a, b) => b.date.localeCompare(a.date))) {
    const k = billKey(r);
    if (r.status === "approved" && REGULAR.has(r.category) && !have.has(k) && !out.has(k)) out.set(k, r);
  }
  return [...out.values()].sort((a, b) => b.amount - a.amount);
}

/** Everyone paid before → their latest expense, for filling in the form. */
export function payeesOf(rows) {
  const out = new Map();
  for (const r of [...rows].sort((a, b) => b.date.localeCompare(a.date))) {
    const k = nameKey(r.paidTo);
    if (k && r.status !== "rejected" && !out.has(k)) out.set(k, { name: r.paidTo, category: r.category, categoryLabel: r.categoryLabel, paymentMode: r.paymentMode });
  }
  return out;
}
export const payeeFor = (payees, name) => payees.get(nameKey(name)) || null;

/** A date in `month` for a new expense: today if it is this month, else the same day it was paid before. */
export function dateIn(month, today, day = 1) {
  if (month === today.slice(0, 7)) return today;
  const [y, m] = parts(month);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

const isLive = m => m.income !== 0 || m.expenses !== 0 || m.payroll !== 0;
export const noSalaries = m => isLive(m) && !m.payrollRuns?.length;

/** What the 12 months say, in words. Months with nothing in them are left out. */
export function yearFacts(months) {
  const live = months.filter(isLive);
  return {
    live: live.length,
    liveMonths: new Set(live.map(m => m.month)),
    up: live.filter(m => m.profit > 0).length,
    lost: live.filter(m => m.profit < 0),
    missing: live.filter(noSalaries),
  };
}

/** A round axis top at or above `max`, and its three steps. */
export function axisFor(max) {
  if (!(max > 0)) return { top: 3000, ticks: [0, 1000, 2000, 3000] };
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find(f => f * pow >= raw) * pow;
  return { top: step * 3, ticks: [0, step, step * 2, step * 3] };
}
export function shortMoney(v) {
  if (v >= 100000) return `₹${+(v / 100000).toFixed(2)} lakh`;
  return `₹${v.toLocaleString("en-IN")}`;
}
