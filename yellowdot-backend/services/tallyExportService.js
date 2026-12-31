/**
 * tallyExportService.js — Report Center · Tally export (read-only)
 * ─────────────────────────────────────────────────────────────────────────────
 * Turns the money the app already records into accounting vouchers that
 * Tally Prime / Tally ERP 9 can import, plus a day-book CSV of the same
 * vouchers for an accountant who keys them in by hand.
 *
 *   Sales        one per fee invoice (not void), dated invoiceDate
 *                  Dr child (or Fee Receivable)  = fees − discounts + late fee + GST
 *                  Cr fee income by fee type, Late Fee Income, Output CGST/SGST
 *                  Dr Fee Discounts (discount lines)
 *   Credit Note  one per credit note on such an invoice, dated the day it was made
 *                  Dr Fee Concessions / Cr child
 *   Receipt      one per fee payment (not reversed), dated paymentDate
 *                  Dr Cash or Bank / Cr child
 *   Payment      one per approved expense: Dr its category / Cr Cash or Bank
 *                one per paid refund: Dr child / Cr Cash or Bank
 *   Journal      one per processed or locked payroll run, dated the last day of
 *                its month: Dr Salaries (gross) / Cr Salary Payable (net) and
 *                Cr Salary Deductions Payable (deductions)
 *
 * Nothing here writes a record of any module. The only document it owns is
 * the school's ledger-name map, settings/tallyExport_{schoolId}, so the names
 * in the file match the ledgers already in the school's Tally company.
 *
 * `buildVouchers`, `toTallyXml`, `toMastersXml` and `entriesOf` are pure, so
 * the accounting is tested without Firestore. Every sum is in integer paise:
 * a voucher whose debits and credits differ by a paisa is refused by Tally.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const billing = require("./billingService");
const expenses = require("./expenseService");
const payroll = require("./payrollService");
const refundsSvc = require("./feeRefundService");
const { toPaise, fromPaise, periodEnd } = require("./billingMoney");

class TallyError extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.name = "TallyError";
    this.status = status;
    this.code = code;
  }
}

/** A year-end export is the longest anyone needs; a financial year is 365/366 days. */
const MAX_DAYS = 366;

const KINDS = Object.freeze(["sales", "receipts", "expenses", "refunds", "payroll"]);
const KIND_LABEL = {
  sales: "Fee invoices (Sales)", receipts: "Fee receipts", expenses: "Approved expenses",
  refunds: "Paid refunds", payroll: "Payroll",
};

const COUNTED_RUNS = new Set(["processed", "locked"]);

// ── Ledgers ──────────────────────────────────────────────────────────────────

const FEE_LABEL = {
  tuition: "Tuition Fees", admission: "Admission Fees", daycare: "Daycare Fees",
  transport: "Transport Fees", activity: "Activity Fees", meals: "Meal Charges", other: "Other Fees",
};

/**
 * Every ledger the export can name: key, what it is for, the default name,
 * and the Tally group it is created under when the masters file is imported.
 */
const LEDGERS = Object.freeze([
  ...billing.FEE_TYPES.map(t => ({ key: `fee_${t}`, section: "Fee income", label: `${FEE_LABEL[t] || t} income`, name: FEE_LABEL[t] || `${t} Fees`, group: "Direct Incomes" })),
  { key: "lateFee",     section: "Fee income", label: "Late fees",                    name: "Late Fee Income",   group: "Indirect Incomes" },
  { key: "discount",    section: "Fee income", label: "Discounts on invoices",        name: "Fee Discounts",     group: "Indirect Expenses" },
  { key: "creditNote",  section: "Fee income", label: "Credit notes",                 name: "Fee Concessions",   group: "Indirect Expenses" },
  { key: "cgst",        section: "GST",        label: "CGST on fees",                 name: "Output CGST",       group: "Duties & Taxes" },
  { key: "sgst",        section: "GST",        label: "SGST on fees",                 name: "Output SGST",       group: "Duties & Taxes" },
  { key: "receivable",  section: "Money",      label: "Fees receivable (one ledger for all children)", name: "Fee Receivable", group: "Sundry Debtors" },
  { key: "cash",        section: "Money",      label: "Cash",                         name: "Cash",              group: "Cash-in-Hand" },
  { key: "bank",        section: "Money",      label: "Bank (UPI, card, transfer, cheque)", name: "Bank Account", group: "Bank Accounts" },
  ...expenses.CATEGORIES.map(c => ({ key: `exp_${c.id}`, section: "Expenses", label: c.label, name: c.label, group: "Indirect Expenses" })),
  { key: "salaries",    section: "Payroll",    label: "Salaries (gross)",             name: "Salaries",          group: "Indirect Expenses" },
  { key: "salaryPayable", section: "Payroll",  label: "Net salary owed to staff",     name: "Salary Payable",    group: "Current Liabilities" },
  { key: "salaryDeductions", section: "Payroll", label: "Deductions (PF, ESI, TDS…)", name: "Salary Deductions Payable", group: "Current Liabilities" },
]);
const LEDGER_BY_KEY = Object.fromEntries(LEDGERS.map(l => [l.key, l]));
const PARTY_GROUP = "Sundry Debtors";
const PARTY_MODES = ["student", "single"];
const MAX_NAME = 100;

