/**
 * extraHoursService.js — Daycare extra hours billing
 * ─────────────────────────────────────────────────────────────────────────────
 * Collections:
 *   settings/extraHours_{schoolId}              the school's rule (see DEFAULTS)
 *   daycareHours/{schoolId}_{studentId}         one child's own hours, when they
 *                                               differ from the default
 *   extraHoursCharges/{schoolId}_{date}_{sid}   one child's extra time on one day
 *
 * How a charge comes to be:
 *   1. A daycare child is checked out (attendanceService.checkOut calls
 *      onCheckOut), or the scheduler sweeps the day. Either way scanDay()
 *      compares the attendance check-in / check-out times with the child's
 *      hours. Hours are set one of two ways (default, class or child):
 *        timing  09:00–18:00: time before the start and after the end is extra
 *        total   9 hours a day, whenever they arrive: time past that is extra
 *   2. Grace is taken off the day's total extra; what is left is charged per
 *      STARTED block (10 min grace, ₹100 per started 30 min: 45 min extra → 35
 *      chargeable → 2 blocks → ₹200).
 *   3. The charge is "pending". An admin approves it (optionally at a lower
 *      amount) or waives it with a reason. Parents see it on the phone from the
 *      start, marked "waiting for school review", and get one push when it is
 *      first recorded.
 *   4. Approved charges ride on the child's NEXT monthly invoice as one
 *      "Extra daycare hours" line (billingService.generateForPeriod). The
 *      charges are marked "billed" in the same transaction that writes the
 *      invoice, so a charge is never on two bills. Voiding that invoice puts
 *      them back to "approved" for the next one.
 *
 * The id is deterministic on (school, date, child), so re-scanning a day
 * updates a pending charge instead of adding a second one. A charge an admin
 * has already reviewed is never recomputed: their decision stands even if the
 * attendance is edited later (they can reopen it).
 */

const { db } = require("../firebaseAdmin");
const { schoolToday, SCHOOL_TIMEZONE } = require("../utils/schoolDate");
const { moduleOpen } = require("./planGate");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

const settingsRef = schoolId => db.collection("settings").doc(`extraHours_${schoolId}`);
const hoursCol    = () => db.collection("daycareHours");
const chargeCol   = () => db.collection("extraHoursCharges");

const STATUSES = Object.freeze(["pending", "approved", "waived", "billed"]);

const DEFAULTS = Object.freeze({
  enabled:       false,
  classes:       ["Daycare"],   // students.class values the rule applies to
  defaultStart:  "09:00",
  defaultEnd:    "18:00",
  defaultMode:   "timing",      // "timing" (start–end) | "total" (hours a day)
  defaultMinutes: 540,          // the day's total when defaultMode is "total"
  classHours:    [],            // [{ class, mode, start, end, minutes }] where a class differs from the default
  graceMinutes:  10,
  blockMinutes:  30,
  ratePerBlock:  100,
  chargeEarly:   true,          // also charge drop-off before the start
});

const MAX_RANGE_DAYS = 62;

class ExtraHoursError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message); this.name = "ExtraHoursError"; this.status = status; this.code = code;
  }
}
const invalid  = m => new ExtraHoursError(m, 400, "INVALID");
const notFound = m => new ExtraHoursError(m, 404, "NOT_FOUND");

const nowISO = () => new Date().toISOString();
const isISODate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const isHHMM = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ""));
const toMin = hhmm => { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + m; };
const fromMin = n => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const money = n => Math.round(Number(n || 0) * 100) / 100;
const MODES = Object.freeze(["timing", "total"]);
const isTotal = n => Number.isInteger(n) && n >= 30 && n <= 1440;
const norm = s => String(s || "").trim().toLowerCase();

/** The school-local "HH:MM" of an ISO instant (attendance stores UTC). */
function localHHMM(iso, timeZone = SCHOOL_TIMEZONE) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const h = parts.find(p => p.type === "hour")?.value || "00";
  const m = parts.find(p => p.type === "minute")?.value || "00";
  return `${h}:${m}`;
}

/**
 * The rule itself, with no Firestore: minutes in, money out.
 *   inTime/outTime        school-local "HH:MM" of check-in / check-out
 *   mode/start/end/minutes  the child's hours: a start and end, or a day's total
 */
