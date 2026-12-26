/**
 * enquiryService.js — Admissions & Enquiries (module 37)
 * ─────────────────────────────────────────────────────────────────────
 * A family calls, walks in, messages or is referred. Staff log the enquiry,
 * follow up on a date they set, book and hold a tour, hand over the form,
 * and either admit the child (the Add Student wizard, prefilled) or mark the
 * enquiry lost with a reason.
 *
 *   new → contacted → tour_booked → toured → form_given → admitted
 *     └──────────────┴──────┬──────┴────────┘
 *                         lost (reason)  ── reopen ──▶ contacted
 *
 * Any open stage may move to any other open stage (a board is dragged, and
 * families skip steps). "admitted" is reached only through admit(), which
 * links the new student; "lost" needs a reason. Both are closing moves.
 *
 * `furthestStage` remembers the furthest open stage ever reached, so the
 * funnel still counts a family who toured and was then lost.
 *
 * Collections
 *   enquiries/{id}
 *     schoolId, centerId, childName, childDob, childGender, classSought,
 *     startMonth ("YYYY-MM"), parentName, relation, phone, phoneKey, email,
 *     locality, source, referredBy, assignedTo { id, name } | null,
 *     stage, furthestStage, nextFollowUpAt ("YYYY-MM-DD" | ""),
 *     lostReason, lostNote, studentId, visitorIds[], lastActivityAt,
 *     stageChangedAt, admittedAt, lostAt, createdAt/By/ByName, updatedAt/By
 *   enquiryActivity/{id}
 *     schoolId, enquiryId, type, text, fromStage, toStage, at, by, byName
 *
 * A top-level activity collection (not a sub-collection) keeps every query
 * a single "==" filter: no composite index, and the test double supports it.
 * Every lookup is school-scoped; another school's enquiry is a 404.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");

const col = () => db.collection("enquiries");
const activityCol = () => db.collection("enquiryActivity");
const nowISO = () => new Date().toISOString();

const STAGES = [
  { id: "new",         label: "New" },
  { id: "contacted",   label: "Contacted" },
  { id: "tour_booked", label: "Tour booked" },
  { id: "toured",      label: "Toured" },
  { id: "form_given",  label: "Form given" },
  { id: "admitted",    label: "Admitted" },
  { id: "lost",        label: "Lost" },
];
const STAGE_IDS = STAGES.map(s => s.id);
const OPEN_STAGES = ["new", "contacted", "tour_booked", "toured", "form_given"];
const FUNNEL = [...OPEN_STAGES, "admitted"];

const SOURCES = [
  { id: "walk_in",  label: "Walk-in" },
  { id: "phone",    label: "Phone call" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "website",  label: "Website" },
  { id: "referral", label: "Referral" },
  { id: "social",   label: "Social media" },
  { id: "event",    label: "Event or flyer" },
  { id: "other",    label: "Other" },
];
const SOURCE_IDS = SOURCES.map(s => s.id);

const LOST_REASONS = [
  { id: "fees",          label: "Fees" },
  { id: "distance",      label: "Distance or location" },
  { id: "timing",        label: "Timings" },
  { id: "other_school",  label: "Chose another school" },
  { id: "no_response",   label: "No response" },
  { id: "not_ready",     label: "Child not ready yet" },
  { id: "other",         label: "Other" },
];
const LOST_IDS = LOST_REASONS.map(r => r.id);

// The Add Student wizard's programme list (StudentWizard/schema.js CLASSES):
// an admitted enquiry prefills it, so the two must agree.
const PROGRAMMES = ["Daycare", "Playgroup", "Nursery", "LKG", "UKG", "Class 1", "Class 2", "Class 3", "Class 4", "Class 5"];

const ACTIVITY_TYPES = ["note", "call", "tour"];   // what staff log by hand
const GENDERS = ["", "Male", "Female", "Other"];
const RELATIONS = ["", "Mother", "Father", "Guardian", "Grandparent", "Other"];

class EnquiryError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "EnquiryError";
    this.status = status;
    this.code = code;
  }
}

// ── Cleaning input ──────────────────────────────────────────────────

const text = (v, max = 200) => (v === undefined || v === null ? "" : String(v).trim().slice(0, max));

function cleanPhone(v, { required = false } = {}) {
  const raw = text(v, 24);
  if (!raw) {
    if (required) throw new EnquiryError("A phone number is needed for an enquiry.", 400, "NO_PHONE");
    return "";
  }
  const phone = raw.replace(/[\s()-]/g, "");
  if (!/^\+?\d{7,15}$/.test(phone)) throw new EnquiryError("Give a phone number of 7 to 15 digits.", 400, "BAD_PHONE");
  return phone;
}

/** The last ten digits: "+91 98200 12345" and "09820012345" are the same family. */
const phoneKey = phone => String(phone || "").replace(/\D/g, "").slice(-10);

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function cleanDate(v, label) {
  const s = text(v, 10);
  if (!s) return "";
  if (!isRealDate(s)) throw new EnquiryError(`${label} is not a real date.`, 400, "BAD_DATE");
  return s;
}