const settingsRef = schoolId => db.collection("settings").doc(`tallyExport_${schoolId}`);

/** A ledger name Tally accepts: one line, no control characters, ≤ 100 chars. */
function cleanName(v) {
  // eslint-disable-next-line no-control-regex
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
}

/** Stored settings over the defaults: { companyName, partyMode, names: {key: name} }. */
function resolveSettings(stored = {}) {
  const names = {};
  for (const l of LEDGERS) names[l.key] = cleanName(stored.ledgers?.[l.key]) || l.name;
  return {
    companyName: cleanName(stored.companyName),
    partyMode: PARTY_MODES.includes(stored.partyMode) ? stored.partyMode : "student",
    names,
    updatedAt: stored.updatedAt || "",
    updatedByName: stored.updatedByName || "",
  };
}

async function getSettings(schoolId) {
  const snap = await settingsRef(schoolId).get();
  return resolveSettings(snap.exists ? snap.data() : {});
}

/** What the settings panel shows: every ledger with its current and default name. */
function describeSettings(settings) {
  return {
    companyName: settings.companyName,
    partyMode: settings.partyMode,
    updatedAt: settings.updatedAt,
    updatedByName: settings.updatedByName,
    ledgers: LEDGERS.map(l => ({ key: l.key, section: l.section, label: l.label, group: l.group, defaultName: l.name, name: settings.names[l.key] })),
  };
}

/** Save the map. Only names that differ from the default are stored. */
async function saveSettings(schoolId, input = {}, actor = {}) {
  const ledgers = {};
  const given = input.ledgers && typeof input.ledgers === "object" ? input.ledgers : {};
  for (const [key, raw] of Object.entries(given)) {
    const def = LEDGER_BY_KEY[key];
    if (!def) continue;
    const name = cleanName(raw);
    if (name && name !== def.name) ledgers[key] = name;
  }
  const partyMode = input.partyMode === undefined ? "student" : input.partyMode;
  if (!PARTY_MODES.includes(partyMode)) throw new TallyError("Choose one ledger per child, or one ledger for all.");

  const doc = {
    schoolId,
    companyName: cleanName(input.companyName),
    partyMode,
    ledgers,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.id || "",
    updatedByName: actor.name || "",
  };
  await settingsRef(schoolId).set(doc);
  return resolveSettings(doc);
}

// ── Vouchers (pure) ──────────────────────────────────────────────────────────

/** A child's own ledger: "Aarav Shah (YD012)". The id keeps two Aaravs apart. */
function partyName(record, settings) {
  if (settings.partyMode === "single") return settings.names.receivable;
  const name = cleanName(record.studentName) || "Unnamed child";
  const id = String(record.studentId || "");
  if (!id) return name.slice(0, MAX_NAME);
  const tag = id.length <= 12 ? id : id.slice(-6);
  return `${name.slice(0, MAX_NAME - tag.length - 3)} (${tag})`;
}

const moneyLedger = (mode, settings) => (String(mode || "").toLowerCase() === "cash" ? settings.names.cash : settings.names.bank);

/** Entries keyed by ledger, debits positive and credits negative, in paise. */
function ledgerSheet() {
  const m = new Map();
  return {
    dr(ledger, paise) { if (paise) m.set(ledger, (m.get(ledger) || 0) + paise); },
    cr(ledger, paise) { if (paise) m.set(ledger, (m.get(ledger) || 0) - paise); },
    net() { let t = 0; for (const v of m.values()) t += v; return t; },
    entries() {
      return [...m.entries()].filter(([, v]) => v !== 0).map(([ledger, v]) => ({
        ledger, dr: v > 0, amount: fromPaise(Math.abs(v)),
      })).sort((a, b) => Number(b.dr) - Number(a.dr));
    },
  };
}