function computeCharge({ inTime, outTime, mode = "timing", start, end, minutes, settings }) {
  const s = { ...DEFAULTS, ...settings };
  const inM = toMin(inTime), outM = toMin(outTime);
  const total = mode === "total";                 // no early or late: only the length of the day counts
  const earlyMinutes = !total && s.chargeEarly ? Math.max(0, toMin(start) - inM) : 0;
  const lateMinutes  = total ? 0 : Math.max(0, outM - toMin(end));
  const extraMinutes = total ? Math.max(0, outM - inM - minutes) : earlyMinutes + lateMinutes;
  const chargeable   = Math.max(0, extraMinutes - Number(s.graceMinutes || 0));
  const blocks       = chargeable > 0 ? Math.ceil(chargeable / Number(s.blockMinutes)) : 0;
  return {
    earlyMinutes, lateMinutes, extraMinutes,
    chargeableMinutes: chargeable,
    blocks,
    amount: money(blocks * Number(s.ratePerBlock || 0)),
  };
}

// ── Hours: a start and end, or a total for the day ───────────────

const timing = (start, end) => ({ mode: "timing", start, end, minutes: toMin(end) - toMin(start) });
const total  = minutes => ({ mode: "total", start: "", end: "", minutes });

/** Hours as stored, or null when unusable. Saved before "total" existed: no mode, so timing. */
function storedHours(h) {
  if (!h) return null;
  if (h.mode === "total") return isTotal(h.minutes) ? total(h.minutes) : null;
  return isHHMM(h.start) && isHHMM(h.end) ? timing(h.start, h.end) : null;
}

/** Hours as entered; throws a message for the person. `who` starts it ("Daycare: "). */
function cleanHours({ mode = "timing", start, end, minutes } = {}, who = "") {
  if (!MODES.includes(mode)) throw invalid(`${who}Choose timing or total hours.`);
  if (mode === "total") {
    if (!isTotal(Number(minutes))) throw invalid(`${who}Total hours must be between half an hour and 24 hours.`);
    return total(Number(minutes));
  }
  if (!isHHMM(start) || !isHHMM(end)) throw invalid(`${who}Enter a start and end time.`);
  if (toMin(end) <= toMin(start)) throw invalid(`${who}The end time must be after the start time.`);
  return timing(start, end);
}

// ── Settings ──────────────────────────────────────────────────────

async function getSettings(schoolId = SCHOOL_ID) {
  const snap = await settingsRef(schoolId).get();
  const d = snap.exists ? snap.data() : {};
  return {
    enabled:      d.enabled === true,
    classes:      Array.isArray(d.classes) ? d.classes : [...DEFAULTS.classes],
    defaultStart: isHHMM(d.defaultStart) ? d.defaultStart : DEFAULTS.defaultStart,
    defaultEnd:   isHHMM(d.defaultEnd)   ? d.defaultEnd   : DEFAULTS.defaultEnd,
    defaultMode:  MODES.includes(d.defaultMode) ? d.defaultMode : DEFAULTS.defaultMode,
    defaultMinutes: isTotal(d.defaultMinutes) ? d.defaultMinutes : DEFAULTS.defaultMinutes,
    classHours:   (Array.isArray(d.classHours) ? d.classHours : [])
      .filter(h => h && h.class && storedHours(h)).map(h => ({ class: h.class, ...storedHours(h) })),
    graceMinutes: Number.isFinite(d.graceMinutes) ? d.graceMinutes : DEFAULTS.graceMinutes,
    blockMinutes: Number.isFinite(d.blockMinutes) ? d.blockMinutes : DEFAULTS.blockMinutes,
    ratePerBlock: Number.isFinite(d.ratePerBlock) ? d.ratePerBlock : DEFAULTS.ratePerBlock,
    chargeEarly:  d.chargeEarly === undefined ? DEFAULTS.chargeEarly : d.chargeEarly === true,
    updatedAt:    d.updatedAt || "",
    updatedBy:    d.updatedBy || "",
  };
}

