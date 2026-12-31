/**
 * feeRulesStore.js — Discounts, late fees & GST · the school's rules
 * ─────────────────────────────────────────────────────────────────────────────
 * Collections:
 *   settings/feeRules_{schoolId}  sibling-discount switch, late-fee rule, GST
 *   feeConcessions/{id}           named discounts for one child
 * Sibling-discount percentages stay where Family Profile has always kept them
 * (_settings/siblingDiscounts_{schoolId}, familyService) — one copy, edited only here (Fee Adjustments); the Family page shows it read-only.
 *
 * Depends on nothing in Billing, so billingService can read rules from here
 * without a circular require.
 *
 * Every switch defaults OFF. A deploy must not start discounting, fining or
 * taxing families: sibling percentages existed for months without ever touching
 * a bill, and turning them on is the school's decision, not the release's.
 */

const { db } = require("../firebaseAdmin");
const { money, isPeriod, isISODate, today } = require("./billingMoney");
const { GST_RATES, LATE_FEE_TYPE } = require("./feePricing");
const familySvc = require("./familyService");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const nowISO = () => new Date().toISOString();
const settingsRef = schoolId => db.collection("settings").doc(`feeRules_${schoolId}`);
const concCol = () => db.collection("feeConcessions");

// Kept in step with billingService.FEE_TYPES (not required from there: that
// would be circular). The test suite asserts the two agree.
const FEE_TYPES = Object.freeze(["tuition", "admission", "daycare", "transport", "activity", "meals", "other"]);
const GST_FEE_TYPES = Object.freeze([...FEE_TYPES, LATE_FEE_TYPE]);

class FeeRulesError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "FeeRulesError";
    this.status = status;
    this.code = code;
  }
}
const invalid = m => new FeeRulesError(m);
const notFound = m => new FeeRulesError(m, 404, "NOT_FOUND");

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function shapeSettings(d = {}, schoolId) {
  const sib = d.siblingDiscount || {};
  const late = d.lateFee || {};
  const gst = d.gst || {};
  const rates = {};
  const sac = {};
  for (const t of GST_FEE_TYPES) {
    rates[t] = Number(gst.rates?.[t]) || 0;
    sac[t] = String(gst.sac?.[t] || "");
  }
  return {
    schoolId,
    siblingDiscount: {
      enabled:  sib.enabled === true,
      feeTypes: Array.isArray(sib.feeTypes) ? sib.feeTypes : ["tuition"],
    },
    lateFee: {
      enabled:    late.enabled === true,
      mode:       late.mode === "per_day" ? "per_day" : "fixed",
      amount:     money(late.amount),
      cap:        money(late.cap),
      graceDays:  Number(late.graceDays) || 0,
      startsFrom: late.startsFrom || "",
    },
    gst: {
      enabled:   gst.enabled === true,
      gstin:     gst.gstin || "",
      legalName: gst.legalName || "",
      rates, sac,
    },
    updatedAt: d.updatedAt || "",
    updatedBy: d.updatedBy || "",
  };
}

async function getSettings({ schoolId = SCHOOL_ID } = {}) {
  const snap = await settingsRef(schoolId).get();
  return shapeSettings(snap.exists ? snap.data() : {}, schoolId);
}

