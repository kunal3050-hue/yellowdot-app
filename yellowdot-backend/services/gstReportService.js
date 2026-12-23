/**
 * gstReportService.js — the month's GST, read-only
 * ─────────────────────────────────────────────────────────────────────────────
 * Every non-void invoice dated in the month that carries GST, with its taxable
 * value, CGST and SGST, plus totals by rate. Read straight off the invoices'
 * own taxRows, which were fixed when each bill was raised or changed — so the
 * report always agrees with the bills families hold.
 *
 * Credit notes are taken off a bill after tax (Billing's long-standing rule),
 * so they do not reduce the GST shown here; the report lists them so the
 * school's accountant can see them.
 */

const billing = require("./billingService");
const { sumMoney, isPeriod } = require("./billingMoney");

class GstReportError extends Error {
  constructor(message) { super(message); this.name = "GstReportError"; this.status = 400; this.code = "INVALID"; }
}

async function month(schoolId, monthStr) {
  if (!isPeriod(monthStr)) throw new GstReportError("Month must be YYYY-MM.");
  const all = await billing.listInvoices({ schoolId });
  const invoices = all
    .filter(i => !i.voided && (i.invoiceDate || "").startsWith(monthStr) && i.taxRows.length > 0)
    .sort((a, b) => a.invoiceNumber.localeCompare(b.invoiceNumber));

  const rows = invoices.map(i => ({
    invoiceId: i.invoiceId,
    invoiceNumber: i.invoiceNumber,
    invoiceDate: i.invoiceDate,
    studentName: i.studentName,
    class: i.class,
    gstin: i.gstin,
    taxable: sumMoney(i.taxRows, "taxable"),
    cgst: sumMoney(i.taxRows, "cgst"),
    sgst: sumMoney(i.taxRows, "sgst"),
    taxTotal: i.taxTotal,
    totalAmount: i.totalAmount,
    creditNotes: i.adjustmentTotal,
    rates: [...new Set(i.taxRows.map(r => r.rate))].join("/"),
  }));

  const byRateMap = new Map();
  for (const i of invoices) {
    for (const r of i.taxRows) {
      const k = `${r.rate}|${r.feeType}`;
      if (!byRateMap.has(k)) byRateMap.set(k, { rate: r.rate, feeType: r.feeType, items: [] });
      byRateMap.get(k).items.push(r);
    }
  }
  const byRate = [...byRateMap.values()].map(g => ({
    rate: g.rate, feeType: g.feeType,
    taxable: sumMoney(g.items, "taxable"), cgst: sumMoney(g.items, "cgst"), sgst: sumMoney(g.items, "sgst"),
  })).sort((a, b) => a.rate - b.rate || a.feeType.localeCompare(b.feeType));

  return {
    month: monthStr,
    rows, byRate,
    totals: {
      invoices: rows.length,
      taxable: sumMoney(rows, "taxable"),
      cgst: sumMoney(rows, "cgst"),
      sgst: sumMoney(rows, "sgst"),
      taxTotal: sumMoney(rows, "taxTotal"),
      creditNotes: sumMoney(rows, "creditNotes"),
    },
  };
}

module.exports = { GstReportError, month };