function _int(v, label, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw invalid(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

async function saveSettings(schoolId, input = {}, actor = {}) {
  const cur = await getSettings(schoolId);
  const next = { ...cur };
  if (input.enabled !== undefined) next.enabled = input.enabled === true;
  if (input.classes !== undefined) {
    if (!Array.isArray(input.classes)) throw invalid("classes must be a list.");
    next.classes = [...new Set(input.classes.map(c => String(c || "").trim()).filter(Boolean))].slice(0, 30);
    if (next.classes.length === 0) throw invalid("Pick at least one class for extra hours.");
  }
  for (const k of ["defaultStart", "defaultEnd"]) {
    if (input[k] !== undefined) {
      if (!isHHMM(input[k])) throw invalid(`${k === "defaultStart" ? "Start" : "End"} time must be HH:MM.`);
      next[k] = input[k];
    }
  }
  if (toMin(next.defaultEnd) <= toMin(next.defaultStart)) throw invalid("The end time must be after the start time.");
  if (input.defaultMode !== undefined) next.defaultMode = cleanHours({
    mode: input.defaultMode, start: next.defaultStart, end: next.defaultEnd,
    minutes: input.defaultMinutes ?? next.defaultMinutes,
  }).mode;
  if (input.defaultMinutes !== undefined) next.defaultMinutes = cleanHours({ mode: "total", minutes: input.defaultMinutes }).minutes;
  if (input.classHours !== undefined) {
    if (!Array.isArray(input.classHours)) throw invalid("classHours must be a list.");
    next.classHours = input.classHours.slice(0, 30).map(h => {
      const cls = String(h?.class || "").trim();
      if (!cls) throw invalid("Each set of hours needs a class.");
      return { class: cls, ...cleanHours(h, `${cls}: `) };
    });
  }
  // Hours of a class that is no longer ticked are dropped with it.
  next.classHours = next.classHours.filter(h => inClasses(next, h.class));
  if (input.graceMinutes !== undefined) next.graceMinutes = _int(input.graceMinutes, "Grace minutes", 0, 120);
  if (input.blockMinutes !== undefined) next.blockMinutes = _int(input.blockMinutes, "Block minutes", 5, 240);
  if (input.ratePerBlock !== undefined) {
    const r = money(input.ratePerBlock);
    if (!(r >= 0) || r > 100000) throw invalid("Rate per block must be between 0 and 100000.");
    next.ratePerBlock = r;
  }
  if (input.chargeEarly !== undefined) next.chargeEarly = input.chargeEarly === true;

  const doc = {
    enabled: next.enabled, classes: next.classes,
    defaultStart: next.defaultStart, defaultEnd: next.defaultEnd,
    defaultMode: next.defaultMode, defaultMinutes: next.defaultMinutes, classHours: next.classHours,
    graceMinutes: next.graceMinutes, blockMinutes: next.blockMinutes,
    ratePerBlock: next.ratePerBlock, chargeEarly: next.chargeEarly,
    schoolId, updatedAt: nowISO(), updatedBy: actor.id || "system",
  };
  await settingsRef(schoolId).set(doc, { merge: true });
  return getSettings(schoolId);
}

// ── Children and their hours ──────────────────────────────────────

const inClasses = (settings, cls) => settings.classes.map(norm).includes(norm(cls));

/** The hours that apply to a child: their own, else the class's, else the default. */
function hoursFor(settings, cls, own) {
  const byClass = settings.classHours.find(h => norm(h.class) === norm(cls));
  return storedHours(own) || storedHours(byClass)
    || (settings.defaultMode === "total" ? total(settings.defaultMinutes) : timing(settings.defaultStart, settings.defaultEnd));
}

async function _hoursMap(schoolId) {
  const snap = await hoursCol().where("schoolId", "==", schoolId).get();
  return new Map(snap.docs.map(d => [d.data().studentId, d.data()]));
}

/**
 * Every active child in an extra-hours class, with the hours that apply.
 * `studentId` reads just that child, so a check-out never reads the school.
 */
async function listChildren(schoolId = SCHOOL_ID, { studentId = "" } = {}) {
  let students = db.collection("students").where("schoolId", "==", schoolId);
  if (studentId) students = students.where("studentId", "==", studentId);
  const [settings, stuSnap, hours] = await Promise.all([
    getSettings(schoolId),
    students.get(),
    _hoursMap(schoolId),
  ]);
  return stuSnap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(d => String(d.status || "Active").toLowerCase() === "active")
    .filter(d => inClasses(settings, d.class || d.Class))
    .map(d => {
      const sid = d.studentId || d.id;
      const own = hours.get(sid);
      return {
        studentId: sid,
        studentName: d.studentName || d.Student_Name || "",
        class: d.class || d.Class || "",
        familyId: d.familyId || "",
        ...hoursFor(settings, d.class || d.Class, own),
        custom: !!storedHours(own),
      };
    })
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
}

async function setChildHours(schoolId, studentId, { reset, ...input } = {}, actor = {}) {
  const stu = await db.collection("students").doc(String(studentId || "")).get();
  if (!stu.exists || (stu.data().schoolId || SCHOOL_ID) !== schoolId) throw notFound("Child not found.");
  const ref = hoursCol().doc(`${schoolId}_${stu.data().studentId || stu.id}`);
  if (reset) { await ref.delete(); return { ok: true, reset: true }; }
  const hours = cleanHours(input);
  await ref.set({
    schoolId, studentId: stu.data().studentId || stu.id, ...hours,
    updatedAt: nowISO(), updatedBy: actor.id || "system",
  });
  return { ok: true, ...hours };
}

// ── Charges ───────────────────────────────────────────────────────

function toCharge(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    chargeId: d.chargeId || snap.id,
    date: d.date, studentId: d.studentId, studentName: d.studentName || "",
    class: d.class || "", familyId: d.familyId || "",
    hoursMode: d.hoursMode || "timing",
    scheduledStart: d.scheduledStart, scheduledEnd: d.scheduledEnd,
    scheduledMinutes: d.scheduledMinutes
      ?? (isHHMM(d.scheduledStart) && isHHMM(d.scheduledEnd) ? toMin(d.scheduledEnd) - toMin(d.scheduledStart) : 0),
    inTime: d.inTime, outTime: d.outTime,
    earlyMinutes: d.earlyMinutes || 0, lateMinutes: d.lateMinutes || 0,
    extraMinutes: d.extraMinutes || 0, chargeableMinutes: d.chargeableMinutes || 0,
    graceMinutes: d.graceMinutes || 0, blockMinutes: d.blockMinutes || 0,
    ratePerBlock: d.ratePerBlock || 0, blocks: d.blocks || 0,
    computedAmount: d.computedAmount ?? d.amount ?? 0,
    amount: d.amount || 0,
    status: d.status || "pending",
    reviewNote: d.reviewNote || "", reviewedBy: d.reviewedBy || "", reviewedAt: d.reviewedAt || "",
    invoiceId: d.invoiceId || "", invoiceNumber: d.invoiceNumber || "", billedAt: d.billedAt || "",
    createdAt: d.createdAt || "", updatedAt: d.updatedAt || "",
  };
}

const chargeId = (schoolId, date, studentId) => `${schoolId}_${date}_${studentId}`;

/**
 * Compute (or recompute) one day's charges. Returns the charges that were
 * NEW on this pass, so the caller can tell those parents once.
 * `studentId` limits the pass to one child (the check-out hook).
 */
async function scanDay(schoolId, date, { studentId = "" } = {}) {
  if (!isISODate(date)) throw invalid("date must be YYYY-MM-DD.");
  const settings = await getSettings(schoolId);
  if (!settings.enabled) return { date, created: [], updated: 0, cleared: 0, skipped: "disabled" };

  let q = db.collection("attendance").where("schoolId", "==", schoolId).where("date", "==", date);
  if (studentId) q = db.collection("attendance").where("schoolId", "==", schoolId).where("studentId", "==", studentId);
  const [attSnap, children] = await Promise.all([q.get(), listChildren(schoolId, { studentId })]);
  const byChild = new Map(children.map(c => [c.studentId, c]));

  const created = [];
  let updated = 0, cleared = 0;

  for (const doc of attSnap.docs) {
    const a = doc.data();
    if (a.date !== date) continue;
    const child = byChild.get(a.studentId);
    if (!child) continue;                                   // not a daycare child
    // Absent, or still inside: no charge yet, and one made before the
    // attendance was corrected is cleared below unless it was reviewed.
    const absent = String(a.status || "").toLowerCase() === "absent";
    const inTime = absent ? "" : localHHMM(a.checkInAt), outTime = absent ? "" : localHHMM(a.checkOutAt);
    const calc = inTime && outTime
      ? computeCharge({ inTime, outTime, mode: child.mode, start: child.start, end: child.end, minutes: child.minutes, settings })
      : { amount: 0 };

    const ref = chargeCol().doc(chargeId(schoolId, date, child.studentId));

    // In a transaction: the check-out hook and the scheduler can scan the same
    // child at once, and only one of them may call the charge new (and push).
    const outcome = await db.runTransaction(async tx => {
      const existing = await tx.get(ref);
      if (existing.exists && existing.data().status !== "pending") return null; // reviewed: stands
      if (calc.amount <= 0) {
        // An unreviewed suggestion whose basis went away (check-out corrected).
        if (existing.exists) { tx.delete(ref); return "cleared"; }
        return null;
      }
      const doc2 = {
        chargeId: ref.id, schoolId, date,
        studentId: child.studentId, studentName: child.studentName, class: child.class,
        familyId: child.familyId,
        hoursMode: child.mode, scheduledStart: child.start, scheduledEnd: child.end, scheduledMinutes: child.minutes, inTime, outTime,
        ...calc,
        computedAmount: calc.amount,
        graceMinutes: settings.graceMinutes, blockMinutes: settings.blockMinutes,
        ratePerBlock: settings.ratePerBlock,
        status: "pending",
        updatedAt: nowISO(),
        createdAt: existing.exists ? (existing.data().createdAt || nowISO()) : nowISO(),
      };
      tx.set(ref, doc2);
      return existing.exists ? "updated" : { created: doc2 };
    });
    if (outcome === "cleared") cleared++;
    else if (outcome === "updated") updated++;
    else if (outcome && outcome.created) created.push(toCharge(outcome.created));
  }

  return { date, created, updated, cleared };
}

function _days(from, to) {
  const out = [];
  const d = new Date(`${from}T00:00:00Z`), end = new Date(`${to}T00:00:00Z`);
  while (d <= end) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

/** Re-scan a range (admin "Recalculate"). */
async function scanRange(schoolId, from, to) {
  if (!isISODate(from) || !isISODate(to) || to < from) throw invalid("Give a from and to date, YYYY-MM-DD.");
  const days = _days(from, to);
  if (days.length > MAX_RANGE_DAYS) throw invalid(`Recalculate at most ${MAX_RANGE_DAYS} days at a time.`);
  if (to > schoolToday()) throw invalid("Cannot recalculate future days.");
  const out = { days: days.length, created: [], updated: 0, cleared: 0 };
  for (const day of days) {
    const r = await scanDay(schoolId, day);
    out.created.push(...r.created); out.updated += r.updated || 0; out.cleared += r.cleared || 0;
  }
  return out;
}

async function listCharges(schoolId, { from, to, status, studentId } = {}) {
  let q = chargeCol().where("schoolId", "==", schoolId);
  if (studentId) q = q.where("studentId", "==", studentId);
  const snap = await q.get();
  let rows = snap.docs.map(toCharge);
  if (from)   rows = rows.filter(r => r.date >= from);
  if (to)     rows = rows.filter(r => r.date <= to);
  if (status) rows = rows.filter(r => r.status === status);
  rows.sort((a, b) => (b.date.localeCompare(a.date)) || a.studentName.localeCompare(b.studentName));
  return rows;
}

function summarise(rows) {
  const by = s => rows.filter(r => r.status === s);
  const sum = list => money(list.reduce((t, r) => t + Number(r.amount || 0), 0));
  return {
    pending:  { count: by("pending").length,  amount: sum(by("pending")) },
    approved: { count: by("approved").length, amount: sum(by("approved")) },
    billed:   { count: by("billed").length,   amount: sum(by("billed")) },
    waived:   { count: by("waived").length,   amount: money(by("waived").reduce((t, r) => t + Number(r.computedAmount || 0), 0)) },
  };
}

async function _owned(tx, schoolId, id) {
  const snap = await tx.get(chargeCol().doc(String(id || "")));
  if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Charge not found.");
  return snap;
}

/**
 * Review one charge.
 *   approve  { amount? , note? }  amount may be lowered (never raised above computed)
 *   waive    { note }             reason required
 *   reopen                        back to pending (not once billed)
 * In a transaction, so a review and an invoice run can never both win.
 */
async function review(schoolId, id, action, input = {}, actor = {}, { onlyPending = false } = {}) {
  return db.runTransaction(tx => _review(tx, schoolId, id, action, input, actor, onlyPending));
}

async function _review(tx, schoolId, id, action, { amount, note } = {}, actor, onlyPending) {
  const snap = await _owned(tx, schoolId, id);
  const cur = toCharge(snap);
  if (onlyPending && cur.status !== "pending") throw invalid("Already reviewed.");
  if (cur.status === "billed") throw invalid(`Already on invoice ${cur.invoiceNumber || ""}. Void that invoice to change it.`.trim());
  const text = String(note || "").trim().slice(0, 300);
  const stamp = { reviewedBy: actor.id || "system", reviewedAt: nowISO(), updatedAt: nowISO() };
  let patch;
  if (action === "approve") {
    let amt = cur.computedAmount;
    if (amount !== undefined && amount !== null && amount !== "") {
      amt = money(amount);
      if (!(amt > 0)) throw invalid("An approved amount must be more than zero. Waive it instead.");
      if (amt > cur.computedAmount) throw invalid(`Cannot approve more than the computed ${cur.computedAmount}.`);
      if (amt !== cur.computedAmount && !text) throw invalid("Say why the amount was changed.");
    }
    patch = { status: "approved", amount: amt, reviewNote: text, ...stamp };
  } else if (action === "waive") {
    if (!text) throw invalid("Waiving needs a reason.");
    patch = { status: "waived", amount: 0, reviewNote: text, ...stamp };
  } else if (action === "reopen") {
    if (cur.status === "pending") throw invalid("This charge is already waiting for review.");
    patch = { status: "pending", amount: cur.computedAmount, reviewNote: "", reviewedBy: "", reviewedAt: "", updatedAt: nowISO() };
  } else {
    throw invalid("Unknown action.");
  }
  tx.update(chargeCol().doc(snap.id), patch);
  return toCharge({ ...snap.data(), ...patch });
}

/** Approve every pending charge in the list as computed. */
async function approveMany(schoolId, ids = [], actor = {}) {
  if (!Array.isArray(ids) || ids.length === 0) throw invalid("Pick at least one charge.");
  if (ids.length > 300) throw invalid("Approve at most 300 at a time.");
  let approved = 0;
  const skipped = [];
  for (const id of ids) {
    try {
      await review(schoolId, id, "approve", {}, actor, { onlyPending: true });
      approved++;
    } catch (err) {
      if (err.name !== "ExtraHoursError") throw err;       // a database failure is not "already reviewed"
      skipped.push(id);
    }
  }
  return { approved, skipped };
}

// ── Billing hand-off (called from billingService) ─────────────────

const fmtDay = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Approved charges not yet on any invoice, per child, dated before `before`
 * (the invoice date: today's extra time belongs on the NEXT bill).
 * Returns Map(studentId → { line, chargeIds }).
 */
async function unbilledLines(schoolId, { before = schoolToday(), studentIds = null } = {}) {
  const snap = await chargeCol().where("schoolId", "==", schoolId).where("status", "==", "approved").get();
  const by = new Map();
  for (const d of snap.docs) {
    const c = toCharge(d);
    if (c.invoiceId || c.date >= before || !(c.amount > 0)) continue;
    if (studentIds && !studentIds.has(c.studentId)) continue;
    if (!by.has(c.studentId)) by.set(c.studentId, []);
    by.get(c.studentId).push(c);
  }
  const out = new Map();
  for (const [sid, list] of by) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const total = money(list.reduce((t, c) => t + c.amount, 0));
    const mins = list.reduce((t, c) => t + c.extraMinutes, 0);
    const span = list.length === 1 ? fmtDay(list[0].date) : `${fmtDay(list[0].date)}–${fmtDay(list[list.length - 1].date)}`;
    out.set(sid, {
      chargeIds: list.map(c => c.chargeId),
      line: {
        lineId: "XH", planId: "", kind: "fee", feeType: "daycare", source: "extra_hours",
        label: `Extra daycare hours · ${list.length} day${list.length === 1 ? "" : "s"} (${span})`.slice(0, 80),
        amount: total, dueDate: "", extraMinutes: mins,
      },
    });
  }
  return out;
}

/**
 * Re-read a line's charges inside the invoice's transaction, before its writes.
 * Throws CHARGES_CHANGED when one was waived, reopened, lowered or billed since
 * the line was worked out, so the caller can work it out again.
 */
async function assertUnbilledInTx(tx, chargeIds, amount) {
  let total = 0;
  for (const id of chargeIds) {
    const snap = await tx.get(chargeCol().doc(id));
    const c = snap.exists ? snap.data() : null;
    if (!c || c.status !== "approved" || c.invoiceId) throw new ExtraHoursError("These extra hours changed.", 409, "CHARGES_CHANGED");
    total += Number(c.amount || 0);
  }
  if (money(total) !== money(amount)) throw new ExtraHoursError("These extra hours changed.", 409, "CHARGES_CHANGED");
}

/** Stage the "billed" writes inside the invoice's own transaction. */
function markBilledInTx(tx, chargeIds, invoice) {
  for (const id of chargeIds) {
    tx.update(chargeCol().doc(id), {
      status: "billed", invoiceId: invoice.invoiceId, invoiceNumber: invoice.invoiceNumber,
      billedAt: nowISO(), updatedAt: nowISO(),
    });
  }
}

/** Charges billed on an invoice, as refs — read BEFORE a void transaction. */
async function billedRefsFor(schoolId, invoiceId) {
  const snap = await chargeCol().where("schoolId", "==", schoolId).where("invoiceId", "==", invoiceId).get();
  return snap.docs.map(d => chargeCol().doc(d.id));
}

function releaseInTx(tx, refs) {
  for (const ref of refs) {
    tx.update(ref, { status: "approved", invoiceId: "", invoiceNumber: "", billedAt: "", updatedAt: nowISO() });
  }
}

// ── Parent view and push ──────────────────────────────────────────

async function parentView(schoolId, studentId, { months = 3, className = "" } = {}) {
  const settings = await getSettings(schoolId);
  const from = new Date(Date.now() - months * 31 * 86400000).toISOString().slice(0, 10);
  const rows = (await listCharges(schoolId, { studentId, from }));
  const hours = (await hoursCol().doc(`${schoolId}_${studentId}`).get());
  const own = hours.exists ? hours.data() : null;
  return {
    // Only for a child in one of the rule's classes; others have no daycare hours.
    enabled: settings.enabled && inClasses(settings, className),
    hours: hoursFor(settings, className, own),
    rule: { graceMinutes: settings.graceMinutes, blockMinutes: settings.blockMinutes, ratePerBlock: settings.ratePerBlock, chargeEarly: settings.chargeEarly },
    charges: rows.map(r => ({
      chargeId: r.chargeId, date: r.date, inTime: r.inTime, outTime: r.outTime,
      scheduledStart: r.scheduledStart, scheduledEnd: r.scheduledEnd,
      extraMinutes: r.extraMinutes, earlyMinutes: r.earlyMinutes, lateMinutes: r.lateMinutes,
      amount: r.status === "waived" ? 0 : (r.status === "pending" ? r.computedAmount : r.amount),
      status: r.status, invoiceNumber: r.invoiceNumber, note: r.status === "waived" ? r.reviewNote : "",
    })),
  };
}

function notifyNew(schoolId, charges) {
  if (!charges.length) return;
  const notif = require("./notificationService");
  const { text } = require("./notificationText");
  notif.notifyAsync(async () => {
    for (const c of charges) {
      await notif.fireForStudent(c.studentId, schoolId, {
        type: notif.TYPES.DAYCARE_EXTRA_HOURS,
        childId: c.studentId,
        ...text("extraHours", {
          name: (c.studentName || "").split(" ")[0] || "your child",
          minutes: String(c.extraMinutes),
          amount: String(c.computedAmount),
          day: fmtDay(c.date),
        }),
        deepLink: `/parent-extra-hours?child=${encodeURIComponent(c.studentId)}`,
      }).catch(() => {});
    }
  });
}

/** attendanceService.checkOut calls this; never throws into the caller. */
function onCheckOut(record) {
  if (!record || !record.studentId || !record.date) return;
  const schoolId = record.schoolId || SCHOOL_ID;
  Promise.resolve()
    .then(() => moduleOpen(schoolId, "EXTRA_HOURS"))
    .then(open => (open ? scanDay(schoolId, record.date, { studentId: record.studentId }) : {}))
    .then(r => notifyNew(schoolId, r.created || []))
    .catch(err => console.warn(`[extra-hours] check-out scan failed: ${err.message}`));
}

/** Schools that switched the rule on (scheduler). */
async function enabledSchools() {
  const snap = await db.collection("settings").where("enabled", "==", true).get();
  return snap.docs
    .filter(d => d.id.startsWith("extraHours_"))
    .map(d => d.id.slice("extraHours_".length));
}

module.exports = {
  DEFAULTS, STATUSES, ExtraHoursError,
  localHHMM, computeCharge, fromMin, toMin,
  getSettings, saveSettings,
  listChildren, setChildHours,
  scanDay, scanRange, listCharges, summarise, review, approveMany,
  unbilledLines, assertUnbilledInTx, markBilledInTx, billedRefsFor, releaseInTx,
  parentView, notifyNew, onCheckOut, enabledSchools,
};