function cleanMonth(v) {
  const s = text(v, 7);
  if (!s) return "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new EnquiryError("The start month should look like 2027-04.", 400, "BAD_MONTH");
  return s;
}

function cleanEmail(v) {
  const s = text(v, 120).toLowerCase();
  if (!s) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new EnquiryError("That email address does not look right.", 400, "BAD_EMAIL");
  return s;
}

function oneOf(v, list, label, fallback = "") {
  const s = text(v, 40);
  if (!s) return fallback;
  if (!list.includes(s)) throw new EnquiryError(`Unknown ${label}.`, 400, "BAD_CHOICE");
  return s;
}

/** Details staff type in. `partial` keeps fields the request leaves out. */
function cleanDetails(input, { partial = false } = {}) {
  const has = k => input[k] !== undefined;
  const out = {};
  const put = (k, fn) => { if (!partial || has(k)) out[k] = fn(input[k]); };

  put("childName",   v => text(v, 80));
  put("childDob",    v => cleanDate(v, "Date of birth"));
  put("childGender", v => oneOf(v, GENDERS, "gender"));
  put("classSought", v => oneOf(v, PROGRAMMES, "programme"));
  put("startMonth",  v => cleanMonth(v));
  put("parentName",  v => text(v, 80));
  put("relation",    v => oneOf(v, RELATIONS, "relation"));
  put("phone",       v => cleanPhone(v, { required: true }));
  put("email",       v => cleanEmail(v));
  put("locality",    v => text(v, 120));
  put("source",      v => oneOf(v, SOURCE_IDS, "source", "walk_in"));
  put("referredBy",  v => text(v, 80));
  put("nextFollowUpAt", v => cleanDate(v, "The follow-up date"));

  if ("childName" in out && !out.childName) throw new EnquiryError("Give the child's name.", 400, "NO_CHILD");
  if ("parentName" in out && !out.parentName) throw new EnquiryError("Give the parent's name.", 400, "NO_PARENT");
  if ("phone" in out) out.phoneKey = phoneKey(out.phone);
  return out;
}

// ── Reading ─────────────────────────────────────────────────────────

const stageIndex = id => FUNNEL.indexOf(id);
const further = (a, b) => (stageIndex(b) > stageIndex(a) ? b : a);

function shape(id, d) {
  return {
    id,
    childName: d.childName || "", childDob: d.childDob || "", childGender: d.childGender || "",
    classSought: d.classSought || "", startMonth: d.startMonth || "",
    parentName: d.parentName || "", relation: d.relation || "", phone: d.phone || "", email: d.email || "",
    locality: d.locality || "", source: d.source || "other", referredBy: d.referredBy || "",
    assignedTo: d.assignedTo || null,
    stage: STAGE_IDS.includes(d.stage) ? d.stage : "new",
    furthestStage: d.furthestStage || d.stage || "new",
    nextFollowUpAt: d.nextFollowUpAt || "",
    lostReason: d.lostReason || "", lostNote: d.lostNote || "",
    studentId: d.studentId || "", visitorIds: d.visitorIds || [],
    centerId: d.centerId || "",
    lastActivityAt: d.lastActivityAt || d.createdAt || "",
    stageChangedAt: d.stageChangedAt || d.createdAt || "",
    admittedAt: d.admittedAt || "", lostAt: d.lostAt || "",
    createdAt: d.createdAt || "", createdByName: d.createdByName || "",
    updatedAt: d.updatedAt || "",
  };
}

