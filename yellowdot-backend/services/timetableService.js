/**
 * timetableService.js — Timetable
 * ─────────────────────────────────────────────────────────────────────
 * Each class has one repeating Monday–Saturday schedule of time slots
 * (Circle time 9:00–9:20, Snack, Free play…). A day change replaces that
 * schedule for one date: either the day is closed (a holiday) or it gets its
 * own list of slots ("Sports day"). A change is for one class or for the
 * whole school; a class's own change wins on the same date.
 *
 * Schedules belong to a class, not a batch: children are not linked to
 * batches yet (Student Enrollment is still sample data), so a class is what
 * parents and teachers can be matched by.
 *
 * A slot may name a learning area (the Lesson Plans list). The week view then
 * shows that day's activities in the same area from the class's week plan.
 * Read-only: nothing here writes to Lesson Plans. Parents see those
 * activities only once the week plan is shared, as on the Lesson Plans page.
 *
 * Collections
 *   timetables/{schoolId}__{classId}
 *     schoolId, classId, className,
 *     days: { mon..sat: [{ id, start, end, title, kind, learningArea, note }] },
 *     updatedAt, updatedBy, updatedByName
 *   timetableChanges/{schoolId}__{classId|all}__{YYYY-MM-DD}
 *     schoolId, classId ("" = whole school), className, date, closed, reason,
 *     slots (as above; empty when closed), updatedAt, updatedBy, updatedByName
 *
 * Ids are built from the school, class and date, so two people saving at
 * once write the same document. Only "==" queries; no composite index.
 */

const crypto = require("node:crypto");
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const lessons = require("./lessonPlanService");
const { classKey } = require("./allocationRules");

const templates = () => db.collection("timetables");
const changes   = () => db.collection("timetableChanges");
const nowISO = () => new Date().toISOString();

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_LABELS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const KINDS = [
  { id: "activity", label: "Activity", emoji: "⭐" },
  { id: "routine",  label: "Routine",  emoji: "🧼" },
  { id: "meal",     label: "Meal",     emoji: "🍎" },
  { id: "nap",      label: "Nap",      emoji: "😴" },
  { id: "play",     label: "Play",     emoji: "🧸" },
  { id: "other",    label: "Other",    emoji: "📌" },
];
const KIND_IDS = KINDS.map(k => k.id);
const AREA_IDS = lessons.LEARNING_AREAS.map(a => a.id);
const MAX_SLOTS_PER_DAY = 20;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 400;

class TimetableError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "TimetableError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const mins = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const newId = () => crypto.randomBytes(6).toString("hex");
const templateId = (schoolId, classId) => `${schoolId}__${classId}`;
const changeId = (schoolId, classId, date) => `${schoolId}__${classId || "all"}__${date}`;
const emptyDays = () => Object.fromEntries(DAYS.map(d => [d, []]));

function isRealDate(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** "mon".."sat" for a date, or "" for a Sunday. */
const dayKeyOf = iso => ["", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()];
const dateOfDay = (week, day) => addDays(week, DAYS.indexOf(day));

function cleanWeek(input) {
  if (!input) return lessons.weekStart(schoolToday());
  if (!isRealDate(input)) throw new TimetableError("Pick a week.", 400, "BAD_WEEK");
  return lessons.weekStart(input);
}

/**
 * Validate one day's slots: times, a title, a known kind and area, no
 * overlaps, at most MAX_SLOTS_PER_DAY. Returns them sorted by start time.
 * `where` names the day in error messages ("Monday", "25 Dec").
 */
function cleanSlots(list, where) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new TimetableError(`The slots for ${where} are not a list.`);
  if (list.length > MAX_SLOTS_PER_DAY) throw new TimetableError(`${where} can have at most ${MAX_SLOTS_PER_DAY} slots.`, 400, "TOO_MANY");
  const out = list.map(raw => {
    const s = raw && typeof raw === "object" ? raw : {};
    const start = text(s.start, 5);
    const end = text(s.end, 5);
    const title = text(s.title, 60);
    if (!title) throw new TimetableError(`Every slot on ${where} needs a name.`, 400, "NO_TITLE");
    if (!TIME_RE.test(start) || !TIME_RE.test(end)) throw new TimetableError(`"${title}" on ${where} needs a start and end time.`, 400, "BAD_TIME");
    if (mins(end) <= mins(start)) throw new TimetableError(`"${title}" on ${where} must end after it starts.`, 400, "BAD_TIME");
    const kind = KIND_IDS.includes(s.kind) ? s.kind : "activity";
    const learningArea = s.learningArea ? String(s.learningArea) : "";
    if (learningArea && !AREA_IDS.includes(learningArea)) throw new TimetableError(`"${title}" has an unknown learning area.`, 400, "BAD_AREA");
    const id = typeof s.id === "string" && /^[a-z0-9]{4,24}$/i.test(s.id) ? s.id : newId();
    return { id, start, end, title, kind, learningArea, note: text(s.note, 140) };
  }).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  for (let i = 1; i < out.length; i += 1) {
    if (mins(out[i].start) < mins(out[i - 1].end)) {
      throw new TimetableError(`"${out[i - 1].title}" and "${out[i].title}" on ${where} overlap.`, 400, "OVERLAP");
    }
  }
  const ids = new Set();
  for (const s of out) { if (ids.has(s.id)) s.id = newId(); ids.add(s.id); }
  return out;
}