const lastDayOf = (year, month) => periodEnd(`${year}-${String(month).padStart(2, "0")}`);
const inRange = (d, from, to) => !!d && d >= from && d <= to;
const short = id => String(id || "").slice(-6).toUpperCase();
/** "EXP-3F9A1C" from any id, without doubling a prefix the id already has. */
const tagged = (prefix, id) => {
  const s = short(id).replace(/^[-_]+/, "");
  return s.startsWith(prefix) ? s : `${prefix}-${s}`;
};
const joinNote = (...parts) => parts.filter(Boolean).join(" · ").slice(0, 400);

function salesVoucher(inv, settings, issues) {
  const party = partyName(inv, settings);
  const sheet = ledgerSheet();
  for (const line of inv.lines) {
    const p = toPaise(line.amount);
    if (line.kind === "discount") sheet.dr(settings.names.discount, -p);
    else if (line.kind === "late_fee") sheet.cr(settings.names.lateFee, p);
    else sheet.cr(settings.names[`fee_${line.feeType}`] || settings.names.fee_other, p);
  }
  for (const r of inv.taxRows || []) {
    sheet.cr(settings.names.cgst, toPaise(r.cgst));
    sheet.cr(settings.names.sgst, toPaise(r.sgst));
  }
  const owed = -sheet.net();
  if (owed <= 0) return null; // a fully discounted bill moves no money
  sheet.dr(party, owed);
  const stored = toPaise(inv.subtotal) + toPaise(inv.taxTotal);
  if (stored !== owed) {
    issues.push(`Invoice ${inv.invoiceNumber}: lines add up to ₹${fromPaise(owed)}, the bill says ₹${fromPaise(stored)}. Exported from its lines.`);
  }
  return {
    kind: "sales", type: "Sales", id: inv.invoiceId, date: inv.invoiceDate,
    number: inv.invoiceNumber || tagged("INV", inv.invoiceId), party,
    reference: inv.period ? `Fees ${inv.period}` : "",
    narration: joinNote(`Fee invoice ${inv.invoiceNumber}`, inv.period && `for ${inv.period}`, inv.studentName, inv.class && `class ${inv.class}`),
    amount: fromPaise(owed), entries: sheet.entries(),
  };
}

function creditNoteVouchers(inv, settings, from, to) {
  const party = partyName(inv, settings);
  return (inv.adjustments || []).map((a, i) => {
    const p = Math.abs(toPaise(a.amount));
    const date = a.createdAt ? schoolToday(new Date(a.createdAt)) : inv.invoiceDate;
    if (!p || !inRange(date, from, to)) return null;
    return {
      kind: "sales", type: "Credit Note", id: `${inv.invoiceId}-${a.adjustmentId || i}`, date,
      number: `${inv.invoiceNumber || short(inv.invoiceId)}-CN${i + 1}`, party,
      reference: inv.invoiceNumber,
      narration: joinNote(`Credit note on ${inv.invoiceNumber}`, a.reason, inv.studentName),
      amount: fromPaise(p),
      entries: [{ ledger: settings.names.creditNote, dr: true, amount: fromPaise(p) }, { ledger: party, dr: false, amount: fromPaise(p) }],
    };
  }).filter(Boolean);
}

function receiptVoucher(pay, settings) {
  const p = toPaise(pay.amount);
  if (p <= 0) return null;
  const party = partyName(pay, settings);
  return {
    kind: "receipts", type: "Receipt", id: pay.paymentId, date: pay.paymentDate,
    number: pay.receiptNumber || tagged("RCPT", pay.paymentId), party,
    reference: pay.invoiceNumber,
    narration: joinNote(`Fees received for ${pay.invoiceNumber || "invoice"}`, pay.studentName, pay.paymentMode.replace("_", " "), pay.reference && `ref ${pay.reference}`),
    amount: fromPaise(p),
    entries: [{ ledger: moneyLedger(pay.paymentMode, settings), dr: true, amount: fromPaise(p) }, { ledger: party, dr: false, amount: fromPaise(p) }],
  };
}

