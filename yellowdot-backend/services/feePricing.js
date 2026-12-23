/**
 * feePricing.js — Discounts, late fees & GST · the arithmetic, pure
 * ─────────────────────────────────────────────────────────────────────────────
 * No Firestore here: every function takes plain data and returns plain data, so
 * the money rules are tested without an emulator and billingService can call
 * them inside a transaction.
 *
 * ── How an invoice's money is laid out now ────────────────────────────────────
 *   lines[]  kind "fee"       what was charged (from a plan, or typed by staff)
 *            kind "discount"  negative; each names the fee line it reduces
 *                             (appliesTo) and carries that line's feeType, so
 *                             GST is charged on the discounted amount
 *            kind "late_fee"  one line, lineId "LATE", feeType "late_fee"
 *   subtotal       sum of every line (discounts already taken off)
 *   taxRows[]      GST per fee type with a rate above 0: taxable, CGST, SGST
 *   taxTotal       sum of CGST + SGST
 *   adjustments[]  credit notes, unchanged — taken off after tax
 *   totalAmount    subtotal + taxTotal + adjustmentTotal
 *
 * An invoice written before this module has no discount lines, no gstRates and
 * no late-fee line, so every number on it reads exactly as it did.
 *
 * Every sum goes through integer paise (billingMoney), never float rupees.
 */

const { money, toPaise, fromPaise } = require("./billingMoney");

/** Line kinds. A line with no kind is a fee — every line written before this module. */
const LINE_KINDS = Object.freeze(["fee", "discount", "late_fee"]);
const LATE_LINE_ID = "LATE";
const LATE_FEE_TYPE = "late_fee";

/** GST rates a school may pick. 0 = exempt (the default for every fee type). */
const GST_RATES = Object.freeze([0, 5, 12, 18, 28]);

const kindOf = l => (LINE_KINDS.includes(l?.kind) ? l.kind : "fee");

/** Days from ISO date a to ISO date b (b − a), in local calendar days. */
function daysBetween(a, b) {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

/** ISO date + n days. */
function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10); // UTC midnight in, UTC midnight out: no timezone drift
}

// ── Discounts ────────────────────────────────────────────────────────────────

/**
 * Does a concession apply to this period? validFrom/validTo are "YYYY-MM";
 * an empty validTo means "until someone ends it".
 */
function concessionCovers(c, period) {
  if (!c || c.active === false) return false;
  if (c.validFrom && period < c.validFrom) return false;
  if (c.validTo && period > c.validTo) return false;
  return true;
}

/**
 * The sibling rule for a child at `position` among their family's active
 * children (1 = eldest/first). The rule with the highest siblingOrder not above
 * the position wins, so "4th Child+" covers the 5th child too. Position 1, or
 * no matching rule, gets nothing.
 */
function siblingRuleFor(rules, position) {
  const pos = Number(position) || 0;
  if (pos < 2) return null;
  const usable = (rules || [])
    .filter(r => Number(r.siblingOrder) >= 2 && Number(r.siblingOrder) <= pos && Number(r.discountPercent) > 0)
    .sort((a, b) => Number(b.siblingOrder) - Number(a.siblingOrder));
  return usable[0] || null;
}

/**
 * Turn discount sources into negative lines against the fee lines.
 *
 *   sources: [{ source, sourceId, label, kind: "percent"|"fixed", value, feeTypes: [] }]
 *            feeTypes empty = every fee type on the bill.
 *
 * Percent: that share of every matching fee line.
 * Fixed:   that many rupees per bill, taken from the matching fee lines in order
 *          until used up.
 * Sources stack, but a fee line is never discounted below zero: what is left of
 * a line after earlier discounts is the most a later one can take.
 *
 * Returns only the new discount lines; the caller appends them.
 */