function cleanDays(days) {
  if (!days || typeof days !== "object" || Array.isArray(days)) throw new TimetableError("Send the week's days.");
  return Object.fromEntries(DAYS.map(d => [d, cleanSlots(days[d], DAY_LABELS[d])]));
}

const shapeSlots = list => (Array.isArray(list) ? list : []).map(s => ({
  id: s.id || "", start: s.start || "", end: s.end || "", title: s.title || "",
  kind: s.kind || "activity", learningArea: s.learningArea || "", note: s.note || "",
}));

// ── Classes ──────────────────────────────────────────────────────────

const listClasses = schoolId => lessons.listClasses(schoolId);

async function classById(classId, schoolId) {
  if (!classId || typeof classId !== "string") return null;
  const doc = await db.collection("classes").doc(classId).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) return null;
  return { id: doc.id, name: doc.data().name || doc.id };
}

async function requireClass(classId, schoolId) {
  const cls = await classById(classId, schoolId);
  if (!cls) throw new TimetableError("That class was not found.", 404, "NOT_FOUND");
  return cls;
}

/**
 * The ids of the classes a login is actively allocated to on Teacher
 * Allocation (which links a login to a class name).
 */
async function classIdsOfTeacher(schoolId, userId, classes) {
  if (!userId) return [];
  const snap = await db.collection("teacherAllocations")
    .where("schoolId", "==", schoolId).where("userId", "==", userId).get();
  const keys = new Set(snap.docs.map(d => d.data())
    .filter(a => (a.status || "Active") === "Active")
    .map(a => a.classKey || classKey(a.className || "")));
  return classes.filter(c => keys.has(classKey(c.name))).map(c => c.id);
}

/** A linked child's class: by classId, or by the class name older records carry. */
async function classOfChild(child, schoolId) {
  if (child.classId) {
    const cls = await classById(child.classId, schoolId);
    if (cls) return cls;
  }
  if (!child.className) return null;
  const all = await listClasses(schoolId);
  return all.find(c => classKey(c.name) === classKey(child.className)) || null;
}

// ── Weekly template ──────────────────────────────────────────────────

async function getTemplate(schoolId, cls) {
  const doc = await templates().doc(templateId(schoolId, cls.id)).get();
  const d = doc.exists ? doc.data() : null;
  const days = emptyDays();
  for (const k of DAYS) days[k] = shapeSlots(d?.days?.[k]);
  return {
    classId: cls.id, className: cls.name, days,
    updatedAt: d?.updatedAt || "", updatedByName: d?.updatedByName || "",
  };
}

async function saveTemplate(schoolId, cls, input, actor) {
  const days = cleanDays(input?.days);
  await templates().doc(templateId(schoolId, cls.id)).set({
    schoolId, classId: cls.id, className: cls.name, days,
    updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name,
  });
  return getTemplate(schoolId, cls);
}

// ── Day changes ──────────────────────────────────────────────────────

function shapeChange(id, d) {
  return {
    id, classId: d.classId || "", className: d.classId ? (d.className || "") : "Whole school",
    date: d.date || "", closed: !!d.closed, reason: d.reason || "", slots: d.closed ? [] : shapeSlots(d.slots),
    updatedAt: d.updatedAt || "", updatedByName: d.updatedByName || "",
  };
}

/** Every change of the school from `from` to `to` (inclusive), by date. */
async function listChanges(schoolId, from, to) {
  const start = from && isRealDate(from) ? from : schoolToday();
  const end = to && isRealDate(to) ? to : addDays(start, 90);
  if (end < start) throw new TimetableError("The end date is before the start date.", 400, "BAD_RANGE");
  if (addDays(start, MAX_RANGE_DAYS) < end) throw new TimetableError("Pick a shorter range.", 400, "BAD_RANGE");
  const snap = await changes().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeChange(d.id, d.data()))
    .filter(c => c.date >= start && c.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date) || a.className.localeCompare(b.className));
}