function expenseVoucher(exp, settings) {
  const p = toPaise(exp.amount);
  if (p <= 0) return null;
  const ledger = settings.names[`exp_${exp.category}`] || settings.names.exp_other;
  return {
    kind: "expenses", type: "Payment", id: exp.id, date: exp.date,
    number: tagged("EXP", exp.id), party: "",
    reference: exp.paidTo,
    narration: joinNote(exp.categoryLabel, exp.paidTo && `paid to ${exp.paidTo}`, exp.note, exp.approvedByName && `approved by ${exp.approvedByName}`),
    amount: fromPaise(p),
    entries: [{ ledger, dr: true, amount: fromPaise(p) }, { ledger: moneyLedger(exp.paymentMode, settings), dr: false, amount: fromPaise(p) }],
  };
}

function refundVoucher(ref, settings) {
  const p = toPaise(ref.amount);
  if (p <= 0) return null;
  const party = partyName(ref, settings);
  return {
    kind: "refunds", type: "Payment", id: ref.refundId, date: ref.paidOutDate,
    number: tagged("RF", ref.refundId), party,
    reference: ref.receiptNumber,
    narration: joinNote(`Fee refund on receipt ${ref.receiptNumber}`, ref.studentName, ref.reason, ref.payoutReference && `ref ${ref.payoutReference}`),
    amount: fromPaise(p),
    entries: [{ ledger: party, dr: true, amount: fromPaise(p) }, { ledger: moneyLedger(ref.payoutMode, settings), dr: false, amount: fromPaise(p) }],
  };
}

function payrollVoucher(run, settings, issues) {
  const gross = toPaise(run.totals?.gross);
  if (gross <= 0) return null;
  const deductions = Math.max(0, toPaise(run.totals?.deductions));
  const payable = gross - deductions;
  const net = toPaise(run.totals?.net);
  const ym = `${run.year}-${String(run.month).padStart(2, "0")}`;
  if (net !== payable) {
    issues.push(`Payroll ${ym}: gross ₹${fromPaise(gross)} less deductions ₹${fromPaise(deductions)} is not the net ₹${fromPaise(net)}. Salary Payable is booked as gross less deductions.`);
  }
  const entries = [
    { ledger: settings.names.salaries, dr: true, amount: fromPaise(gross) },
    { ledger: settings.names.salaryPayable, dr: false, amount: fromPaise(payable) },
  ];
  if (deductions) entries.push({ ledger: settings.names.salaryDeductions, dr: false, amount: fromPaise(deductions) });
  return {
    kind: "payroll", type: "Journal", id: run.runId, date: lastDayOf(run.year, run.month),
    number: `PAYROLL-${ym}`, party: "",
    reference: ym,
    narration: joinNote(`Salaries for ${ym}`, `${run.totals?.employees || 0} staff`, `run ${run.status}`),
    amount: fromPaise(gross), entries,
  };
}

const TYPE_ORDER = { Sales: 0, "Credit Note": 1, Receipt: 2, Payment: 3, Journal: 4 };

/**
 * Pure. Vouchers for [from, to] from already-loaded records.
 * Returns { vouchers, issues } — issues are rows exported with a caveat.
 */
function buildVouchers(data, { from, to, kinds = KINDS, settings = resolveSettings() } = {}) {
  const want = new Set(kinds);
  const issues = [];
  const out = [];

  if (want.has("sales")) {
    for (const inv of data.invoices || []) {
      if (inv.voided) continue;
      if (inRange(inv.invoiceDate, from, to)) {
        const v = salesVoucher(inv, settings, issues);
        if (v) out.push(v);
      }
      out.push(...creditNoteVouchers(inv, settings, from, to));
    }
  }
  if (want.has("receipts")) {
    for (const p of data.payments || []) if (!p.reversed && inRange(p.paymentDate, from, to)) out.push(receiptVoucher(p, settings));
  }
  if (want.has("expenses")) {
    for (const e of data.expenses || []) if (e.status === "approved" && inRange(e.date, from, to)) out.push(expenseVoucher(e, settings));
  }
  if (want.has("refunds")) {
    for (const r of data.refunds || []) if (r.status === "paid" && inRange(r.paidOutDate, from, to)) out.push(refundVoucher(r, settings));
  }
  if (want.has("payroll")) {
    for (const run of data.runs || []) {
      if (!COUNTED_RUNS.has(run.status) || !run.year || !run.month) continue;
      if (inRange(lastDayOf(run.year, run.month), from, to)) out.push(payrollVoucher(run, settings, issues));
    }
  }

  const vouchers = out.filter(Boolean).sort((a, b) =>
    a.date.localeCompare(b.date) || TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || String(a.number).localeCompare(String(b.number)));
  return { vouchers, issues };
}