/** Validate and save one or more sections. Returns { before, after }. */
async function updateSettings(data = {}, { schoolId = SCHOOL_ID, actorUserId = "system" } = {}) {
  const before = await getSettings({ schoolId });
  const next = JSON.parse(JSON.stringify(before));

  if (data.siblingDiscount) {
    const s = data.siblingDiscount;
    if (s.enabled !== undefined) next.siblingDiscount.enabled = s.enabled === true;
    if (s.feeTypes !== undefined) {
      if (!Array.isArray(s.feeTypes) || s.feeTypes.some(t => !FEE_TYPES.includes(t))) {
        throw invalid("Sibling discount fee types must be from the fee type list.");
      }
      next.siblingDiscount.feeTypes = [...new Set(s.feeTypes)];
    }
    if (next.siblingDiscount.enabled && next.siblingDiscount.feeTypes.length === 0) {
      throw invalid("Choose at least one fee type for the sibling discount.");
    }
  }

  if (data.lateFee) {
    const l = data.lateFee;
    const wasOn = before.lateFee.enabled;
    if (l.enabled !== undefined) next.lateFee.enabled = l.enabled === true;
    if (l.mode !== undefined) {
      if (!["fixed", "per_day"].includes(l.mode)) throw invalid("Late fee type must be fixed or per day.");
      next.lateFee.mode = l.mode;
    }
    if (l.amount !== undefined) next.lateFee.amount = money(l.amount);
    if (l.cap !== undefined) next.lateFee.cap = money(l.cap);
    if (l.graceDays !== undefined) {
      const g = Number(l.graceDays);
      if (!Number.isInteger(g) || g < 0 || g > 90) throw invalid("Grace days must be a whole number from 0 to 90.");
      next.lateFee.graceDays = g;
    }
    if (l.startsFrom !== undefined && l.startsFrom !== "") {
      if (!isISODate(l.startsFrom)) throw invalid("Start date must be YYYY-MM-DD.");
      next.lateFee.startsFrom = l.startsFrom;
    }
    if (next.lateFee.amount < 0 || next.lateFee.cap < 0) throw invalid("Late fee amounts cannot be negative.");
    if (next.lateFee.amount > 100000 || next.lateFee.cap > 100000) throw invalid("Late fee amounts cannot exceed ₹1,00,000.");
    if (next.lateFee.enabled && next.lateFee.amount <= 0) throw invalid("Set a late fee amount above zero.");
    if (next.lateFee.enabled && next.lateFee.mode === "per_day" && next.lateFee.cap > 0
        && next.lateFee.cap < next.lateFee.amount) {
      throw invalid("The cap cannot be less than the per-day amount.");
    }
    // Turning it on stamps today as the start, unless the school chose a date:
    // bills due before that are never charged.
    if (next.lateFee.enabled && !wasOn && !(l.startsFrom)) next.lateFee.startsFrom = today();
  }

  if (data.gst) {
    const g = data.gst;
    if (g.enabled !== undefined) next.gst.enabled = g.enabled === true;
    if (g.gstin !== undefined) {
      const v = String(g.gstin || "").trim().toUpperCase();
      if (v && !GSTIN_RE.test(v)) throw invalid("That GSTIN is not in the 15-character GSTIN format.");
      next.gst.gstin = v;
    }
    if (g.legalName !== undefined) next.gst.legalName = String(g.legalName || "").trim().slice(0, 120);
    if (g.rates !== undefined) {
      for (const [t, r] of Object.entries(g.rates || {})) {
        if (!GST_FEE_TYPES.includes(t)) throw invalid(`"${t}" is not a fee type.`);
        const n = Number(r) || 0;
        if (!GST_RATES.includes(n)) throw invalid(`GST rate must be one of ${GST_RATES.join(", ")}%.`);
        next.gst.rates[t] = n;
      }
    }
    if (g.sac !== undefined) {
      for (const [t, v] of Object.entries(g.sac || {})) {
        if (!GST_FEE_TYPES.includes(t)) throw invalid(`"${t}" is not a fee type.`);
        const s = String(v || "").trim();
        if (s && !/^[0-9]{4,8}$/.test(s)) throw invalid("A SAC/HSN code is 4 to 8 digits.");
        next.gst.sac[t] = s;
      }
    }
    if (next.gst.enabled && !next.gst.gstin) throw invalid("Enter the school's GSTIN before turning GST on.");
  }

  const doc = {
    siblingDiscount: next.siblingDiscount,
    lateFee: next.lateFee,
    gst: next.gst,
    schoolId,
    updatedAt: nowISO(),
    updatedBy: actorUserId,
  };
  await settingsRef(schoolId).set(doc, { merge: true });
  return { before, after: shapeSettings(doc, schoolId) };
}

// ── Sibling rules (stored by familyService) ──────────────────────────────────

async function getSiblingRules(schoolId = SCHOOL_ID) {
  const r = await familySvc.getDiscountRules(schoolId);
  return r.rules || [];
}

async function updateSiblingRules(rules, { schoolId = SCHOOL_ID, actorUserId = "system" } = {}) {
  if (!Array.isArray(rules) || rules.length > 10) throw invalid("Send up to 10 sibling rules.");
  const seen = new Set();
  for (const r of rules) {
    const o = Number(r.siblingOrder);
    const p = Number(r.discountPercent);
    if (!Number.isInteger(o) || o < 2 || o > 10) throw invalid("Sibling position must be 2 to 10.");
    if (!(p >= 0 && p <= 100)) throw invalid("Discount must be 0 to 100%.");
    if (seen.has(o)) throw invalid("Each sibling position can have one rule.");
    seen.add(o);
  }
  await familySvc.updateDiscountRules(rules, { schoolId, actorUserId });
  return getSiblingRules(schoolId);
}

// ── Concessions ──────────────────────────────────────────────────────────────

function toConcession(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    concessionId: snap.id || d.concessionId || "",
    studentId:   d.studentId || "",
    studentName: d.studentName || "",
    class:       d.class || "",
    label:       d.label || "",
    kind:        d.kind === "fixed" ? "fixed" : "percent",
    value:       money(d.value),
    feeTypes:    Array.isArray(d.feeTypes) ? d.feeTypes : [],
    validFrom:   d.validFrom || "",
    validTo:     d.validTo || "",
    active:      d.active !== false,
    reason:      d.reason || "",
    schoolId:    d.schoolId || "",
    createdAt:   d.createdAt || "",
    createdBy:   d.createdBy || "",
    updatedAt:   d.updatedAt || "",
    updatedBy:   d.updatedBy || "",
  };
}

