/**
 * allocationRules.js — shared by Teacher Allocation and Classroom Allocation
 * ─────────────────────────────────────────────────────────────────────
 * Text cleanup, the class-name key that matches students.class, optional
 * hours ("HH:mm", both or neither), and the error type the routes turn
 * into a 4xx with the message shown to staff.
 */

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ["Active", "Inactive"];

class AllocationError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "AllocationError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const classKey = name => text(name, 60).toLowerCase();
const mins = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const overlaps = (a, b) => mins(a.startTime) < mins(b.endTime) && mins(b.startTime) < mins(a.endTime);

/** The schedule fields every allocation shares, validated. */
function cleanSchedule(input) {
  const startTime = text(input.startTime, 5);
  const endTime   = text(input.endTime, 5);
  const effectiveDate = text(input.effectiveDate, 10);
  if ((startTime || endTime) && !(TIME_RE.test(startTime) && TIME_RE.test(endTime))) {
    throw new AllocationError("Give both a start and an end time, or neither.", 400, "BAD_TIME");
  }
  if (startTime && mins(endTime) <= mins(startTime)) {
    throw new AllocationError("The end time must be after the start time.", 400, "BAD_TIME");
  }
  if (effectiveDate && !DATE_RE.test(effectiveDate)) throw new AllocationError("Choose a valid date.", 400, "BAD_DATE");
  return {
    startTime, endTime, effectiveDate,
    notes: text(input.notes, 300),
    status: STATUSES.includes(input.status) ? input.status : "Active",
  };
}

/** The first of `others` an active, timed allocation `doc` would clash with. */
function clashWith(doc, others) {
  if (doc.status !== "Active" || !doc.startTime) return null;
  return others.find(o => (o.status || "Active") === "Active" && o.startTime && o.endTime && overlaps(doc, o)) || null;
}

module.exports = { AllocationError, text, classKey, mins, overlaps, cleanSchedule, clashWith };