/** Every ledger the vouchers name, with the group it belongs under. */
function ledgersUsed(vouchers, settings) {
  const groupOf = new Map(LEDGERS.map(l => [settings.names[l.key], l.group]));
  const parties = new Set(vouchers.map(v => v.party).filter(Boolean));
  const used = new Map();
  for (const v of vouchers) {
    for (const e of v.entries) {
      if (used.has(e.ledger)) continue;
      used.set(e.ledger, groupOf.get(e.ledger) || (parties.has(e.ledger) ? PARTY_GROUP : "Suspense A/c"));
    }
  }
  return [...used.entries()].map(([name, group]) => ({ name, group })).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

const ddmmyyyy = iso => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : "");

/** Day-book rows: one per ledger line, the CSV's shape. */
function entriesOf(vouchers) {
  return vouchers.flatMap(v => v.entries.map(e => ({
    date: ddmmyyyy(v.date), voucherType: v.type, voucherNumber: v.number, ledger: e.ledger,
    debit: e.dr ? e.amount : "", credit: e.dr ? "" : e.amount, narration: v.narration, reference: v.reference,
  })));
}

// ── Tally XML (pure) ─────────────────────────────────────────────────────────

/** XML text: escaped, and no control characters (Tally rejects the whole file on one). */
function x(v) {
  // eslint-disable-next-line no-control-regex
  return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
const tallyDate = iso => iso.replace(/-/g, "");

function envelope(reportName, companyName, messages) {
  const company = companyName ? `<STATICVARIABLES><SVCURRENTCOMPANY>${x(companyName)}</SVCURRENTCOMPANY></STATICVARIABLES>` : "";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<ENVELOPE>",
    "<HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>",
    "<BODY><IMPORTDATA>",
    `<REQUESTDESC><REPORTNAME>${reportName}</REPORTNAME>${company}</REQUESTDESC>`,
    "<REQUESTDATA>",
    ...messages,
    "</REQUESTDATA>",
    "</IMPORTDATA></BODY>",
    "</ENVELOPE>",
    "",
  ].join("\r\n");
}

/**
 * Tally's sign rule: a debit is ISDEEMEDPOSITIVE Yes with a negative AMOUNT,
 * a credit is No with a positive one. Vouchers go in as accounting vouchers
 * (not item invoices), so a Sales voucher needs no stock items.
 */