async function allForSchool(schoolId) {
  const snap = await col().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shape(d.id, d.data()));
}

async function requireOwned(id, schoolId) {
  const snap = await col().doc(String(id)).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new EnquiryError("Enquiry not found.", 404, "NOT_FOUND");
  return snap;
}

const isOpen = e => OPEN_STAGES.includes(e.stage);

/** Follow-up state of one enquiry on `today`: "overdue", "today", "later" or "". */
function followUpState(e, today = schoolToday()) {
  if (!isOpen(e) || !e.nextFollowUpAt) return "";
  if (e.nextFollowUpAt < today) return "overdue";
  if (e.nextFollowUpAt === today) return "today";
  return "later";
}

/**
 * The list, newest first. Filters: stage ("open" for every open stage),
 * source, assignedTo ("me" or an id, "none" for unassigned), q (child,
 * parent, phone), due ("today" = today or overdue).
 */
async function list(schoolId, filters = {}, { me = "" } = {}) {
  const today = schoolToday();
  const q = text(filters.q, 60).toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const who = filters.assignedTo === "me" ? me : text(filters.assignedTo, 80);
  let rows = await allForSchool(schoolId);
  rows = rows.filter(e => {
    if (filters.stage === "open" ? !isOpen(e) : filters.stage && e.stage !== filters.stage) return false;
    if (filters.source && e.source !== filters.source) return false;
    if (who === "none" ? !!e.assignedTo : who && e.assignedTo?.id !== who) return false;
    if (filters.due === "today" && !["today", "overdue"].includes(followUpState(e, today))) return false;
    if (q) {
      const hay = `${e.childName} ${e.parentName} ${e.email} ${e.locality}`.toLowerCase();
      if (!hay.includes(q) && !(qDigits.length >= 3 && phoneKey(e.phone).includes(qDigits))) return false;
    }
    return true;
  });
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return rows.map(e => ({ ...e, followUp: followUpState(e, today) }));
}

async function get(id, schoolId) {
  const snap = await requireOwned(id, schoolId);
  const actSnap = await activityCol().where("enquiryId", "==", snap.id).get();
  const activity = actSnap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(a => a.schoolId === schoolId)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(a => ({ id: a.id, type: a.type, text: a.text || "", fromStage: a.fromStage || "", toStage: a.toStage || "", at: a.at, byName: a.byName || "" }));
  const e = shape(snap.id, snap.data());
  return { enquiry: { ...e, followUp: followUpState(e) }, activity };
}

/** Open enquiries whose phone matches, for the visitor sign-in prompt. */
async function matchPhone(schoolId, phone) {
  const key = phoneKey(phone);
  if (key.length < 7) return [];
  const snap = await col().where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => shape(d.id, d.data()))
    .filter(e => phoneKey(e.phone) === key && e.stage !== "admitted")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Due today and overdue, oldest date first. "mine" narrows to one person. */
async function followUps(schoolId, { mine = "" } = {}) {
  const today = schoolToday();
  const rows = (await allForSchool(schoolId))
    .map(e => ({ ...e, followUp: followUpState(e, today) }))
    .filter(e => (e.followUp === "today" || e.followUp === "overdue") && (!mine || e.assignedTo?.id === mine))
    .sort((a, b) => a.nextFollowUpAt.localeCompare(b.nextFollowUpAt));
  return {
    today,
    overdue: rows.filter(e => e.followUp === "overdue"),
    dueToday: rows.filter(e => e.followUp === "today"),
  };
}

const monthStart = today => `${today.slice(0, 7)}-01`;

/**
 * Funnel numbers for enquiries received from `from` to `to` (inclusive,
 * "YYYY-MM-DD"; default: this month so far). Conversion is admitted over
 * every enquiry received in the period.
 */
