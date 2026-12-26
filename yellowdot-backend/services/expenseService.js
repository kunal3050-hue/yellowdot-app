/**
 * expenseService.js — Expense & Profit · the school's expenses
 * ─────────────────────────────────────────────────────────────────────────────
 *   expenses/{id}        — one expense: date, month, category, amount, paidTo,
 *                          paymentMode, note, receipt, status, who and when
 *   expenseAuditLog/{id} — every create, edit, approve, reject, delete and
 *                          receipt change, with before/after
 *
 * Neither name is one of the twelve orphaned finance collections (invoices,
 * payments, ledgerEntries, …): their old documents must never be read as new.
 *
 * ── Approval ──────────────────────────────────────────────────────────────────
 * An expense is pending until someone holding expense_profit.approve approves
 * it, and only approved expenses count towards totals and profit. An approver's
 * own expense is approved on save, or a single-owner school could never
 * approve anything. Without approve, a person may edit or delete only their
 * own expense, and only while it is pending or rejected; editing a rejected
 * one sends it back for approval.
 *
 * ── Money and dates ───────────────────────────────────────────────────────────
 * Totals are summed in integer paise (billingMoney.sumMoney), and dates are
 * local-time YYYY-MM-DD strings, both carried over from Billing for the
 * reasons written up in billingMoney.js. Every lookup by id checks schoolId;
 * another school's expense is "not found".
 */

const { db } = require("../firebaseAdmin");
const store = require("./privateFileStore");
const { money, sumMoney, today, isPeriod, isISODate } = require("./billingMoney");

const col   = () => db.collection("expenses");
const audit = () => db.collection("expenseAuditLog");

const CATEGORIES = [
  { id: "rent",          label: "Rent" },
  { id: "utilities",     label: "Electricity & water" },
  { id: "internet",      label: "Internet & phone" },
  { id: "teaching",      label: "Teaching materials" },
  { id: "stationery",    label: "Stationery & printing" },
  { id: "food",          label: "Food & snacks" },
  { id: "cleaning",      label: "Cleaning & housekeeping" },
  { id: "repairs",       label: "Repairs & maintenance" },
  { id: "transport",     label: "Transport & fuel" },
  { id: "marketing",     label: "Marketing" },
  { id: "events",        label: "Events & celebrations" },
  { id: "equipment",     label: "Equipment & furniture" },
  { id: "software",      label: "Software & subscriptions" },
  { id: "professional",  label: "Professional fees" },
  { id: "taxes",         label: "Taxes & licences" },
  { id: "other",         label: "Other" },
];
const CATEGORY_IDS = new Set(CATEGORIES.map(c => c.id));
const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]));

const PAYMENT_MODES = [
  { id: "cash",   label: "Cash" },
  { id: "upi",    label: "UPI" },
  { id: "bank",   label: "Bank transfer" },
  { id: "card",   label: "Card" },
  { id: "cheque", label: "Cheque" },
];
const MODE_IDS = new Set(PAYMENT_MODES.map(m => m.id));

const STATUSES = ["pending", "approved", "rejected"];

const MAX_AMOUNT        = 10_000_000;        // ₹1 crore: a typo guard, not a policy
const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

class ExpenseError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "ExpenseError";
    this.status = status;
    this.code = code;
  }
}
const invalid = msg => new ExpenseError(msg, 400, "INVALID");

