/**
 * franchiseService.js — Franchise Management · register, totals, royalty statements
 * ─────────────────────────────────────────────────────────────────────────────
 *   franchises/{orgId}__{schoolId}     one agreement per school and head office
 *     orgId, schoolId, ownerName, ownerPhone, ownerEmail, territory,
 *     franchiseFee, startDate, endDate, status (active | ended),
 *     terms { method, rate, minimum, gstPercent }, notes (head office only),
 *     agreement { path, fileName, contentType, size, uploadedAt } | null,
 *     issuedCount — how many statements were ever issued (see issue())
 *
 *   royaltyStatements/{orgId}__{schoolId}__{period}
 *     draft ──issue──▶ issued ◀──▶ paid
 *     A draft follows the school's records each time the month is prepared.
 *     Once issued, its figures never change: a later fee correction in that
 *     month is added to or taken off the next statement (`corrections`).
 *
 *   franchiseCounters/{orgId} { statements }   statement numbers
 *   franchiseAuditLog/{id}                     who changed terms, issued, marked paid
 *
 * What head office may see of a school is `centreTotals` and the statement
 * figures: counts and sums. No child, parent or staff name, no salary, no
 * expense, no profit. Every object sent out is built field by field so a new
 * field in a source service cannot leak through.
 *
 * Callers pass `org` from req.user.franchiseOrg, built by authMiddleware on
 * every request. A school outside org.schoolIds is refused here.
 */

const { db } = require("../firebaseAdmin");
const { FranchiseError } = require("./franchiseOrgService");
const calc = require("./franchiseRoyalty");
const { money, sumMoney, isISODate, isPeriod, periodEnd } = require("./billingMoney");
const { schoolToday } = require("../utils/schoolDate");
const billing = require("./billingService");
const refundsSvc = require("./feeRefundService");
const reports = require("./reportCenterService");
const batches = require("./batchService");
const store = require("./privateFileStore");
const { sniff, cleanName } = require("./studentDocumentService");

const RENEWAL_DAYS = 90;          // start reminding this long before the end date
const CORRECTION_MONTHS = 12;     // how far back a fee correction is picked up
const AT_ONCE = 4;                // schools read side by side
const MAX_AGREEMENT_BYTES = 10 * 1024 * 1024;
const PAY_MODES = Object.freeze(["bank_transfer", "upi", "cheque", "cash", "other"]);

const col = () => db.collection("franchises");
const stCol = () => db.collection("royaltyStatements");
const nowISO = () => new Date().toISOString();
const idOf = (orgId, schoolId) => `${orgId}__${schoolId}`;
const notFound = what => new FranchiseError(`${what} not found.`, 404, "NOT_FOUND");
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function audit(action, { orgId, schoolId = "", actor, details = {} }) {
  try {
    await db.collection("franchiseAuditLog").add({
      orgId, schoolId, action, actorId: actor?.userId || "", actorEmail: actor?.email || "", details, createdAt: nowISO(),
    });
  } catch (e) { console.warn(`[franchise] audit write failed (${action}):`, e.message); }
}

/** Run `fn` over a list, a few at a time, keeping the order. */
async function inTurn(list, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, async () => {
    while (next < list.length) { const i = next++; out[i] = await fn(list[i]); }
  }));
  return out;
}

async function schoolNames(schoolIds) {
  const snaps = await Promise.all(schoolIds.map(id => db.collection("tenants").doc(id).get()));
  return new Map(schoolIds.map((id, i) => {
    const t = snaps[i].exists ? snaps[i].data() : {};
    return [id, { name: t.schoolName || t.name || id, city: t.city || "" }];
  }));
}

// ── Register ─────────────────────────────────────────────────────────────────

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** ended | expired | due (within RENEWAL_DAYS) | ok */
function renewalOf({ status, endDate }, today = schoolToday()) {
  if (status === "ended") return { state: "ended", daysLeft: null };
  if (!endDate) return { state: "ok", daysLeft: null };
  const daysLeft = daysBetween(today, endDate);
  return { state: daysLeft < 0 ? "expired" : daysLeft <= RENEWAL_DAYS ? "due" : "ok", daysLeft };
}