async function summary(schoolId, { from, to } = {}) {
  const today = schoolToday();
  const start = isRealDate(from || "") ? from : monthStart(today);
  const end = isRealDate(to || "") ? to : today;
  if (start > end) throw new EnquiryError("The start date is after the end date.", 400, "BAD_RANGE");

  const all = await allForSchool(schoolId);
  const day = iso => (iso || "").slice(0, 10);
  const inRange = iso => day(iso) >= start && day(iso) <= end;
  const received = all.filter(e => inRange(e.createdAt));

  const count = (rows, key, ids) => {
    const out = Object.fromEntries(ids.map(id => [id, 0]));
    rows.forEach(e => { if (e[key] in out) out[e[key]] += 1; });
    return out;
  };
  const reached = Object.fromEntries(FUNNEL.map(id => [id, 0]));
  received.forEach(e => {
    const top = e.stage === "admitted" ? stageIndex("admitted") : stageIndex(e.furthestStage);
    FUNNEL.forEach((id, i) => { if (i <= top) reached[id] += 1; });
  });
  const admitted = received.filter(e => e.stage === "admitted").length;
  const lostRows = received.filter(e => e.stage === "lost");

  return {
    from: start, to: end,
    received: received.length,
    admitted,
    lost: lostRows.length,
    open: received.filter(isOpen).length,
    conversion: received.length ? Math.round((admitted / received.length) * 1000) / 10 : 0,
    // Admissions completed in the period, whenever the enquiry came in.
    admittedInPeriod: all.filter(e => e.stage === "admitted" && inRange(e.admittedAt)).length,
    bySource: count(received, "source", SOURCE_IDS),
    lostReasons: count(lostRows, "lostReason", LOST_IDS),
    reached,
    // The pipeline as it stands today, whatever the period.
    openByStage: count(all.filter(isOpen), "stage", OPEN_STAGES),
    followUpsDue: all.filter(e => ["today", "overdue"].includes(followUpState(e, today))).length,
  };
}

// ── Writing ─────────────────────────────────────────────────────────

async function logActivity(schoolId, enquiryId, entry, actor, at = nowISO()) {
  const doc = {
    schoolId, enquiryId, type: entry.type, text: entry.text || "",
    fromStage: entry.fromStage || "", toStage: entry.toStage || "",
    at, by: actor.id, byName: actor.name || "",
  };
  const ref = activityCol().doc();
  await ref.set(doc);
  return { id: ref.id, ...doc };
}

/** Who may be assigned: `assignees` is the list from the route (staff holding the page). */
function cleanAssignee(v, assignees) {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const id = typeof v === "object" ? text(v.id, 80) : text(v, 80);
  const found = (assignees || []).find(a => a.id === id);
  if (!found) throw new EnquiryError("That person cannot be given enquiries.", 400, "BAD_ASSIGNEE");
  return { id: found.id, name: found.name };
}

async function create(input, { schoolId, centerId = "", actor, assignees = [] }) {
  const details = cleanDetails(input);
  const assignedTo = cleanAssignee(input.assignedTo, assignees);
  const now = nowISO();
  const doc = {
    ...details,
    schoolId, centerId: centerId || "",
    assignedTo: assignedTo === undefined ? null : assignedTo,
    stage: "new", furthestStage: "new",
    lostReason: "", lostNote: "", studentId: "",
    visitorIds: Array.isArray(input.visitorIds) ? input.visitorIds.map(v => text(v, 80)).filter(Boolean) : [],
    lastActivityAt: now, stageChangedAt: now, admittedAt: "", lostAt: "",
    createdAt: now, createdBy: actor.id, createdByName: actor.name || "", updatedAt: now, updatedBy: actor.id,
  };
  const ref = col().doc();
  await ref.set(doc);
  const note = text(input.note, 1000);
  await logActivity(schoolId, ref.id, { type: "created", text: note }, actor, now);
  return shape(ref.id, doc);
}

async function update(id, input, { schoolId, actor, assignees = [] }) {
  const snap = await requireOwned(id, schoolId);
  const before = snap.data();
  const patch = cleanDetails(input, { partial: true });
  const assignedTo = cleanAssignee(input.assignedTo, assignees);
  if (assignedTo !== undefined) patch.assignedTo = assignedTo;
  if (!Object.keys(patch).length) return shape(snap.id, before);
  Object.assign(patch, { updatedAt: nowISO(), updatedBy: actor.id });
  await col().doc(snap.id).update(patch);
  if (assignedTo !== undefined && (assignedTo?.id || "") !== (before.assignedTo?.id || "")) {
    await logActivity(schoolId, snap.id, { type: "note", text: assignedTo ? `Assigned to ${assignedTo.name}.` : "No longer assigned to anyone." }, actor);
  }
  return shape(snap.id, { ...before, ...patch });
}