async function saveChange(schoolId, input, actor) {
  const date = text(input?.date, 10);
  if (!isRealDate(date)) throw new TimetableError("Pick the date of the change.", 400, "BAD_DATE");
  if (!dayKeyOf(date)) throw new TimetableError("The school is closed on Sundays; pick another day.", 400, "SUNDAY");
  const classId = input?.classId ? String(input.classId) : "";
  const cls = classId ? await requireClass(classId, schoolId) : null;
  const closed = input?.closed === true;
  const reason = text(input?.reason, 80);
  if (!reason) throw new TimetableError("Say why the day is different (for example, Sports day).", 400, "NO_REASON");
  const slots = closed ? [] : cleanSlots(input?.slots, date);
  if (!closed && slots.length === 0) throw new TimetableError("Add the day's slots, or mark the day closed.", 400, "NO_SLOTS");
  const id = changeId(schoolId, classId, date);
  const doc = {
    schoolId, classId, className: cls ? cls.name : "", date, closed, reason, slots,
    updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name,
  };
  await changes().doc(id).set(doc);
  return shapeChange(id, doc);
}

async function removeChange(schoolId, id) {
  if (!id || typeof id !== "string") throw new TimetableError("That change was not found.", 404, "NOT_FOUND");
  const ref = changes().doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new TimetableError("That change was not found.", 404, "NOT_FOUND");
  await ref.delete();
  return { ok: true, id };
}

// ── The week as it will run ──────────────────────────────────────────

/**
 * Lesson plan activities of a class's week, by day. Only a shared plan when
 * `sharedOnly` (parents).
 */
async function lessonDays(schoolId, classId, week, sharedOnly) {
  const doc = await db.collection("lessonPlans").doc(lessons.planId(schoolId, "week", classId, week)).get();
  if (!doc.exists) return null;
  const d = doc.data();
  if (sharedOnly && !d.shared) return null;
  return Object.fromEntries(DAYS.map(k => [k, (Array.isArray(d.days?.[k]) ? d.days[k] : []).map(i => ({
    id: i.id || "", title: i.title || "", learningArea: i.learningArea || "", durationMins: i.durationMins || 0, done: !!i.done,
  }))]));
}

/**
 * Each day of the week as it will run for the class: the template, or the
 * date's change (class first, then whole school). Slots with a learning area
 * carry that day's lesson plan activities in the area; the rest of the
 * day's activities are in `otherLessons`.
 */
async function weekView(schoolId, cls, weekInput, { parent = false } = {}) {
  const week = cleanWeek(weekInput);
  const saturday = dateOfDay(week, "sat");
  const [template, weekChanges, planDays] = await Promise.all([
    getTemplate(schoolId, cls),
    listChanges(schoolId, week, saturday),
    lessonDays(schoolId, cls.id, week, parent),
  ]);
  const days = DAYS.map(day => {
    const date = dateOfDay(week, day);
    const change = weekChanges.find(c => c.date === date && c.classId === cls.id)
      || weekChanges.find(c => c.date === date && !c.classId) || null;
    const slots = change ? change.slots : template.days[day];
    const planned = planDays?.[day] || [];
    const used = new Set();
    const withLessons = slots.map(s => {
      const matched = s.learningArea ? planned.filter(i => i.learningArea === s.learningArea) : [];
      matched.forEach(i => used.add(i.id));
      return { ...s, lessons: matched };
    });
    return {
      day, date,
      closed: !!change?.closed,
      change: change ? { id: change.id, reason: change.reason, wholeSchool: !change.classId, closed: change.closed } : null,
      slots: change?.closed ? [] : withLessons,
      otherLessons: change?.closed ? [] : planned.filter(i => !used.has(i.id)),
    };
  });
  return {
    classId: cls.id, className: cls.name, week,
    prevWeek: addDays(week, -7), nextWeek: addDays(week, 7), today: schoolToday(),
    hasTemplate: DAYS.some(d => template.days[d].length > 0),
    lessonPlan: planDays ? true : false,
    days,
    ...(parent ? {} : { updatedAt: template.updatedAt, updatedByName: template.updatedByName }),
  };
}

module.exports = {
  TimetableError,
  DAYS, DAY_LABELS, KINDS, MAX_SLOTS_PER_DAY,
  cleanSlots, cleanDays, dayKeyOf, templateId, changeId,
  listClasses, classById, requireClass, classIdsOfTeacher, classOfChild,
  getTemplate, saveTemplate,
  listChanges, saveChange, removeChange,
  weekView,
};
