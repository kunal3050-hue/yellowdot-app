/**
 * feeRefundService.js — Refunds · money paid back to a family
 * ─────────────────────────────────────────────────────────────────────────────
 * Collection: feeRefunds/{refundId}   (NOT the orphaned `financeRefunds`)
 *
 *   requested ──approve──▶ approved ──pay out──▶ paid
 *       │                     │
 *       └──────reject─────────┴──▶ rejected
 *
 * A refund always names the payment it returns money from, and can never take
 * back more than that payment brought in, counting every refund against it that
 * is not rejected. Someone with approve raising one has it approved on save
 * (as with expenses); everyone else waits for an owner or admin.
 *
 * What a refund does NOT do is touch the invoice. The bill stays what it was
 * and stays settled: the family was charged, paid, and then had some money
 * returned. If the bill itself was wrong, that is a credit note or a void in
 * Billing. A paid refund is subtracted from income in Expense & Profit by its
 * payout date (profitService).
 *
 * Billing's reversePayment refuses a payment that has a live refund, so a
 * refund can never point at a payment that no longer counts.
 */

const { db } = require("../firebaseAdmin");
const audit = require("./billingAuditService");
const { money, sumMoney, subtractMoney, today, isISODate, isPeriod, periodEnd } = require("./billingMoney");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const nowISO = () => new Date().toISOString();
const col = () => db.collection("feeRefunds");
const payCol = () => db.collection("feePayments");

const STATUSES = Object.freeze(["requested", "approved", "paid", "rejected"]);
const LIVE = new Set(["requested", "approved", "paid"]);
const PAYOUT_MODES = Object.freeze(["cash", "upi", "bank_transfer", "cheque", "other"]);

class RefundError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "RefundError";
    this.status = status;
    this.code = code;
  }
}
const invalid = m => new RefundError(m);
const notFound = m => new RefundError(m, 404, "NOT_FOUND");

function toRefund(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    refundId:       snap.id || d.refundId || "",
    paymentId:      d.paymentId || "",
    receiptNumber:  d.receiptNumber || "",
    invoiceId:      d.invoiceId || "",
    invoiceNumber:  d.invoiceNumber || "",
    studentId:      d.studentId || "",
    studentName:    d.studentName || "",
    familyId:       d.familyId || "",
    amount:         money(d.amount),
    reason:         d.reason || "",
    status:         STATUSES.includes(d.status) ? d.status : "requested",
    requestedBy:    d.requestedBy || "",
    requestedByName: d.requestedByName || "",
    requestedAt:    d.requestedAt || "",
    decidedBy:      d.decidedBy || "",
    decidedByName:  d.decidedByName || "",
    decidedAt:      d.decidedAt || "",
    rejectReason:   d.rejectReason || "",
    payoutMode:     d.payoutMode || "",
    payoutReference: d.payoutReference || "",
    paidOutDate:    d.paidOutDate || "",
    paidBy:         d.paidBy || "",
    paidAt:         d.paidAt || "",
    schoolId:       d.schoolId || "",
  };
}

async function list({ schoolId = SCHOOL_ID, status, month, studentId, paymentId } = {}) {
  const snap = await col().where("schoolId", "==", schoolId).get();
  return snap.docs.map(toRefund)
    .filter(r => !status || r.status === status)
    .filter(r => !studentId || r.studentId === studentId)
    .filter(r => !paymentId || r.paymentId === paymentId)
    .filter(r => !month || (r.paidOutDate || r.requestedAt || "").startsWith(month))
    .sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
}

async function get(refundId, { schoolId = SCHOOL_ID } = {}) {
  const snap = await col().doc(String(refundId || "x")).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Refund not found.");
  return toRefund(snap);
}

/** Paid refunds with a payout date in [from, to] — what Expense & Profit subtracts. */
async function paidBetween(schoolId, from, to) {
  const all = await list({ schoolId, status: "paid" });
  return all.filter(r => r.paidOutDate >= from && r.paidOutDate <= to);
}

/** How much of a payment can still be refunded. */
async function refundable(paymentId, { schoolId = SCHOOL_ID } = {}) {
  const pay = await payCol().doc(String(paymentId || "x")).get();
  if (!pay.exists || pay.data().schoolId !== schoolId) throw notFound("Payment not found.");
  const p = pay.data();
  const refunds = (await list({ schoolId, paymentId: pay.id })).filter(r => LIVE.has(r.status));
  return {
    paymentId: pay.id,
    amount: money(p.amount),
    reversed: p.reversed === true,
    alreadyRefunded: sumMoney(refunds, "amount"),
    available: p.reversed === true ? 0 : subtractMoney(money(p.amount), sumMoney(refunds, "amount")),
  };
}

/**
 * Raise a refund against a payment. Read and write in one transaction, so two
 * people refunding the same payment at once cannot together go over it.
 */