function voucherXml(v) {
  const lines = v.entries.map(e => [
    "<ALLLEDGERENTRIES.LIST>",
    `<LEDGERNAME>${x(e.ledger)}</LEDGERNAME>`,
    `<ISDEEMEDPOSITIVE>${e.dr ? "Yes" : "No"}</ISDEEMEDPOSITIVE>`,
    `<ISPARTYLEDGER>${v.party && e.ledger === v.party ? "Yes" : "No"}</ISPARTYLEDGER>`,
    `<AMOUNT>${(e.dr ? -e.amount : e.amount).toFixed(2)}</AMOUNT>`,
    "</ALLLEDGERENTRIES.LIST>",
  ].join(""));
  return [
    '<TALLYMESSAGE xmlns:UDF="TallyUDF">',
    `<VOUCHER VCHTYPE="${x(v.type)}" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
    `<DATE>${tallyDate(v.date)}</DATE>`,
    `<EFFECTIVEDATE>${tallyDate(v.date)}</EFFECTIVEDATE>`,
    `<VOUCHERTYPENAME>${x(v.type)}</VOUCHERTYPENAME>`,
    `<VOUCHERNUMBER>${x(v.number)}</VOUCHERNUMBER>`,
    v.reference ? `<REFERENCE>${x(v.reference)}</REFERENCE>` : "",
    v.party ? `<PARTYLEDGERNAME>${x(v.party)}</PARTYLEDGERNAME>` : "",
    `<NARRATION>${x(v.narration)}</NARRATION>`,
    "<PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>",
    "<ISINVOICE>No</ISINVOICE>",
    ...lines,
    "</VOUCHER>",
    "</TALLYMESSAGE>",
  ].filter(Boolean).join("\r\n");
}

function toTallyXml(vouchers, { companyName = "" } = {}) {
  return envelope("Vouchers", companyName, vouchers.map(voucherXml));
}

/** Ledger masters, so every name in the vouchers file exists before it is imported. */
function toMastersXml(ledgers, { companyName = "" } = {}) {
  return envelope("All Masters", companyName, ledgers.map(l => [
    '<TALLYMESSAGE xmlns:UDF="TallyUDF">',
    `<LEDGER NAME="${x(l.name)}" ACTION="Create">`,
    `<NAME.LIST><NAME>${x(l.name)}</NAME></NAME.LIST>`,
    `<PARENT>${x(l.group)}</PARENT>`,
    "<ISBILLWISEON>No</ISBILLWISEON>",
    "</LEDGER>",
    "</TALLYMESSAGE>",
  ].join("\r\n")));
}

// ── The report ───────────────────────────────────────────────────────────────

const isRealDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

function resolveRange({ from, to } = {}, today = schoolToday()) {
  const start = isRealDate(from) ? from : `${today.slice(0, 7)}-01`;
  const end = isRealDate(to) ? to : today;
  if (start > end) throw new TallyError("The start date is after the end date.", 400, "BAD_RANGE");
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_DAYS) throw new TallyError(`Pick a range of ${MAX_DAYS} days or fewer.`, 400, "RANGE_TOO_LONG");
  return { from: start, to: end };
}

/** "sales,receipts" → ["sales", "receipts"]; nothing given means all. */
function resolveKinds(v) {
  if (v === undefined || v === null || v === "") return [...KINDS];
  const asked = String(v).split(",").map(s => s.trim()).filter(Boolean);
  const kinds = KINDS.filter(k => asked.includes(k));
  if (!kinds.length) throw new TallyError("Choose at least one kind of entry to export.", 400, "NO_KINDS");
  return kinds;
}

async function load(schoolId, { from, to }, kinds) {
  const want = new Set(kinds);
  const none = async () => [];
  const [invoices, payments, approved, refunds, runs] = await Promise.all([
    // Credit notes on an older invoice can fall in this range, so every live invoice is read.
    want.has("sales") ? billing.listInvoices({ schoolId, includeVoid: false }) : none(),
    want.has("receipts") ? billing.listPayments({ schoolId, from, to, includeReversed: false }) : none(),
    want.has("expenses") ? expenses.approvedBetween(schoolId, from, to) : none(),
    want.has("refunds") ? refundsSvc.paidBetween(schoolId, from, to) : none(),
    want.has("payroll") ? payroll.listRuns({ schoolId }) : none(),
  ]);
  return { invoices, payments, expenses: approved, refunds, runs };
}

/** Everything the Tally tab shows and every download is cut from. */
async function report(schoolId, { from, to, kinds } = {}) {
  const range = resolveRange({ from, to });
  const list = resolveKinds(kinds);
  const settings = await getSettings(schoolId);
  const data = await load(schoolId, range, list);
  const { vouchers, issues } = buildVouchers(data, { ...range, kinds: list, settings });

  const byType = new Map();
  for (const v of vouchers) {
    const t = byType.get(v.type) || { type: v.type, count: 0, paise: 0 };
    t.count++; t.paise += toPaise(v.amount);
    byType.set(v.type, t);
  }
  return {
    ...range,
    kinds: list,
    companyName: settings.companyName,
    partyMode: settings.partyMode,
    totals: {
      vouchers: vouchers.length,
      byType: [...byType.values()].map(t => ({ type: t.type, count: t.count, amount: fromPaise(t.paise) }))
        .sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type]),
    },
    vouchers: vouchers.map(v => ({
      id: v.id, kind: v.kind, type: v.type, date: v.date, number: v.number, party: v.party,
      reference: v.reference, narration: v.narration, amount: v.amount, entries: v.entries,
    })),
    entries: entriesOf(vouchers),
    ledgers: ledgersUsed(vouchers, settings),
    issues,
  };
}

module.exports = {
  TallyError, MAX_DAYS, KINDS, KIND_LABEL, LEDGERS, PARTY_MODES,
  resolveSettings, getSettings, describeSettings, saveSettings,
  resolveRange, resolveKinds, buildVouchers, ledgersUsed, entriesOf,
  toTallyXml, toMastersXml, report,
};
