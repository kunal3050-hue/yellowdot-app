/**
 * franchiseRoyalty.js — the royalty arithmetic. Pure: no Firestore, no clock.
 * ─────────────────────────────────────────────────────────────────────────────
 * Terms { method, rate, minimum, gstPercent }
 *   percent    rate % of fees received
 *   fixed      rate rupees a month
 *   per_child  rate rupees × children enrolled
 *   minimum    the least a month's royalty may be (0 = none)
 *   gstPercent GST added on top of the royalty (0 = no GST line)
 *
 * Fees received = payments not reversed − the GST inside them − refunds paid
 * out (also without their GST), by the day the money moved. GST is money the
 * school holds for the government, so no royalty is due on it.
 *
 * Every sum is in whole paise.
 */

const { toPaise, fromPaise, money } = require("./billingMoney");

const METHODS = Object.freeze(["percent", "fixed", "per_child"]);

/** The part of a payment that is GST: its bill's GST share. Bills from before GST have none. */
function gstInside(paise, invoice) {
  const tax = toPaise(invoice?.taxTotal);
  const gross = toPaise(invoice?.subtotal) + tax;
  return tax > 0 && gross > 0 ? Math.round((paise * tax) / gross) : 0;
}

/** Fees received between two dates (inclusive). `invoices` is a Map by invoiceId. */
function feesReceived({ payments = [], refunds = [], invoices = new Map(), from, to }) {
  const within = d => !!d && d >= from && d <= to;
  let collected = 0, refunded = 0, gst = 0, count = 0;
  for (const p of payments) {
    if (p.reversed || !within(p.paymentDate)) continue;
    const amount = toPaise(p.amount);
    collected += amount;
    gst += gstInside(amount, invoices.get(p.invoiceId));
    count++;
  }
  for (const r of refunds) {
    if (r.status !== "paid" || !within(r.paidOutDate)) continue;
    const amount = toPaise(r.amount);
    refunded += amount;
    gst -= gstInside(amount, invoices.get(r.invoiceId));
  }
  return {
    collected: fromPaise(collected), refunds: fromPaise(refunded), gst: fromPaise(gst),
    base: fromPaise(collected - refunded - gst), payments: count,
  };
}

/** One month's royalty before corrections and GST. Refunds above the month's fees never make it negative. */
function royaltyFor(terms, { base = 0, children = 0 } = {}) {
  const rate = Number(terms.rate) || 0;
  const raw =
    terms.method === "percent"   ? Math.round((Math.max(0, toPaise(base)) * rate) / 100) :
    terms.method === "per_child" ? toPaise(rate) * children :
    toPaise(rate);
  const floor = toPaise(terms.minimum);
  return { royalty: fromPaise(Math.max(raw, floor)), minimumApplied: raw < floor };
}

/**
 * What earlier issued months should have been, against what was charged.
 * `issued`: [{ period, terms, royalty, corrections }], `receivedIn(statement)`
 * gives that month's fees as the school's records stand today. Only percent
 * months move: a fixed fee has nothing to correct, and a past child count
 * cannot be recounted.
 */
function dueCorrections(issued, receivedIn) {
  const carried = new Map();
  for (const s of issued) {
    for (const c of s.corrections || []) carried.set(c.period, (carried.get(c.period) || 0) + toPaise(c.amount));
  }
  return issued
    .filter(s => s.terms.method === "percent")
    .map(s => {
      const now = toPaise(royaltyFor(s.terms, { base: receivedIn(s).base }).royalty);
      return { period: s.period, amount: fromPaise(now - toPaise(s.royalty) - (carried.get(s.period) || 0)) };
    })
    .filter(c => c.amount !== 0)
    .sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * Royalty + corrections + GST. A statement never goes below zero: a reduction
 * larger than the month is applied in part, and since the rest was not
 * charged back yet, dueCorrections offers it again next month.
 */
function totals(royalty, corrections, gstPercent) {
  let sum = toPaise(royalty);
  const applied = [];
  for (const c of [...corrections].sort((a, b) => b.amount - a.amount)) {
    const amount = Math.max(toPaise(c.amount), -sum);
    if (amount === 0) continue;
    sum += amount;
    applied.push({ period: c.period, amount: fromPaise(amount) });
  }
  const gst = Math.round((sum * (Number(gstPercent) || 0)) / 100);
  return {
    corrections: applied.sort((a, b) => a.period.localeCompare(b.period)),
    subtotal: fromPaise(sum), gstAmount: fromPaise(gst), total: fromPaise(sum + gst),
  };
}

module.exports = { METHODS, feesReceived, royaltyFor, dueCorrections, totals, money };