async function request(data = {}, { schoolId = SCHOOL_ID, actor = { id: "system", name: "" }, canApprove = false } = {}) {
  const amount = money(data.amount);
  if (amount <= 0) throw invalid("Refund amount must be above zero.");
  const reason = String(data.reason || "").trim();
  if (!reason) throw invalid("A refund needs a reason.");
  if (reason.length > 300) throw invalid("Reason cannot exceed 300 characters.");

  const payRef = payCol().doc(String(data.paymentId || "x"));
  const ref = col().doc();

  const doc = await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(payRef);
    if (!paySnap.exists || paySnap.data().schoolId !== schoolId) throw notFound("Payment not found.");
    const p = paySnap.data();
    if (p.reversed === true) throw invalid("This payment was reversed; there is nothing to refund.");

    const existing = await tx.get(col().where("paymentId", "==", paySnap.id));
    const used = sumMoney(existing.docs.map(d => d.data())
      .filter(d => d.schoolId === schoolId && LIVE.has(d.status)), "amount");
    const available = subtractMoney(money(p.amount), used);
    if (amount > available) {
      throw invalid(`At most ${available} of this payment can still be refunded.`);
    }

    const now = nowISO();
    const out = {
      refundId: ref.id,
      paymentId: paySnap.id,
      receiptNumber: p.receiptNumber || "",
      invoiceId: p.invoiceId || "",
      invoiceNumber: p.invoiceNumber || "",
      studentId: p.studentId || "",
      studentName: p.studentName || "",
      familyId: p.familyId || "",
      amount, reason,
      status: canApprove ? "approved" : "requested",
      requestedBy: actor.id, requestedByName: actor.name || "", requestedAt: now,
      decidedBy: canApprove ? actor.id : "", decidedByName: canApprove ? (actor.name || "") : "",
      decidedAt: canApprove ? now : "",
      rejectReason: "", payoutMode: "", payoutReference: "", paidOutDate: "", paidBy: "", paidAt: "",
      schoolId,
    };
    tx.set(ref, out);
    audit.logInTransaction(tx, {
      schoolId, centerId: p.centerId || "", actorUserId: actor.id,
      action: audit.ACTIONS.REFUND_REQUEST,
      entityType: "feeRefund", entityId: ref.id, amount, reason,
      meta: { paymentId: paySnap.id, receiptNumber: p.receiptNumber || "", autoApproved: canApprove },
    });
    return out;
  });
  return toRefund(doc);
}

/** Move a refund between states inside a transaction, with its audit row. */
async function _transition(refundId, { schoolId, actor }, fn) {
  const ref = col().doc(String(refundId || "x"));
  const doc = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Refund not found.");
    const before = toRefund(snap);
    const { updates, action, reason, meta } = fn(before);
    tx.update(ref, updates);
    audit.logInTransaction(tx, {
      schoolId, actorUserId: actor.id, action,
      entityType: "feeRefund", entityId: snap.id, amount: before.amount, reason: reason || "",
      before: { status: before.status }, after: { status: updates.status || before.status },
      meta: meta || {},
    });
    return { ...snap.data(), ...updates };
  });
  return toRefund({ ...doc, refundId });
}

async function approve(refundId, { schoolId = SCHOOL_ID, actor = { id: "system", name: "" } } = {}) {
  return _transition(refundId, { schoolId, actor }, (r) => {
    if (r.status !== "requested") throw invalid(`This refund is ${r.status}; only a requested refund can be approved.`);
    return {
      action: audit.ACTIONS.REFUND_APPROVE,
      updates: { status: "approved", decidedBy: actor.id, decidedByName: actor.name || "", decidedAt: nowISO() },
    };
  });
}

async function reject(refundId, reason, { schoolId = SCHOOL_ID, actor = { id: "system", name: "" } } = {}) {
  const why = String(reason || "").trim();
  if (!why) throw invalid("Rejecting a refund needs a reason.");
  return _transition(refundId, { schoolId, actor }, (r) => {
    if (!["requested", "approved"].includes(r.status)) throw invalid(`This refund is ${r.status} and cannot be rejected.`);
    return {
      action: audit.ACTIONS.REFUND_REJECT, reason: why,
      updates: { status: "rejected", rejectReason: why.slice(0, 300), decidedBy: actor.id, decidedByName: actor.name || "", decidedAt: nowISO() },
    };
  });
}

/** Record that the money has gone back to the family. */
async function markPaid(refundId, data = {}, { schoolId = SCHOOL_ID, actor = { id: "system", name: "" } } = {}) {
  const mode = String(data.payoutMode || "").trim();
  if (!PAYOUT_MODES.includes(mode)) throw invalid(`Payout mode must be one of: ${PAYOUT_MODES.join(", ")}.`);
  const reference = String(data.payoutReference || "").trim().slice(0, 80);
  if (mode !== "cash" && !reference) throw invalid("A non-cash refund needs a reference (UTR, cheque number or transaction id).");
  const date = String(data.paidOutDate || today()).trim();
  if (!isISODate(date)) throw invalid("Payout date must be YYYY-MM-DD.");
  if (date > today()) throw invalid("Payout date cannot be in the future.");

  return _transition(refundId, { schoolId, actor }, (r) => {
    if (r.status !== "approved") throw invalid(r.status === "requested"
      ? "This refund has not been approved yet."
      : `This refund is ${r.status}.`);
    return {
      action: audit.ACTIONS.REFUND_PAY,
      meta: { payoutMode: mode, payoutReference: reference, paidOutDate: date },
      updates: { status: "paid", payoutMode: mode, payoutReference: reference, paidOutDate: date, paidBy: actor.id, paidAt: nowISO() },
    };
  });
}

/** Totals for the Refunds tab header. */
function summarise(refunds, month) {
  const by = s => refunds.filter(r => r.status === s);
  const paidThisMonth = month && isPeriod(month)
    ? by("paid").filter(r => r.paidOutDate >= `${month}-01` && r.paidOutDate <= periodEnd(month))
    : [];
  return {
    requested: { count: by("requested").length, total: sumMoney(by("requested"), "amount") },
    approved:  { count: by("approved").length,  total: sumMoney(by("approved"), "amount") },
    paidThisMonth: { count: paidThisMonth.length, total: sumMoney(paidThisMonth, "amount") },
  };
}

module.exports = {
  RefundError, STATUSES, PAYOUT_MODES,
  list, get, paidBetween, refundable, request, approve, reject, markPaid, summarise, toRefund,
};
