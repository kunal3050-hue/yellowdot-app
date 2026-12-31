/**
 * familyInsightsService.js — what the Families pages read from other modules
 * ─────────────────────────────────────────────────────────────────────────
 * Kept out of familyService.js because feeRulesStore requires familyService,
 * and billingService requires feeRulesStore: reading billing from inside
 * familyService would be a require cycle.
 *
 *   suggestions(schoolId)   children who share a parent phone or email and are
 *                           not yet in one family together
 *   applySuggestion(...)    create the family (or join the existing one) and
 *                           link the children
 *   dismiss(...)            "not a family" — never suggest this group again
 *   fees(family)            the family's bills across all its children, and
 *                           who gets the sibling discount
 *
 * Every read is scoped to schoolId first.
 */
const { db }      = require("../firebaseAdmin");
const familySvc   = require("./familyService");
const billing     = require("./billingService");
const feeRules    = require("./feeRulesStore");
const pricing     = require("./feePricing");
const M           = require("./billingMoney");

const { FamilyError } = familySvc;
const nowISO = () => new Date().toISOString();

const isActive = d => String(d.status || "Active").toLowerCase() === "active";
const nameOf   = d => d.studentName || d.Student_Name || "";

/** Last ten digits — "+91 98765 43210" and "09876543210" are the same phone. */
function phoneKey(v) {
  const digits = String(v || "").replace(/\D/g, "");
  return digits.length >= 10 ? `p:${digits.slice(-10)}` : "";
}
function emailKey(v) {
  const e = String(v || "").trim().toLowerCase();
  return e.includes("@") ? `e:${e}` : "";
}
function contactKeys(d) {
  return [
    phoneKey(d.fatherWhatsApp), phoneKey(d.motherWhatsApp),
    emailKey(d.fatherEmail),    emailKey(d.motherEmail),
  ].filter(Boolean);
}

/** The same group of children always gets the same key, whatever order. */
const groupKey = ids => [...ids].sort().join("|");

const dismissRef = schoolId => db.collection("_settings").doc(`familySuggestionDismissals_${schoolId}`);

async function _dismissed(schoolId) {
  const snap = await dismissRef(schoolId).get();
  return new Set(snap.exists && Array.isArray(snap.data().keys) ? snap.data().keys : []);
}

async function _activeStudents(schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ id: d.data().studentId || d.id, ...d.data() }))
    .filter(isActive);
}

/**
 * Children joined by any shared parent phone or email (transitively: A shares
 * a phone with B, B an email with C → one group). A group is suggested when it
 * has two or more children who are not already all in one family:
 *   kind "new"  — none of them is in a family: create one
 *   kind "join" — some are in exactly one family: add the rest to it
 * A group touching two or more families is left alone; a person must decide.
 */