/**
 * Move between open stages, or to "lost" (needs `lostReason`). "admitted"
 * only through admit(). From "lost" only reopen() leads back.
 */
async function moveStage(id, input, { schoolId, actor }) {
  const snap = await requireOwned(id, schoolId);
  const before = snap.data();
  const from = before.stage || "new";
  const to = text(input.stage, 20);
  if (!STAGE_IDS.includes(to)) throw new EnquiryError("Unknown stage.", 400, "BAD_STAGE");
  if (to === "admitted") throw new EnquiryError("Use Admit to add the child as a student.", 400, "USE_ADMIT");
  if (from === "admitted") throw new EnquiryError("This child has already been admitted.", 409, "CLOSED");
  if (from === "lost" && to !== "lost") throw new EnquiryError("Reopen the enquiry first.", 409, "CLOSED");
  if (from === to && to !== "lost") return shape(snap.id, before);

  const now = nowISO();
  const note = text(input.note, 1000);
  const patch = { stage: to, stageChangedAt: now, lastActivityAt: now, updatedAt: now, updatedBy: actor.id };
  if (to === "lost") {
    patch.lostReason = oneOf(input.lostReason, LOST_IDS, "reason");
    if (!patch.lostReason) throw new EnquiryError("Say why the enquiry was lost.", 400, "NO_REASON");
    patch.lostNote = note;
    patch.lostAt = now;
    patch.nextFollowUpAt = "";
  } else {
    patch.furthestStage = further(before.furthestStage || from, to);
    if (input.nextFollowUpAt !== undefined) patch.nextFollowUpAt = cleanDate(input.nextFollowUpAt, "The follow-up date");
  }
  await col().doc(snap.id).update(patch);
  const reason = to === "lost" ? LOST_REASONS.find(r => r.id === patch.lostReason)?.label : "";
  await logActivity(schoolId, snap.id, {
    type: "stage_change", fromStage: from, toStage: to,
    text: [reason, note].filter(Boolean).join(" — "),
  }, actor, now);
  return shape(snap.id, { ...before, ...patch });
}

async function reopen(id, { schoolId, actor }) {
  const snap = await requireOwned(id, schoolId);
  const before = snap.data();
  if (before.stage !== "lost") throw new EnquiryError("Only a lost enquiry can be reopened.", 409, "NOT_LOST");
  const now = nowISO();
  const patch = { stage: "contacted", lostReason: "", lostNote: "", lostAt: "", stageChangedAt: now, lastActivityAt: now, updatedAt: now, updatedBy: actor.id };
  patch.furthestStage = further(before.furthestStage || "new", "contacted");
  await col().doc(snap.id).update(patch);
  await logActivity(schoolId, snap.id, { type: "stage_change", fromStage: "lost", toStage: "contacted", text: "Reopened." }, actor, now);
  return shape(snap.id, { ...before, ...patch });
}

/** A call, a note or a tour, and optionally the next follow-up date. */
async function addActivity(id, input, { schoolId, actor }) {
  const snap = await requireOwned(id, schoolId);
  const before = snap.data();
  const type = oneOf(input.type, ACTIVITY_TYPES, "activity", "note");
  const body = text(input.text, 2000);
  if (!body) throw new EnquiryError("Write what happened.", 400, "NO_TEXT");
  const now = nowISO();
  const patch = { lastActivityAt: now, updatedAt: now, updatedBy: actor.id };
  if (input.nextFollowUpAt !== undefined) patch.nextFollowUpAt = cleanDate(input.nextFollowUpAt, "The follow-up date");
  // A first call moves a new enquiry on; nobody should have to drag it too.
  if (type === "call" && before.stage === "new") {
    patch.stage = "contacted";
    patch.stageChangedAt = now;
    patch.furthestStage = further(before.furthestStage || "new", "contacted");
  }
  await col().doc(snap.id).update(patch);
  const entry = await logActivity(schoolId, snap.id, { type, text: body }, actor, now);
  if (patch.stage) await logActivity(schoolId, snap.id, { type: "stage_change", fromStage: "new", toStage: "contacted" }, actor, now);
  return { enquiry: shape(snap.id, { ...before, ...patch }), activity: entry };
}