async function listConcessions({ schoolId = SCHOOL_ID, studentId, activeOnly = false } = {}) {
  const snap = await concCol().where("schoolId", "==", schoolId).get();
  return snap.docs.map(toConcession)
    .filter(c => !studentId || c.studentId === studentId)
    .filter(c => !activeOnly || c.active)
    .sort((a, b) => a.studentName.localeCompare(b.studentName) || a.label.localeCompare(b.label));
}

async function getConcession(id, { schoolId = SCHOOL_ID } = {}) {
  const snap = await concCol().doc(String(id || "x")).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Concession not found.");
  return toConcession(snap);
}

function validateConcession(data, { partial = false } = {}) {
  const out = {};
  if (!partial || data.label !== undefined) {
    const label = String(data.label || "").trim();
    if (!label) throw invalid("A concession needs a name, e.g. \"Staff child\" or \"Scholarship\".");
    if (label.length > 40) throw invalid("Concession name cannot exceed 40 characters.");
    out.label = label;
  }
  if (!partial || data.kind !== undefined) {
    if (!["percent", "fixed"].includes(data.kind)) throw invalid("Concession type must be percent or fixed.");
    out.kind = data.kind;
  }
  if (!partial || data.value !== undefined) {
    const v = money(data.value);
    if (v <= 0) throw invalid("Concession value must be above zero.");
    out.value = v;
  }
  if (!partial || data.feeTypes !== undefined) {
    const f = Array.isArray(data.feeTypes) ? data.feeTypes : [];
    if (f.some(t => !FEE_TYPES.includes(t))) throw invalid("Concession fee types must be from the fee type list.");
    out.feeTypes = [...new Set(f)];
  }
  if (!partial || data.validFrom !== undefined) {
    if (!isPeriod(data.validFrom)) throw invalid("Choose the month the concession starts.");
    out.validFrom = data.validFrom;
  }
  if (data.validTo !== undefined) {
    if (data.validTo && !isPeriod(data.validTo)) throw invalid("End month must be YYYY-MM.");
    out.validTo = data.validTo || "";
  }
  if (data.reason !== undefined) out.reason = String(data.reason || "").trim().slice(0, 300);
  if (data.active !== undefined) out.active = data.active !== false;
  return out;
}

async function createConcession(data = {}, { schoolId = SCHOOL_ID, actorUserId = "system" } = {}) {
  const v = validateConcession(data);
  const kind = v.kind;
  if (kind === "percent" && v.value > 100) throw invalid("A percent concession cannot exceed 100%.");
  if (v.validTo && v.validTo < v.validFrom) throw invalid("End month cannot be before the start month.");

  const sid = String(data.studentId || "").trim();
  if (!sid) throw invalid("Choose a child.");
  const stu = await db.collection("students").doc(sid).get();
  if (!stu.exists || stu.data().schoolId !== schoolId) throw notFound("Child not found.");
  const s = stu.data();

  const ref = concCol().doc();
  const doc = {
    concessionId: ref.id,
    studentId: s.studentId || stu.id,
    studentName: s.studentName || s.Student_Name || "",
    class: s.class || s.Class || "",
    feeTypes: [], validTo: "", reason: "", active: true,
    ...v,
    schoolId,
    createdAt: nowISO(), createdBy: actorUserId,
    updatedAt: nowISO(), updatedBy: actorUserId,
  };
  await ref.set(doc);
  return toConcession({ ...doc, id: ref.id });
}

async function updateConcession(id, data = {}, { schoolId = SCHOOL_ID, actorUserId = "system" } = {}) {
  const before = await getConcession(id, { schoolId });
  const v = validateConcession(data, { partial: true });
  const merged = { ...before, ...v };
  if (merged.kind === "percent" && merged.value > 100) throw invalid("A percent concession cannot exceed 100%.");
  if (merged.validTo && merged.validTo < merged.validFrom) throw invalid("End month cannot be before the start month.");
  const updates = { ...v, updatedAt: nowISO(), updatedBy: actorUserId };
  await concCol().doc(before.concessionId).update(updates);
  return { before, after: { ...merged, ...updates } };
}

module.exports = {
  FeeRulesError, FEE_TYPES, GST_FEE_TYPES, GSTIN_RE,
  getSettings, updateSettings, shapeSettings,
  getSiblingRules, updateSiblingRules,
  listConcessions, getConcession, createConcession, updateConcession, toConcession,
};