function discountLines(feeLines, sources, { startIndex = 1 } = {}) {
  const remaining = new Map(feeLines.map(l => [l.lineId, toPaise(l.amount)]));
  const out = [];
  let n = startIndex;

  for (const src of sources || []) {
    const value = Number(src.value) || 0;
    if (value <= 0) continue;
    const types = Array.isArray(src.feeTypes) ? src.feeTypes : [];
    const targets = feeLines.filter(l => types.length === 0 || types.includes(l.feeType));
    let fixedLeft = src.kind === "fixed" ? toPaise(value) : 0;

    for (const line of targets) {
      const left = remaining.get(line.lineId) || 0;
      if (left <= 0) continue;
      let take;
      if (src.kind === "percent") {
        take = Math.round(toPaise(line.amount) * Math.min(value, 100) / 100);
      } else {
        if (fixedLeft <= 0) break;
        take = fixedLeft;
      }
      take = Math.min(take, left);
      if (take <= 0) continue;
      remaining.set(line.lineId, left - take);
      if (src.kind === "fixed") fixedLeft -= take;

      const what = src.kind === "percent" ? `${value}%` : "";
      out.push({
        lineId:    `D${n++}`,
        kind:      "discount",
        planId:    "",
        label:     `${src.label}${what ? ` ${what}` : ""} — ${line.label}`.slice(0, 80),
        feeType:   line.feeType,
        amount:    -fromPaise(take),
        dueDate:   "",
        appliesTo: line.lineId,
        source:    src.source || "manual",
        sourceId:  src.sourceId || "",
      });
    }
  }
  return out;
}

// ── GST ──────────────────────────────────────────────────────────────────────

/**
 * GST on the lines, per fee type, at the rates snapshotted on the invoice.
 * Taxable value of a fee type = its fee lines + its discount lines (+ the late
 * fee for "late_fee"). CGST and SGST are half the rate each, rounded to the
 * paisa separately — what an intra-state tax invoice prints.
 */
function computeGst(lines, gstRates) {
  const rates = gstRates || {};
  const byType = new Map();
  for (const l of lines || []) {
    const t = l.feeType || "other";
    byType.set(t, (byType.get(t) || 0) + toPaise(l.amount));
  }
  const rows = [];
  let tax = 0;
  for (const [feeType, taxablePaise] of byType) {
    const rate = Number(rates[feeType]) || 0;
    if (rate <= 0 || taxablePaise <= 0) continue;
    const half = Math.round(taxablePaise * rate / 200);
    tax += half * 2;
    rows.push({
      feeType, rate,
      taxable: fromPaise(taxablePaise),
      cgst: fromPaise(half),
      sgst: fromPaise(half),
    });
  }
  rows.sort((a, b) => a.feeType.localeCompare(b.feeType));
  return { taxRows: rows, taxTotal: fromPaise(tax) };
}

/** The rates to snapshot onto a new invoice: only when GST is on, only rates above 0. */
function gstSnapshot(gst) {
  if (!gst || gst.enabled !== true) return { gstin: "", gstRates: {} };
  const gstRates = {};
  for (const [t, r] of Object.entries(gst.rates || {})) {
    const n = Number(r) || 0;
    if (n > 0) gstRates[t] = n;
  }
  return { gstin: gst.gstin || "", gstRates };
}

// ── Late fee ─────────────────────────────────────────────────────────────────

/**
 * The late fee an invoice should carry on `asOf`, or 0.
 *
 *   fixed:   `amount` once the invoice is past due + grace days
 *   per_day: `amount` for each day past due + grace, capped at `cap` (0 = no cap)
 *
 * Only invoices due on or after `startsFrom` (the day the school turned late
 * fees on) are charged, so switching it on never backdates a fee onto months of
 * old bills.
 */
function lateFeeFor({ dueDate, asOf, settings }) {
  const s = settings || {};
  if (s.enabled !== true || !dueDate) return 0;
  if (s.startsFrom && dueDate < s.startsFrom) return 0;
  const graceEnd = addDays(dueDate, Math.max(0, Number(s.graceDays) || 0));
  if (asOf <= graceEnd) return 0;
  const amount = money(s.amount);
  if (amount <= 0) return 0;
  if (s.mode === "per_day") {
    const days = daysBetween(graceEnd, asOf);
    const total = fromPaise(toPaise(amount) * days);
    const cap = money(s.cap);
    return cap > 0 ? Math.min(total, cap) : total;
  }
  return amount;
}

/** Sum of one kind of line. */
function sumKind(lines, kind) {
  return fromPaise((lines || []).filter(l => kindOf(l) === kind).reduce((s, l) => s + toPaise(l.amount), 0));
}

module.exports = {
  LINE_KINDS, LATE_LINE_ID, LATE_FEE_TYPE, GST_RATES,
  kindOf, daysBetween, addDays,
  concessionCovers, siblingRuleFor, discountLines,
  computeGst, gstSnapshot,
  lateFeeFor, sumKind,
};