/** The Add Student wizard saved the child: link the student and close the enquiry. */
async function admit(id, input, { schoolId, actor }) {
  const snap = await requireOwned(id, schoolId);
  const before = snap.data();
  if (before.stage === "admitted") throw new EnquiryError("This child has already been admitted.", 409, "CLOSED");
  const studentId = text(input.studentId, 40);
  if (!studentId) throw new EnquiryError("Which student was added?", 400, "NO_STUDENT");
  const student = await db.collection("students").doc(studentId).get();
  if (!student.exists || (student.data().schoolId && student.data().schoolId !== schoolId)) {
    throw new EnquiryError("That student was not found.", 404, "NO_STUDENT");
  }
  const now = nowISO();
  const patch = {
    stage: "admitted", furthestStage: "admitted", studentId,
    lostReason: "", lostNote: "", lostAt: "", nextFollowUpAt: "",
    admittedAt: now, stageChangedAt: now, lastActivityAt: now, updatedAt: now, updatedBy: actor.id,
  };
  await col().doc(snap.id).update(patch);
  await logActivity(schoolId, snap.id, {
    type: "admitted", fromStage: before.stage || "new", toStage: "admitted",
    text: `Added as student ${studentId}.`,
  }, actor, now);
  return shape(snap.id, { ...before, ...patch });
}

// ── The visitor log ─────────────────────────────────────────────────

async function requireVisit(visitorId, schoolId) {
  const snap = await db.collection("visitorLog").doc(text(visitorId, 80)).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new EnquiryError("That visit was not found.", 404, "NO_VISIT");
  return { id: snap.id, ...snap.data() };
}

/** A prospective parent came in: record the tour on their enquiry. */
async function linkVisit(id, input, { schoolId, actor }) {
  const snap = await requireOwned(id, schoolId);
  const before = snap.data();
  const visit = await requireVisit(input.visitorId, schoolId);
  const ids = before.visitorIds || [];
  if (ids.includes(visit.id)) return shape(snap.id, before);
  const now = nowISO();
  const patch = { visitorIds: [...ids, visit.id], lastActivityAt: now, updatedAt: now, updatedBy: actor.id };
  const from = before.stage || "new";
  const moves = OPEN_STAGES.includes(from) && stageIndex(from) < stageIndex("toured");
  if (moves) Object.assign(patch, { stage: "toured", stageChangedAt: now, furthestStage: further(before.furthestStage || from, "toured") });
  await col().doc(snap.id).update(patch);
  await logActivity(schoolId, snap.id, { type: "tour", text: `Visited the school${visit.purpose ? `: ${visit.purpose}` : ""}.` }, actor, now);
  if (moves) await logActivity(schoolId, snap.id, { type: "stage_change", fromStage: from, toStage: "toured" }, actor, now);
  return shape(snap.id, { ...before, ...patch });
}

/** No enquiry yet for this visitor: start one from the visit, already toured. */
async function createFromVisit(input, { schoolId, centerId, actor, assignees = [] }) {
  const visit = await requireVisit(input.visitorId, schoolId);
  const created = await create({
    childName: input.childName, parentName: input.parentName || visit.name,
    phone: input.phone || visit.phone, classSought: input.classSought, source: input.source || "walk_in",
    assignedTo: input.assignedTo, note: input.note,
  }, { schoolId, centerId: centerId || visit.centerId || "", actor, assignees });
  return linkVisit(created.id, { visitorId: visit.id }, { schoolId, actor });
}

module.exports = {
  STAGES, OPEN_STAGES, SOURCES, PROGRAMMES, LOST_REASONS, ACTIVITY_TYPES, GENDERS, RELATIONS,
  EnquiryError,
  list, get, matchPhone, followUps, summary,
  create, update, moveStage, reopen, addActivity, admit, linkVisit, createFromVisit,
  followUpState, phoneKey, isOpen, shape,
};