/** A real calendar date, not only the right shape: 2026-02-30 is refused. */
function isRealDate(v) {
  if (!isISODate(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const nowISO = () => new Date().toISOString();

function toExpense(id, d) {
  return {
    id,
    date:         d.date || "",
    month:        d.month || "",
    category:     d.category || "other",
    categoryLabel: CATEGORY_LABEL[d.category] || "Other",
    amount:       money(d.amount),
    paidTo:       d.paidTo || "",
    paymentMode:  d.paymentMode || "cash",
    note:         d.note || "",
    receipt:      d.receipt ? { fileName: d.receipt.fileName, contentType: d.receipt.contentType, size: d.receipt.size } : null,
    status:       d.status || "pending",
    rejectReason: d.rejectReason || "",
    centerId:     d.centerId || "",
    createdBy:    d.createdBy || "",
    createdByName: d.createdByName || "",
    approvedBy:   d.approvedBy || "",
    approvedByName: d.approvedByName || "",
    approvedAt:   d.approvedAt || "",
    rejectedBy:   d.rejectedBy || "",
    rejectedByName: d.rejectedByName || "",
    createdAt:    d.createdAt || "",
    updatedAt:    d.updatedAt || "",
  };
}

/** The fields a person may set, validated. `partial` allows leaving some out (edit). */
function cleanInput(data = {}, { partial = false } = {}) {
  const out = {};
  const has = k => data[k] !== undefined;

  if (!partial || has("date")) {
    const date = String(data.date ?? "").trim();
    if (!isRealDate(date)) throw invalid("Choose the date the money was spent.");
    if (date > today()) throw invalid("An expense cannot be dated in the future.");
    out.date = date;
    out.month = date.slice(0, 7);
  }
  if (!partial || has("category")) {
    if (!CATEGORY_IDS.has(data.category)) throw invalid("Choose a category.");
    out.category = data.category;
  }
  if (!partial || has("amount")) {
    const raw = typeof data.amount === "string" ? data.amount.replace(/[,₹\s]/g, "") : data.amount;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) throw invalid("Enter an amount above zero.");
    if (n > MAX_AMOUNT) throw invalid("That amount is too large. Check it and try again.");
    if (Math.round(n * 100) !== Math.round(n * 100 * 1000) / 1000) throw invalid("Use at most two decimal places.");
    out.amount = money(n);
  }
  if (!partial || has("paymentMode")) {
    const mode = data.paymentMode || "cash";
    if (!MODE_IDS.has(mode)) throw invalid("Choose how it was paid.");
    out.paymentMode = mode;
  }
  if (!partial || has("paidTo")) out.paidTo = text(data.paidTo, 100);
  if (!partial || has("note"))   out.note   = text(data.note, 500);
  return out;
}

/** The expense document, or a 404 if it is missing or another school's. */
async function owned(schoolId, id) {
  if (!id || typeof id !== "string" || id.includes("/")) throw new ExpenseError("Expense not found.", 404, "NOT_FOUND");
  const snap = await col().doc(id).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new ExpenseError("Expense not found.", 404, "NOT_FOUND");
  return snap;
}

async function log(schoolId, expenseId, action, actor, before, after) {
  const pick = d => (d ? {
    date: d.date, category: d.category, amount: d.amount, paidTo: d.paidTo,
    paymentMode: d.paymentMode, note: d.note, status: d.status,
    receipt: d.receipt ? d.receipt.fileName : null,
  } : null);
  await audit().add({
    schoolId, expenseId, action,
    before: pick(before), after: pick(after),
    by: actor.id, byName: actor.name || "", at: nowISO(),
  });
}

/**
 * Whether this person may change (edit, delete, attach a receipt to) this
 * expense. Approvers may change any; anyone else only their own, unapproved.
 */
function assertMayChange(d, { actor, canApprove }, verb) {
  if (canApprove) return;
  if (d.createdBy !== actor.id) throw new ExpenseError(`You can ${verb} only expenses you added.`, 403, "FORBIDDEN");
  if (d.status === "approved") throw new ExpenseError(`This expense is approved. Ask an owner or admin to ${verb} it.`, 403, "FORBIDDEN");
}

// ── Reads ────────────────────────────────────────────────────────────────────

/**
 * Expenses for a school, newest first. Filters: month (YYYY-MM), category,
 * status, centerId. Month uses two equality filters, which need no composite
 * index; everything else is filtered here.
 */
async function list(schoolId, { month, category, status, centerId } = {}) {
  if (month !== undefined && month !== "" && !isPeriod(month)) throw invalid("Month must be YYYY-MM.");
  let q = col().where("schoolId", "==", schoolId);
  if (month) q = q.where("month", "==", month);
  const snap = await q.get();
  let rows = snap.docs.map(s => toExpense(s.id, s.data()));
  if (category) rows = rows.filter(r => r.category === category);
  if (status)   rows = rows.filter(r => r.status === status);
  if (centerId) rows = rows.filter(r => !r.centerId || r.centerId === centerId);
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

async function get(schoolId, id) {
  const snap = await owned(schoolId, id);
  return toExpense(snap.id, snap.data());
}

/** Approved totals for one month, by category, plus what is still waiting. */
function summarise(rows) {
  const approved = rows.filter(r => r.status === "approved");
  const pending  = rows.filter(r => r.status === "pending");
  const byCategory = CATEGORIES
    .map(c => {
      const inCat = approved.filter(r => r.category === c.id);
      return { category: c.id, label: c.label, count: inCat.length, total: sumMoney(inCat, "amount") };
    })
    .filter(c => c.count > 0)
    .sort((a, b) => b.total - a.total);
  return {
    approvedTotal: sumMoney(approved, "amount"),
    approvedCount: approved.length,
    pendingTotal:  sumMoney(pending, "amount"),
    pendingCount:  pending.length,
    rejectedCount: rows.filter(r => r.status === "rejected").length,
    byCategory,
  };
}

async function monthSummary(schoolId, month) {
  if (!isPeriod(month)) throw invalid("Month must be YYYY-MM.");
  return { month, ...summarise(await list(schoolId, { month })) };
}

/** Approved expenses dated from..to inclusive (YYYY-MM-DD), for profit. */
async function approvedBetween(schoolId, from, to) {
  const snap = await col().where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(s => toExpense(s.id, s.data()))
    .filter(r => r.status === "approved" && r.date >= from && r.date <= to);
}

// ── Writes ───────────────────────────────────────────────────────────────────

async function create(schoolId, data, { actor, canApprove = false, centerId = "" }) {
  const fields = cleanInput(data);
  const now = nowISO();
  const doc = {
    ...fields,
    schoolId,
    centerId: centerId || "",
    receipt: null,
    status: canApprove ? "approved" : "pending",
    rejectReason: "",
    createdBy: actor.id, createdByName: actor.name || "",
    approvedBy:   canApprove ? actor.id : "",
    approvedByName: canApprove ? (actor.name || "") : "",
    approvedAt:   canApprove ? now : "",
    rejectedBy: "", rejectedByName: "",
    createdAt: now, updatedAt: now,
  };
  const ref = col().doc();
  await ref.set(doc);
  await log(schoolId, ref.id, "create", actor, null, doc);
  return toExpense(ref.id, doc);
}

async function update(schoolId, id, data, { actor, canApprove = false }) {
  const fields = cleanInput(data, { partial: true });
  if (Object.keys(fields).length === 0) throw invalid("Nothing to change.");
  return db.runTransaction(async tx => {
    const ref = col().doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw new ExpenseError("Expense not found.", 404, "NOT_FOUND");
    const before = snap.data();
    assertMayChange(before, { actor, canApprove }, "edit");

    const updates = { ...fields, updatedAt: nowISO() };
    // Someone without approve correcting a rejected expense sends it back.
    if (!canApprove && before.status === "rejected") {
      updates.status = "pending";
      updates.rejectReason = "";
      updates.rejectedBy = "";
      updates.rejectedByName = "";
    }
    tx.update(ref, updates);
    const after = { ...before, ...updates };
    await log(schoolId, id, "edit", actor, before, after);
    return toExpense(id, after);
  });
}

async function approve(schoolId, id, { actor }) {
  return db.runTransaction(async tx => {
    const ref = col().doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw new ExpenseError("Expense not found.", 404, "NOT_FOUND");
    const before = snap.data();
    if (before.status === "approved") throw new ExpenseError("This expense is already approved.", 409, "ALREADY_APPROVED");
    const now = nowISO();
    const updates = {
      status: "approved", approvedBy: actor.id, approvedByName: actor.name || "", approvedAt: now,
      rejectReason: "", rejectedBy: "", rejectedByName: "", updatedAt: now,
    };
    tx.update(ref, updates);
    const after = { ...before, ...updates };
    await log(schoolId, id, "approve", actor, before, after);
    return toExpense(id, after);
  });
}

async function reject(schoolId, id, reason, { actor }) {
  const why = text(reason, 300);
  if (!why) throw invalid("Say why the expense is rejected.");
  return db.runTransaction(async tx => {
    const ref = col().doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw new ExpenseError("Expense not found.", 404, "NOT_FOUND");
    const before = snap.data();
    if (before.status !== "pending") {
      throw new ExpenseError("Only a pending expense can be rejected. Edit or delete an approved one instead.", 409, "NOT_PENDING");
    }
    const updates = {
      status: "rejected", rejectReason: why, rejectedBy: actor.id, rejectedByName: actor.name || "", updatedAt: nowISO(),
    };
    tx.update(ref, updates);
    const after = { ...before, ...updates };
    await log(schoolId, id, "reject", actor, before, after);
    return toExpense(id, after);
  });
}

/** Deletes the expense and its receipt. The audit log keeps what it was. */
async function remove(schoolId, id, { actor, canApprove = false }) {
  const snap = await owned(schoolId, id);
  const before = snap.data();
  assertMayChange(before, { actor, canApprove }, "delete");
  await col().doc(id).delete();
  if (before.receipt?.path) await store.remove(before.receipt.path).catch(() => {});
  await log(schoolId, id, "delete", actor, before, null);
  return { id, deleted: true };
}

// ── Receipts ─────────────────────────────────────────────────────────────────

/** What the file really is, from its first bytes; the browser's word is never trusted. */
function sniff(buf) {
  const starts = (...bytes) => bytes.every((b, i) => buf[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46)) return { contentType: "application/pdf", ext: "pdf" };
  if (starts(0xff, 0xd8, 0xff))       return { contentType: "image/jpeg", ext: "jpg" };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { contentType: "image/png", ext: "png" };
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP")
    return { contentType: "image/webp", ext: "webp" };
  return null;
}

function cleanName(name, ext) {
  const base = String(name || "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g, " ")
    .replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/\s+/g, " ").trim().slice(0, 100);
  return `${base || "receipt"}.${ext}`;
}

async function attachReceipt(schoolId, id, buffer, fileName, { actor, canApprove = false }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw invalid("Choose a receipt to upload.");
  if (buffer.length > MAX_RECEIPT_BYTES) throw new ExpenseError("The receipt is too large. The limit is 5 MB.", 413, "TOO_LARGE");
  const kind = sniff(buffer);
  if (!kind) throw invalid("A receipt must be a photo (JPG, PNG, WebP) or a PDF.");

  const snap = await owned(schoolId, id);
  const before = snap.data();
  assertMayChange(before, { actor, canApprove }, "change");

  const path = `expense-receipts/${schoolId}/${id}.${kind.ext}`;
  await store.save(path, buffer, kind.contentType);
  if (before.receipt?.path && before.receipt.path !== path) await store.remove(before.receipt.path).catch(() => {});

  const receipt = { path, fileName: cleanName(fileName, kind.ext), contentType: kind.contentType, size: buffer.length };
  const updates = { receipt, updatedAt: nowISO() };
  await col().doc(id).update(updates);
  const after = { ...before, ...updates };
  await log(schoolId, id, "receipt_added", actor, before, after);
  return toExpense(id, after);
}

async function openReceipt(schoolId, id) {
  const d = (await owned(schoolId, id)).data();
  if (!d.receipt?.path) throw new ExpenseError("This expense has no receipt.", 404, "NO_RECEIPT");
  return { fileName: d.receipt.fileName, contentType: d.receipt.contentType, buffer: await store.read(d.receipt.path) };
}

async function removeReceipt(schoolId, id, { actor, canApprove = false }) {
  const snap = await owned(schoolId, id);
  const before = snap.data();
  assertMayChange(before, { actor, canApprove }, "change");
  if (!before.receipt?.path) throw new ExpenseError("This expense has no receipt.", 404, "NO_RECEIPT");
  await store.remove(before.receipt.path);
  const updates = { receipt: null, updatedAt: nowISO() };
  await col().doc(id).update(updates);
  const after = { ...before, ...updates };
  await log(schoolId, id, "receipt_removed", actor, before, after);
  return toExpense(id, after);
}

/** The audit trail for one expense, newest first. */
async function history(schoolId, id) {
  await owned(schoolId, id);
  const snap = await audit().where("schoolId", "==", schoolId).where("expenseId", "==", id).get();
  return snap.docs
    .map(s => ({ id: s.id, ...s.data() }))
    .sort((a, b) => (b.at || "").localeCompare(a.at || ""))
    .map(({ action, by, byName, at, before, after }) => ({ action, by, byName, at, before, after }));
}

module.exports = {
  CATEGORIES, PAYMENT_MODES, STATUSES, MAX_AMOUNT, MAX_RECEIPT_BYTES,
  ExpenseError, isRealDate, cleanInput, summarise,
  list, get, monthSummary, approvedBetween, history,
  create, update, approve, reject, remove,
  attachReceipt, openReceipt, removeReceipt,
};