const termsOf = t => ({
  method: calc.METHODS.includes(t?.method) ? t.method : "percent",
  rate: money(t?.rate), minimum: money(t?.minimum), gstPercent: money(t?.gstPercent),
});

function shape(id, d) {
  return {
    franchiseId: id, orgId: d.orgId, schoolId: d.schoolId,
    ownerName: d.ownerName || "", ownerPhone: d.ownerPhone || "", ownerEmail: d.ownerEmail || "",
    territory: d.territory || "", franchiseFee: money(d.franchiseFee),
    startDate: d.startDate || "", endDate: d.endDate || "", status: d.status === "ended" ? "ended" : "active",
    terms: termsOf(d.terms), notes: d.notes || "",
    agreement: d.agreement ? { fileName: d.agreement.fileName, size: d.agreement.size, uploadedAt: d.agreement.uploadedAt } : null,
    renewal: renewalOf(d), updatedAt: d.updatedAt || "",
  };
}

/** isISODate checks the shape; this also refuses 31 February. */
const isRealDate = s => isISODate(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

function amount(v, label, max = 1e9) {
  if (v === undefined || v === null || v === "") return 0;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  if (!Number.isFinite(n) || n < 0 || n > max) throw new FranchiseError(`${label} must be a number from 0 to ${max}.`);
  return money(n);
}

function clean(input = {}) {
  const t = input.terms || {};
  if (!calc.METHODS.includes(t.method)) throw new FranchiseError("Pick how the royalty is worked out.");
  const terms = {
    method: t.method,
    rate: amount(t.rate, t.method === "percent" ? "The royalty percentage" : "The royalty amount", t.method === "percent" ? 100 : 1e8),
    minimum: t.method === "fixed" ? 0 : amount(t.minimum, "The minimum royalty", 1e8),
    gstPercent: amount(t.gstPercent, "GST on the royalty", 40),
  };
  if (!terms.rate && !terms.minimum) throw new FranchiseError("Enter the royalty rate or a minimum.");
  const data = {
    ownerName: str(input.ownerName, 100), ownerPhone: str(input.ownerPhone, 20), ownerEmail: str(input.ownerEmail, 120).toLowerCase(),
    territory: str(input.territory, 200), notes: str(input.notes, 2000),
    franchiseFee: amount(input.franchiseFee, "The franchise fee"),
    startDate: str(input.startDate, 10), endDate: str(input.endDate, 10),
    status: input.status === "ended" ? "ended" : "active",
    terms,
  };
  if (!data.ownerName) throw new FranchiseError("Enter the franchise owner's name.");
  if (!isRealDate(data.startDate)) throw new FranchiseError("Enter the agreement's start date.");
  if (!isRealDate(data.endDate)) throw new FranchiseError("Enter the agreement's end date.");
  if (data.endDate <= data.startDate) throw new FranchiseError("The end date must be after the start date.");
  return data;
}

/** The register entry, only if it belongs to this head office. */
async function owned(org, franchiseId) {
  const snap = await col().doc(String(franchiseId || "x")).get();
  if (!snap.exists || snap.data().orgId !== org.orgId) throw notFound("Franchise");
  return { id: snap.id, data: snap.data() };
}

async function entriesOf(orgId) {
  const snap = await col().where("orgId", "==", orgId).get();
  return snap.docs.map(d => ({ id: d.id, data: d.data() }));
}

async function register(org) {
  const entries = await entriesOf(org.orgId);
  const names = await schoolNames([...new Set([...org.schoolIds, ...entries.map(e => e.data.schoolId)])]);
  const have = new Set(entries.map(e => e.data.schoolId));
  return {
    org: { name: org.name },
    franchises: entries
      .map(e => ({ ...shape(e.id, e.data), ...names.get(e.data.schoolId), linked: org.schoolIds.includes(e.data.schoolId) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    unregistered: org.schoolIds.filter(id => !have.has(id)).map(id => ({ schoolId: id, ...names.get(id) })),
  };
}

async function createFranchise(org, input, actor) {
  const schoolId = str(input?.schoolId, 64);
  if (!org.schoolIds.includes(schoolId)) throw new FranchiseError("That school is not linked to your head office. Ask KUE BOXS Care to link it.", 403, "NOT_LINKED");
  const data = clean(input);
  const now = nowISO();
  const id = idOf(org.orgId, schoolId);
  const doc = { ...data, orgId: org.orgId, schoolId, agreement: null, issuedCount: 0, createdAt: now, createdBy: actor.userId, updatedAt: now, updatedBy: actor.userId };
  try { await col().doc(id).create(doc); }
  catch (e) {
    if (e.code === 6 || e.code === "already-exists") throw new FranchiseError("This school is already in the register.", 409, "DUPLICATE");
    throw e;
  }
  await audit("FRANCHISE_ADDED", { orgId: org.orgId, schoolId, actor, details: { terms: data.terms } });
  return shape(id, doc);
}

async function updateFranchise(org, franchiseId, input, actor) {
  const { id, data: before } = await owned(org, franchiseId);
  const data = clean(input);
  await col().doc(id).update({ ...data, updatedAt: nowISO(), updatedBy: actor.userId });
  await audit("FRANCHISE_CHANGED", { orgId: org.orgId, schoolId: before.schoolId, actor, details: { termsBefore: termsOf(before.terms), termsAfter: data.terms } });
  return shape(id, { ...before, ...data });
}

async function saveAgreement(org, franchiseId, { buffer, fileName }, actor) {
  const { id, data } = await owned(org, franchiseId);
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new FranchiseError("Choose a file first.");
  const kind = sniff(buffer);
  if (!kind) throw new FranchiseError("Use a PDF, a photo or a Word file.", 415, "BAD_FILE");
  // A new path each time, so a failed save never damages the file it replaces.
  const path = `franchise-agreements/${org.orgId}/${data.schoolId}/${Date.now()}.${kind.ext}`;
  await store.save(path, buffer, kind.contentType);
  const agreement = { path, fileName: cleanName(fileName, "Franchise agreement", kind.ext), contentType: kind.contentType, size: buffer.length, uploadedAt: nowISO() };
  await col().doc(id).update({ agreement, updatedAt: nowISO(), updatedBy: actor.userId });
  if (data.agreement?.path) await store.remove(data.agreement.path).catch(e => console.warn("[franchise] old agreement not removed:", e.message));
  await audit("AGREEMENT_UPLOADED", { orgId: org.orgId, schoolId: data.schoolId, actor, details: { fileName: agreement.fileName } });
  return { fileName: agreement.fileName, size: agreement.size, uploadedAt: agreement.uploadedAt };
}

async function fileOf(data) {
  if (!data.agreement?.path) throw notFound("Agreement");
  return { buffer: await store.read(data.agreement.path), contentType: data.agreement.contentType, fileName: data.agreement.fileName };
}
const openAgreement = async (org, franchiseId) => fileOf((await owned(org, franchiseId)).data);

// ── Totals ───────────────────────────────────────────────────────────────────

async function section(name, errors, fn) {
  try { return await fn(); }
  catch (e) { errors.push(name); console.warn(`[franchise] ${name} failed: ${e?.message}`); return null; }
}

/** One school's counts and sums for a month. This object IS what head office may see. */
async function centreTotals(schoolId, { month, from, to, isCurrent }) {
  const errors = [];
  const [people, attendance, fees] = await Promise.all([
    section("children", errors, async () => {
      const [a, groups] = await Promise.all([reports.admissions(schoolId, { from, to }), batches.list(schoolId)]);
      const capacity = groups.filter(b => b.status !== "Inactive").reduce((t, b) => t + (b.capacity || 0), 0);
      return {
        children: { enrolled: a.totals.enrolled, joined: a.totals.joined, capacity: capacity || null },
        admissions: { enquiries: a.funnel.received, admitted: a.funnel.admittedInPeriod ?? a.funnel.admitted },
      };
    }),
    section("attendance", errors, async () => {
      const m = await reports.studentAttendance(schoolId, { from, to });
      const today = isCurrent ? m.byDay.find(d => d.date === to) : null;
      return { monthRate: m.totals.marked ? m.totals.rate : null, todayRate: today ? today.rate : null };
    }),
    section("fees", errors, async () => {
      const f = await reports.fees(schoolId, { period: month });
      return { billed: f.month.billed, collected: f.month.collected, outstanding: f.totals.outstanding, overdue: f.totals.overdueAmount };
    }),
  ]);
  return { schoolId, children: people?.children || null, admissions: people?.admissions || null, attendance, fees, errors };
}

async function overview(org, month, today = schoolToday()) {
  const m = month || today.slice(0, 7);
  if (!isPeriod(m)) throw new FranchiseError("Pick a month as YYYY-MM.", 400, "BAD_PERIOD");
  if (m > today.slice(0, 7)) throw new FranchiseError("That month has not started yet.", 400, "FUTURE_MONTH");
  const isCurrent = m === today.slice(0, 7);
  const range = { month: m, from: `${m}-01`, to: isCurrent ? today : periodEnd(m), isCurrent };
  const names = await schoolNames(org.schoolIds);
  const centres = (await inTurn(org.schoolIds, id => centreTotals(id, range)))
    .map(c => ({ ...c, ...names.get(c.schoolId) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const sum = pick => {
    const v = centres.map(pick).filter(n => typeof n === "number");
    return v.length ? sumMoney(v.map(n => ({ n })), "n") : null;
  };
  return {
    ...range, centres,
    totals: {
      centres: centres.length, enrolled: sum(c => c.children?.enrolled), joined: sum(c => c.children?.joined),
      billed: sum(c => c.fees?.billed), collected: sum(c => c.fees?.collected),
      outstanding: sum(c => c.fees?.outstanding), overdue: sum(c => c.fees?.overdue),
      enquiries: sum(c => c.admissions?.enquiries), admitted: sum(c => c.admissions?.admitted),
    },
  };
}

// ── Royalty statements ───────────────────────────────────────────────────────

function toStatement(id, d) {
  return {
    statementId: id, schoolId: d.schoolId, period: d.period, status: d.status, number: d.number || "",
    from: d.from, to: d.to, terms: termsOf(d.terms),
    received: { collected: money(d.received?.collected), refunds: money(d.received?.refunds), gst: money(d.received?.gst), base: money(d.received?.base) },
    children: d.children ?? null,
    royalty: money(d.royalty), minimumApplied: d.minimumApplied === true,
    corrections: (d.corrections || []).map(c => ({ period: c.period, amount: money(c.amount) })),
    subtotal: money(d.subtotal), gstAmount: money(d.gstAmount), total: money(d.total),
    preparedAt: d.preparedAt || "", issuedAt: d.issuedAt || "",
    paidOn: d.paidOn || "", paidMode: d.paidMode || "", paidReference: d.paidReference || "",
  };
}

const shiftMonth = (period, by) => {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** The part of a month the agreement covers, or null. */
function covered(d, period) {
  const start = `${period}-01`, end = periodEnd(period);
  const from = d.startDate > start ? d.startDate : start;
  const to = d.endDate < end ? d.endDate : end;
  return from <= to ? { from, to } : null;
}

async function statementsOf(orgId, schoolId) {
  let q = stCol().where("orgId", "==", orgId);
  if (schoolId) q = q.where("schoolId", "==", schoolId);
  return (await q.get()).docs.map(d => ({ id: d.id, data: d.data() }));
}

/** Children enrolled by the end of the period who are still enrolled. */
async function childrenBy(schoolId, to) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => d.data()).filter(d =>
    String(d.status || "Active").toLowerCase() === "active" &&
    String(d.admissionDate || d.createdAt || "").slice(0, 10) <= to).length;
}

/** Work a month out from the school's records as they are now. */
async function figure(org, entry, period) {
  const { schoolId } = entry.data;
  const window = covered(entry.data, period);
  const terms = termsOf(entry.data.terms);
  const [children, all, payments, refunds, bills] = await Promise.all([
    childrenBy(schoolId, window.to),
    statementsOf(org.orgId, schoolId),
    billing.listPayments({ schoolId, includeReversed: false }),
    refundsSvc.list({ schoolId, status: "paid" }),
    billing.listInvoices({ schoolId }),
  ]);
  const invoices = new Map(bills.map(b => [b.invoiceId, b]));
  const receivedIn = ({ from, to }) => calc.feesReceived({ payments, refunds, invoices, from, to });

  const received = receivedIn(window);
  const { royalty, minimumApplied } = calc.royaltyFor(terms, { base: received.base, children });
  const oldest = shiftMonth(period, -CORRECTION_MONTHS);
  const issued = all.map(s => s.data).filter(s => s.status !== "draft");
  // Corrections already carried must count from every issued statement, however
  // old, so only the result is limited to the last year and to earlier months.
  const corrections = calc.dueCorrections(issued, receivedIn).filter(c => c.period >= oldest && c.period < period);
  return {
    ...window, terms, received, children, royalty, minimumApplied,
    ...calc.totals(royalty, corrections, terms.gstPercent),
  };
}

/**
 * Create or refresh the drafts for a finished month. Issued and paid
 * statements are never touched. Running it twice is harmless.
 */
async function prepare(org, period, actor, today = schoolToday()) {
  if (!isPeriod(period)) throw new FranchiseError("Pick a month as YYYY-MM.", 400, "BAD_PERIOD");
  if (period >= today.slice(0, 7)) throw new FranchiseError("Statements can be prepared once the month has ended.", 400, "MONTH_NOT_OVER");

  const skipped = [];
  let drafts = 0;
  const entries = (await entriesOf(org.orgId)).filter(e => org.schoolIds.includes(e.data.schoolId));
  await inTurn(entries, async entry => {
    const { schoolId } = entry.data;
    if (!covered(entry.data, period)) { skipped.push({ schoolId, reason: "outside_agreement" }); return; }
    try {
      // Read before the figures: if a statement is issued meanwhile, this
      // draft carries the older count and issue() refuses it.
      const basis = entry.data.issuedCount || 0;
      const figures = await figure(org, entry, period);
      const ref = stCol().doc(`${entry.id}__${period}`);
      const wrote = await db.runTransaction(async tx => {
        const cur = await tx.get(ref);
        if (cur.exists && cur.data().status !== "draft") return false;
        tx.set(ref, {
          orgId: org.orgId, franchiseId: entry.id, schoolId, period, status: "draft",
          ...figures, basis, preparedAt: nowISO(), preparedBy: actor.userId,
        });
        return true;
      });
      if (wrote) drafts++; else skipped.push({ schoolId, reason: "already_issued" });
    } catch (e) {
      console.error(`[franchise] statement for ${schoolId} ${period} failed:`, e.message);
      skipped.push({ schoolId, reason: "failed" });
    }
  });
  return { period, drafts, skipped };
}

async function listStatements(org, { period } = {}) {
  if (period && !isPeriod(period)) throw new FranchiseError("Pick a month as YYYY-MM.", 400, "BAD_PERIOD");
  const all = await statementsOf(org.orgId);
  const names = await schoolNames([...new Set(all.map(s => s.data.schoolId))]);
  const list = all.map(s => ({ ...toStatement(s.id, s.data), ...names.get(s.data.schoolId) }));
  const unpaid = list.filter(s => s.status === "issued");
  return {
    statements: list.filter(s => !period || s.period === period).sort((a, b) => b.period.localeCompare(a.period) || a.name.localeCompare(b.name)),
    unpaid: { count: unpaid.length, total: sumMoney(unpaid, "total") },
  };
}

/**
 * Freeze a draft and number it. `preparedAt` is the version head office was
 * looking at, so figures refreshed in another tab are never issued unseen.
 * `basis` stops two drafts carrying the same correction from both being
 * issued: each issue raises the franchise's count, making other drafts stale.
 */
async function issue(org, statementId, { preparedAt } = {}, actor) {
  const ref = stCol().doc(String(statementId || "x"));
  const counterRef = db.collection("franchiseCounters").doc(org.orgId);
  const out = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const s = snap.exists ? snap.data() : null;
    if (!s || s.orgId !== org.orgId) throw notFound("Statement");
    if (!org.schoolIds.includes(s.schoolId)) throw new FranchiseError("That school is no longer linked to your head office.", 403, "NOT_LINKED");
    if (s.status !== "draft") throw new FranchiseError("This statement has already been issued.", 409, "ALREADY_ISSUED");
    const fRef = col().doc(s.franchiseId);
    const [f, counter] = [await tx.get(fRef), await tx.get(counterRef)];
    const count = f.data()?.issuedCount || 0;
    if (s.preparedAt !== preparedAt || s.basis !== count) {
      throw new FranchiseError("The figures may have changed. Prepare this month again, check it, then issue.", 409, "STALE_DRAFT");
    }
    const seq = (counter.exists ? counter.data().statements || 0 : 0) + 1;
    const patch = { status: "issued", number: `RS-${String(seq).padStart(4, "0")}`, issuedAt: nowISO(), issuedBy: actor.userId };
    tx.set(counterRef, { statements: seq }, { merge: true });
    tx.update(fRef, { issuedCount: count + 1 });
    tx.update(ref, patch);
    return { ...s, ...patch };
  });
  await audit("STATEMENT_ISSUED", { orgId: org.orgId, schoolId: out.schoolId, actor, details: { number: out.number, period: out.period, total: out.total } });
  return toStatement(ref.id, out);
}

/** Record that an issued statement was paid outside the app, or undo that. Moves no money. */
async function setPaid(org, statementId, paid, input = {}, actor, today = schoolToday()) {
  let patch = { status: "issued", paidOn: "", paidMode: "", paidReference: "" };
  if (paid) {
    const paidOn = str(input.paidOn, 10);
    if (!isRealDate(paidOn) || paidOn > today) throw new FranchiseError("Enter the day it was paid, today or earlier.");
    if (!PAY_MODES.includes(input.paidMode)) throw new FranchiseError("Pick how it was paid.");
    patch = { status: "paid", paidOn, paidMode: input.paidMode, paidReference: str(input.paidReference, 80) };
  }
  const ref = stCol().doc(String(statementId || "x"));
  const out = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const s = snap.exists ? snap.data() : null;
    if (!s || s.orgId !== org.orgId) throw notFound("Statement");
    if (s.status !== (paid ? "issued" : "paid")) throw new FranchiseError(paid ? "Only an issued statement can be marked paid." : "This statement is not marked paid.", 409, "BAD_STATUS");
    tx.update(ref, { ...patch, updatedAt: nowISO(), updatedBy: actor.userId });
    return { ...s, ...patch };
  });
  await audit(paid ? "STATEMENT_PAID" : "STATEMENT_UNPAID", { orgId: org.orgId, schoolId: out.schoolId, actor, details: { number: out.number, paidOn: patch.paidOn, paidMode: patch.paidMode } });
  return toStatement(ref.id, out);
}

// ── The franchise owner's side ───────────────────────────────────────────────

/** This school's entry with the head office it is linked to now. */
async function entryForSchool(schoolId) {
  const orgs = await db.collection("franchiseOrgs").where("schoolIds", "array-contains", schoolId).limit(1).get();
  if (orgs.empty) return null;
  const org = { orgId: orgs.docs[0].id, name: orgs.docs[0].data().name || "" };
  const snap = await col().doc(idOf(org.orgId, schoolId)).get();
  return { org, id: snap.id, data: snap.exists ? snap.data() : null };
}

/** Agreement and issued statements. Never drafts, and never head office's own notes. */
async function mine(schoolId) {
  const found = await entryForSchool(schoolId);
  if (!found) return { linked: false };
  const statements = (await statementsOf(found.org.orgId, schoolId))
    .filter(s => s.data.status !== "draft")
    .map(s => toStatement(s.id, s.data))
    .sort((a, b) => b.period.localeCompare(a.period));
  let agreement = null;
  if (found.data) {
    const f = shape(found.id, found.data);
    agreement = {
      ownerName: f.ownerName, territory: f.territory, franchiseFee: f.franchiseFee, startDate: f.startDate, endDate: f.endDate,
      status: f.status, terms: f.terms, renewal: f.renewal, file: f.agreement,
    };
  }
  return { linked: true, headOffice: found.org.name, agreement, statements };
}

async function openMyAgreement(schoolId) {
  const found = await entryForSchool(schoolId);
  if (!found?.data) throw notFound("Agreement");
  return fileOf(found.data);
}

module.exports = {
  FranchiseError, RENEWAL_DAYS, MAX_AGREEMENT_BYTES, PAY_MODES, renewalOf, clean, covered,
  register, createFranchise, updateFranchise, saveAgreement, openAgreement,
  overview, centreTotals, prepare, listStatements, issue, setPaid, mine, openMyAgreement,
};