async function suggestions(schoolId) {
  const [students, dismissed, families] = await Promise.all([
    _activeStudents(schoolId),
    _dismissed(schoolId),
    familySvc.getAll({ schoolId }),
  ]);
  const familyById = new Map(families.map(f => [f.familyId, f]));

  // Union-find over students, joined through shared contact keys.
  const parent = new Map(students.map(s => [s.id, s.id]));
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const owner = new Map();
  for (const s of students) {
    for (const k of contactKeys(s)) {
      if (owner.has(k)) parent.set(find(s.id), find(owner.get(k)));
      else owner.set(k, s.id);
    }
  }
  const groups = new Map();
  for (const s of students) {
    const root = find(s.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(s);
  }

  const out = [];
  for (const kids of groups.values()) {
    if (kids.length < 2) continue;
    const famIds = new Set(kids.map(k => k.familyId).filter(id => id && familyById.has(id)));
    if (famIds.size > 1) continue;
    const unlinked = kids.filter(k => !k.familyId || !familyById.has(k.familyId));
    if (unlinked.length === 0) continue;
    const key = groupKey(kids.map(k => k.id));
    if (dismissed.has(key)) continue;

    // Each detail from the eldest child who has it filled in.
    const byAge = [...kids].sort((a, b) => (familySvc.isoDob(a.dob) || "9999").localeCompare(familySvc.isoDob(b.dob) || "9999"));
    const pick = field => byAge.map(k => String(k[field] || "").trim()).find(Boolean) || "";
    const familyId = famIds.size === 1 ? [...famIds][0] : "";
    out.push({
      key,
      kind: familyId ? "join" : "new",
      familyId,
      familyCode: familyId ? familyById.get(familyId).familyCode : "",
      children: kids.map(k => ({
        studentId: k.id,
        studentName: nameOf(k),
        class: k.class || k.Class || "",
        dob: k.dob || "",
        inFamily: Boolean(k.familyId && familyById.has(k.familyId)),
      })),
      // What a new family would be created with.
      guardians: {
        guardian1Name:    pick("fatherName"),
        guardian2Name:    pick("motherName"),
        primaryContact:   pick("fatherWhatsApp") || pick("motherWhatsApp"),
        alternateContact: pick("fatherWhatsApp") ? pick("motherWhatsApp") : "",
        email:            pick("fatherEmail") || pick("motherEmail"),
        address:          pick("address"),
      },
      sharedBy: [...new Set(kids.flatMap(contactKeys).filter(k => kids.filter(x => contactKeys(x).includes(k)).length > 1))]
        .map(k => (k.startsWith("p:") ? "phone" : "email")),
    });
  }
  out.sort((a, b) => b.children.length - a.children.length || a.key.localeCompare(b.key));
  return out;
}

/**
 * Accept a suggestion. It is worked out again here rather than trusting the
 * browser's copy, so a stale page cannot link children who no longer match.
 */
async function applySuggestion(key, { schoolId, actorUserId }) {
  const current = (await suggestions(schoolId)).find(s => s.key === key);
  if (!current) throw new FamilyError("This suggestion has changed. Refresh the page and look again.", 409);
  const toLink = current.children.filter(c => !c.inFamily).map(c => c.studentId);

  if (current.kind === "join") {
    for (const id of toLink) {
      await familySvc.addStudent(current.familyId, id, { schoolId, actorUserId });
    }
    return { familyId: current.familyId, linked: toLink.length };
  }
  const created = await familySvc.create(
    { ...current.guardians, studentIds: toLink },
    { schoolId, actorUserId },
  );
  return { familyId: created.familyId, linked: toLink.length };
}

async function dismiss(key, { schoolId, actorUserId }) {
  if (typeof key !== "string" || !key || key.length > 2000) throw new FamilyError("Suggestion key is required.");
  const keys = await _dismissed(schoolId);
  keys.add(key);
  await dismissRef(schoolId).set({ keys: [...keys], schoolId, updatedAt: nowISO(), updatedBy: actorUserId });
  return { success: true };
}

// ── Fees ────────────────────────────────────────────────────────────────────

/**
 * Bills for every child in the family (by studentId, so bills raised before
 * the child was linked count too), the totals, and each child's sibling
 * position and discount exactly as billing will work it out next time.
 */
async function fees(family) {
  const schoolId = family.schoolId;
  const ids = new Set(family.studentIds);
  const [invoices, settings, rules, studentSnaps] = await Promise.all([
    billing.listInvoices({ schoolId, includeVoid: false }),
    feeRules.getSettings({ schoolId }),
    feeRules.getSiblingRules(schoolId),
    Promise.all(family.studentIds.map(id => db.collection("students").doc(id).get())),
  ]);
  const mine = invoices.filter(i => ids.has(i.studentId));
  const today = M.today();

  const open    = mine.filter(i => i.balance > 0);
  const overdue = open.filter(i => i.dueDate && i.dueDate < today);

  const docs = studentSnaps.filter(s => s.exists && s.data().schoolId === schoolId);
  const positions = billing._siblingPositions(docs);
  const children = docs.map(s => {
    const d = s.data();
    const id = d.studentId || s.id;
    const position = positions.get(id) || null;
    const rule = settings.siblingDiscount.enabled && position ? pricing.siblingRuleFor(rules, position) : null;
    const childInv = mine.filter(i => i.studentId === id);
    return {
      studentId: id,
      studentName: nameOf(d),
      active: isActive(d),
      position,
      discountPercent: rule ? Number(rule.discountPercent) : 0,
      outstanding: M.sumMoney(childInv.filter(i => i.balance > 0).map(i => i.balance)),
    };
  }).sort((a, b) => (a.position || 99) - (b.position || 99));

  return {
    siblingDiscount: {
      enabled: settings.siblingDiscount.enabled,
      feeTypes: settings.siblingDiscount.feeTypes,
      rules,
    },
    totals: {
      outstanding: M.sumMoney(open.map(i => i.balance)),
      overdue:     M.sumMoney(overdue.map(i => i.balance)),
      openBills:   open.length,
      overdueBills: overdue.length,
    },
    children,
    invoices: mine.slice(0, 50).map(i => ({
      invoiceId: i.invoiceId,
      invoiceNumber: i.invoiceNumber,
      studentId: i.studentId,
      studentName: i.studentName,
      period: i.period,
      invoiceDate: i.invoiceDate,
      dueDate: i.dueDate,
      totalAmount: i.totalAmount,
      discountTotal: i.discountTotal,
      paidAmount: i.paidAmount,
      balance: i.balance,
      status: i.status,
    })),
  };
}

/**
 * Money owed per family, for the list: one read of the school's bills, summed
 * by the family each child belongs to now. Families with nothing open are left
 * out, so an empty object means nobody owes anything.
 */
async function dues(schoolId) {
  const [invoices, famSnap] = await Promise.all([
    billing.listInvoices({ schoolId, includeVoid: false }),
    db.collection("families").where("schoolId", "==", schoolId).get(),
  ]);
  const familyOf = new Map();
  for (const f of famSnap.docs) {
    for (const id of f.data().studentIds || []) familyOf.set(id, f.data().familyId || f.id);
  }
  const today = M.today();
  const acc = {};
  for (const i of invoices) {
    if (!(i.balance > 0)) continue;
    const fid = familyOf.get(i.studentId);
    if (!fid) continue;
    const a = acc[fid] || (acc[fid] = { outstanding: [], overdue: [] });
    a.outstanding.push(i.balance);
    if (i.dueDate && i.dueDate < today) a.overdue.push(i.balance);
  }
  const out = {};
  for (const [fid, a] of Object.entries(acc)) {
    out[fid] = { outstanding: M.sumMoney(a.outstanding), overdue: M.sumMoney(a.overdue) };
  }
  return out;
}

module.exports = { suggestions, applySuggestion, dismiss, fees, dues, _contactKeys: contactKeys, _phoneKey: phoneKey };
