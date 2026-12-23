/**
 * staffChecklistService.js — Staff Checklists
 * ─────────────────────────────────────────────────────────────────────
 * A checklist (title, items, who does it, when it is due) produces runs:
 * one filled-in copy for one period. Four kinds:
 *
 *   daily       chosen weekdays; a run per day, due at dueTime
 *   audit       weekly (a weekday) or monthly (a day of the month)
 *   onboarding  no schedule; a manager starts a run per new hire
 *   oneoff      one run, due on dueDate at dueTime
 *
 * Assignment is by role and/or named logins (optionally naming a class).
 * completion "each" gives every assignee their own run; "anyone" gives the
 * group one shared run that whoever does an item ticks.
 *
 * A run is open until every item is ticked (done; late if after its due
 * time). Past due it is overdue but still tickable for LOCK_AFTER_DAYS, then
 * it is locked as missed. Assignees are fixed when a run is created.
 *
 * Collections
 *   staffChecklists/{id}
 *     schoolId, title, kind, items [{ id, text, photoRequired }],
 *     schedule { days[], frequency, weekday, dayOfMonth, dueTime, dueDate },
 *     assign { roles[], userIds[], classId, className }, completion,
 *     status (active | archived), createdAt/By, updatedAt/By/ByName
 *   staffChecklistRuns/{checklistId}__{period}__{userId|all}
 *     schoolId, checklistId, title, kind, period, dueDate, dueMonth, dueTime,
 *     dueAt, subject { userId, name } | null, assigneeIds[], assigneeNames[],
 *     classId, className, items [{ id, text, photoRequired, done, doneAt,
 *     doneBy, doneByName, note, photo }], doneCount, total, status
 *     (open | done), completedAt, late, createdAt
 *
 * Runs are found by school + dueMonth (two equality filters, no composite
 * index) and by assigneeIds array-contains + dueMonth. Run ids are built
 * from checklist, period and person and written with create(), so the
 * scheduler, a second server and someone opening their list at the same
 * moment make exactly one run.
 */

const crypto = require("node:crypto");
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const store = require("./privateFileStore");

const checklists = () => db.collection("staffChecklists");
const runs = () => db.collection("staffChecklistRuns");
const nowISO = () => new Date().toISOString();

const KINDS = [
  { id: "daily",      label: "Daily duty" },
  { id: "audit",      label: "Safety & hygiene audit" },
  { id: "onboarding", label: "Onboarding" },
  { id: "oneoff",     label: "One-off" },
];
const KIND_IDS = KINDS.map(k => k.id);
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_LABELS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const ASSIGNABLE_ROLES = [
  { id: "teacher",      label: "Teachers" },
  { id: "reception",    label: "Reception" },
  { id: "accountant",   label: "Accountants" },
  { id: "center_admin", label: "Centre admins" },
  { id: "center_owner", label: "Owners" },
  { id: "admin",        label: "Principals / admins" },
];
const MAX_ITEMS = 40;
const LOCK_AFTER_DAYS = 7;
const MAX_RANGE_DAYS = 92;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Platform accounts (developer, super_admin) are not school staff and are never assigned lists.
const NOT_STAFF = new Set(["parent", "unknown", "platform_admin", "developer", "super_admin"]);
const SCHOOL_OFFSET = "+05:30";   // utils/schoolDate.js: Asia/Kolkata, no DST

class ChecklistError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "ChecklistError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const newId = () => crypto.randomBytes(6).toString("hex");

function isRealDate(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** "mon".."sat" for a date, or "" for a Sunday. */
const dayKeyOf = iso => ["", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()];
/** The Monday of a date's week (a Sunday belongs to the week before). */
function weekStart(iso) {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}
const lastDayOfMonth = month => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const dueAtOf = (date, time) => new Date(`${date}T${time || "23:59"}:00${SCHOOL_OFFSET}`).toISOString();
const monthsBetween = (from, to) => {
  const out = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7);) {
    out.push(m);
    const [y, mm] = m.split("-").map(Number);
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`;
  }
  return out;
};

// ── Checklists ───────────────────────────────────────────────────────

function cleanItems(list) {
  if (!Array.isArray(list) || list.length === 0) throw new ChecklistError("Add at least one item.", 400, "NO_ITEMS");
  if (list.length > MAX_ITEMS) throw new ChecklistError(`A checklist can have at most ${MAX_ITEMS} items.`, 400, "TOO_MANY");
  const ids = new Set();
  return list.map(raw => {
    const i = raw && typeof raw === "object" ? raw : { text: raw };
    const t = text(i.text, 120);
    if (!t) throw new ChecklistError("Every item needs some text.", 400, "EMPTY_ITEM");
    let id = typeof i.id === "string" && /^[a-z0-9]{4,24}$/i.test(i.id) ? i.id : newId();
    if (ids.has(id)) id = newId();
    ids.add(id);
    return { id, text: t, photoRequired: i.photoRequired === true };
  });
}

function cleanSchedule(kind, s = {}) {
  const dueTime = text(s.dueTime, 5);
  if (kind !== "onboarding" && !TIME_RE.test(dueTime)) throw new ChecklistError("Set the time it is due by.", 400, "BAD_TIME");
  if (kind === "daily") {
    const days = DAYS.filter(d => Array.isArray(s.days) && s.days.includes(d));
    if (!days.length) throw new ChecklistError("Pick the days it is done on.", 400, "NO_DAYS");
    return { days, dueTime };
  }
  if (kind === "audit") {
    const frequency = s.frequency === "monthly" ? "monthly" : "weekly";
    if (frequency === "weekly") {
      if (!DAYS.includes(s.weekday)) throw new ChecklistError("Pick the day of the week it is due.", 400, "NO_DAYS");
      return { frequency, weekday: s.weekday, dueTime };
    }
    const dayOfMonth = Number(s.dayOfMonth);
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) throw new ChecklistError("Pick the day of the month it is due (1–31).", 400, "BAD_DAY");
    return { frequency, dayOfMonth, dueTime };
  }
  if (kind === "oneoff") {
    if (!isRealDate(s.dueDate)) throw new ChecklistError("Pick the date it is due.", 400, "BAD_DATE");
    return { dueDate: s.dueDate, dueTime };
  }
  return { dueTime: TIME_RE.test(dueTime) ? dueTime : "" };
}

async function cleanAssign(schoolId, a = {}) {
  const roles = ASSIGNABLE_ROLES.map(r => r.id).filter(r => Array.isArray(a.roles) && a.roles.includes(r));
  const wanted = Array.isArray(a.userIds) ? [...new Set(a.userIds.filter(x => typeof x === "string" && x))].slice(0, 100) : [];
  let userIds = [];
  if (wanted.length) {
    const staff = await staffOf(schoolId);
    const known = new Set(staff.map(u => u.userId));
    const unknown = wanted.filter(id => !known.has(id));
    if (unknown.length) throw new ChecklistError("One of the people picked is not active staff here.", 400, "BAD_ASSIGNEE");
    userIds = wanted;
  }
  if (!roles.length && !userIds.length) throw new ChecklistError("Assign it to a role or to named staff.", 400, "NO_ASSIGNEE");
  let classId = "", className = "";
  if (a.classId) {
    const doc = await db.collection("classes").doc(String(a.classId)).get();
    if (!doc.exists || doc.data().schoolId !== schoolId) throw new ChecklistError("That class was not found.", 404, "NOT_FOUND");
    classId = doc.id;
    className = doc.data().name || doc.id;
  }
  return { roles, userIds, classId, className };
}

function shapeChecklist(id, d) {
  return {
    id, title: d.title || "", kind: d.kind || "daily", items: Array.isArray(d.items) ? d.items : [],
    schedule: d.schedule || {}, assign: { roles: [], userIds: [], classId: "", className: "", ...(d.assign || {}) },
    completion: d.completion || "each", status: d.status || "active",
    createdAt: d.createdAt || "", updatedAt: d.updatedAt || "", updatedByName: d.updatedByName || "",
  };
}

async function listChecklists(schoolId, { includeArchived = false } = {}) {
  const snap = await checklists().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeChecklist(d.id, d.data()))
    .filter(c => includeArchived || c.status === "active")
    .sort((a, b) => KIND_IDS.indexOf(a.kind) - KIND_IDS.indexOf(b.kind) || a.title.localeCompare(b.title));
}

async function requireChecklist(schoolId, id) {
  if (!id || typeof id !== "string") throw new ChecklistError("That checklist was not found.", 404, "NOT_FOUND");
  const doc = await checklists().doc(id).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new ChecklistError("That checklist was not found.", 404, "NOT_FOUND");
  return shapeChecklist(doc.id, doc.data());
}

async function cleanChecklist(schoolId, input, kindFixed) {
  const kind = kindFixed || (KIND_IDS.includes(input?.kind) ? input.kind : null);
  if (!kind) throw new ChecklistError("Pick what kind of checklist it is.", 400, "BAD_KIND");
  const title = text(input?.title, 80);
  if (!title) throw new ChecklistError("Give the checklist a name.", 400, "NO_TITLE");
  return {
    kind, title,
    items: cleanItems(input?.items),
    schedule: cleanSchedule(kind, input?.schedule || {}),
    assign: await cleanAssign(schoolId, input?.assign || {}),
    completion: input?.completion === "anyone" ? "anyone" : (input?.completion === "each" ? "each" : (kind === "onboarding" ? "anyone" : "each")),
  };
}

async function createChecklist(schoolId, input, actor) {
  const clean = await cleanChecklist(schoolId, input);
  const ref = checklists().doc();
  const at = nowISO();
  const doc = {
    schoolId, ...clean, status: "active",
    createdAt: at, createdBy: actor.id, updatedAt: at, updatedBy: actor.id, updatedByName: actor.name,
  };
  await ref.set(doc);
  forget(schoolId);
  return shapeChecklist(ref.id, doc);
}

/** The kind cannot change: runs already made would no longer match it. */
async function updateChecklist(schoolId, id, input, actor) {
  const before = await requireChecklist(schoolId, id);
  if (before.status !== "active") throw new ChecklistError("This checklist is archived.", 409, "ARCHIVED");
  const clean = await cleanChecklist(schoolId, input, before.kind);
  await checklists().doc(id).set({ ...clean, updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name }, { merge: true });
  forget(schoolId);
  return requireChecklist(schoolId, id);
}

/** Nothing is deleted: runs keep pointing at it, and history must still read. */
async function archiveChecklist(schoolId, id, actor) {
  await requireChecklist(schoolId, id);
  await checklists().doc(id).set({ status: "archived", updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name }, { merge: true });
  forget(schoolId);
  return { ok: true, id };
}

// ── Staff ────────────────────────────────────────────────────────────

/** Active staff logins of a school (originals, not Google mirrors). */
async function staffOf(schoolId) {
  const snap = await db.collection("users").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ ...d.data(), userId: d.id }))
    .filter(u => !u.aliasOf && u.role && !NOT_STAFF.has(u.role) && (u.status || "active") === "active")
    .map(u => ({ userId: u.userId, name: u.name || u.email || "Staff", role: u.role, roleId: u.roleId || "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function assigneesOf(checklist, staff) {
  const roles = new Set(checklist.assign.roles || []);
  const named = new Set(checklist.assign.userIds || []);
  return staff.filter(u => named.has(u.userId) || roles.has(u.role) || (u.roleId && roles.has(u.roleId)));
}

// ── Runs ─────────────────────────────────────────────────────────────

/** The period a checklist owes a run for on `date`, or null. */
function periodFor(c, date) {
  const s = c.schedule || {};
  if (c.kind === "daily") {
    const day = dayKeyOf(date);
    return day && (s.days || []).includes(day) ? { period: date, dueDate: date } : null;
  }
  if (c.kind === "audit" && s.frequency === "weekly") {
    const mon = weekStart(date);
    return { period: `w${mon}`, dueDate: addDays(mon, DAYS.indexOf(s.weekday)) };
  }
  if (c.kind === "audit") {
    const month = date.slice(0, 7);
    const day = Math.min(Number(s.dayOfMonth) || 1, lastDayOfMonth(month));
    return { period: `m${month}`, dueDate: `${month}-${String(day).padStart(2, "0")}` };
  }
  if (c.kind === "oneoff") return { period: "once", dueDate: s.dueDate };
  return null;   // onboarding: started by hand
}

const runId = (checklistId, period, who) => `${checklistId}__${period}__${who}`;

function newRun({ schoolId, c, period, dueDate, dueTime, people, who, subject = null }) {
  return {
    schoolId, checklistId: c.id, title: c.title, kind: c.kind, period,
    dueDate, dueMonth: dueDate.slice(0, 7), dueTime: dueTime || "", dueAt: dueAtOf(dueDate, dueTime),
    subject, assigneeIds: people.map(p => p.userId), assigneeNames: people.map(p => p.name),
    completion: c.completion, classId: c.assign.classId || "", className: c.assign.className || "",
    items: c.items.map(i => ({ id: i.id, text: i.text, photoRequired: !!i.photoRequired, done: false, doneAt: "", doneBy: "", doneByName: "", note: "", photo: null })),
    doneCount: 0, total: c.items.length, status: "open", completedAt: "", late: false,
    createdAt: nowISO(),
    _who: who,
  };
}

async function createIfMissing(id, doc) {
  const { _who, ...data } = doc;
  try {
    await runs().doc(id).create(data);
    return true;
  } catch (e) {
    if (e && (e.code === 6 || /ALREADY_EXISTS/.test(e.message || ""))) return false;
    throw e;
  }
}

/**
 * Make the runs owed on `date` by every active scheduled checklist of the
 * school. Runs already there are left alone. A checklist created after a
 * period's due date owes nothing for that period.
 */
/**
 * A period is owed only if it falls due after the checklist was created:
 * a 9:00 list made at 16:00 starts tomorrow, not overdue today. One-offs are
 * exempt (their date is picked on purpose). An unreadable createdAt falls
 * back to comparing dates.
 */
function owedSince(c, p) {
  const created = Date.parse(c.createdAt);
  if (Number.isNaN(created)) return p.dueDate >= String(c.createdAt).slice(0, 10);
  return Date.parse(dueAtOf(p.dueDate, c.schedule?.dueTime)) > created;
}

const ensured = new Map();   // `${schoolId}|${date}` → time, so a busy page is not a write storm
const ENSURE_EVERY_MS = 60 * 1000;
function forget(schoolId) {
  for (const k of ensured.keys()) if (k.startsWith(`${schoolId}|`)) ensured.delete(k);
}

async function ensureRuns(schoolId, date = schoolToday(), { force = false } = {}) {
  const key = `${schoolId}|${date}`;
  if (!force && Date.now() - (ensured.get(key) || 0) < ENSURE_EVERY_MS) return 0;
  ensured.set(key, Date.now());
  const [list, staff] = await Promise.all([listChecklists(schoolId), staffOf(schoolId)]);
  let made = 0;
  for (const c of list) {
    const p = periodFor(c, date);
    if (!p || !isRealDate(p.dueDate)) continue;
    if (c.kind !== "oneoff" && !owedSince(c, p)) continue;
    const people = assigneesOf(c, staff);
    if (!people.length) continue;
    const groups = c.completion === "anyone" ? [{ who: "all", people }] : people.map(u => ({ who: u.userId, people: [u] }));
    for (const g of groups) {
      const id = runId(c.id, p.period, g.who);
      const exists = await runs().doc(id).get();
      if (exists.exists) continue;
      if (await createIfMissing(id, newRun({ schoolId, c, period: p.period, dueDate: p.dueDate, dueTime: c.schedule.dueTime, people: g.people, who: g.who }))) made += 1;
    }
  }
  return made;
}

/** Start an onboarding run for a new hire (a login, or just a name). */
async function startOnboarding(schoolId, checklistId, input, actor) {
  const c = await requireChecklist(schoolId, checklistId);
  if (c.kind !== "onboarding") throw new ChecklistError("Only onboarding checklists are started per person.", 400, "BAD_KIND");
  if (c.status !== "active") throw new ChecklistError("This checklist is archived.", 409, "ARCHIVED");
  const dueDate = text(input?.dueDate, 10);
  if (!isRealDate(dueDate)) throw new ChecklistError("Pick the date it should be finished by.", 400, "BAD_DATE");
  const staff = await staffOf(schoolId);
  let subject;
  if (input?.subjectUserId) {
    const u = staff.find(s => s.userId === input.subjectUserId);
    if (!u) throw new ChecklistError("That person is not active staff here.", 400, "BAD_SUBJECT");
    subject = { userId: u.userId, name: u.name };
  } else {
    const name = text(input?.subjectName, 80);
    if (!name) throw new ChecklistError("Say who is joining.", 400, "NO_SUBJECT");
    subject = { userId: "", name };
  }
  const people = assigneesOf(c, staff);
  if (!people.length) throw new ChecklistError("Nobody active is assigned to this checklist.", 400, "NO_ASSIGNEE");
  const period = `ob${newId()}`;
  const groups = c.completion === "anyone" ? [{ who: "all", people }] : people.map(u => ({ who: u.userId, people: [u] }));
  const ids = [];
  for (const g of groups) {
    const id = runId(c.id, period, g.who);
    await createIfMissing(id, newRun({ schoolId, c, period, dueDate, dueTime: c.schedule.dueTime || "", people: g.people, who: g.who, subject }));
    ids.push(id);
  }
  return { ok: true, runIds: ids, startedBy: actor.name };
}

/** One run as the API shows it, with its state at `now`. */
function shapeRun(id, d, now = new Date()) {
  const state = stateOf(d, now);
  return {
    id, checklistId: d.checklistId, title: d.title || "", kind: d.kind || "", period: d.period || "",
    dueDate: d.dueDate || "", dueTime: d.dueTime || "", dueAt: d.dueAt || "",
    subject: d.subject || null, assigneeIds: d.assigneeIds || [], assigneeNames: d.assigneeNames || [],
    completion: d.completion || "each", classId: d.classId || "", className: d.className || "",
    items: (d.items || []).map(i => ({
      id: i.id, text: i.text, photoRequired: !!i.photoRequired, done: !!i.done, doneAt: i.doneAt || "",
      doneBy: i.doneBy || "", doneByName: i.doneByName || "", note: i.note || "",
      photo: i.photo ? { contentType: i.photo.contentType, size: i.photo.size } : null,
    })),
    doneCount: d.doneCount || 0, total: d.total || (d.items || []).length,
    status: d.status || "open", state, late: !!d.late, completedAt: d.completedAt || "",
    locked: isLocked(d, now),
  };
}

const isLocked = (d, now = new Date()) => d.status !== "done" && schoolToday(now) > addDays(d.dueDate, LOCK_AFTER_DAYS);

/** done | late | open | overdue | missed */
function stateOf(d, now = new Date()) {
  if (d.status === "done") return d.late ? "late" : "done";
  if (isLocked(d, now)) return "missed";
  return now.toISOString() > d.dueAt ? "overdue" : "open";
}

async function requireRun(schoolId, id) {
  if (!id || typeof id !== "string") throw new ChecklistError("That checklist was not found.", 404, "NOT_FOUND");
  const doc = await runs().doc(id).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new ChecklistError("That checklist was not found.", 404, "NOT_FOUND");
  return { id: doc.id, data: doc.data() };
}

/** Runs of a school whose due date falls in [from, to]. */
async function runsBetween(schoolId, from, to) {
  const months = monthsBetween(from, to);
  const snaps = await Promise.all(months.map(m => runs().where("schoolId", "==", schoolId).where("dueMonth", "==", m).get()));
  return snaps.flatMap(s => s.docs.map(d => ({ id: d.id, data: d.data() })))
    .filter(r => r.data.dueDate >= from && r.data.dueDate <= to);
}

const byDue = (a, b) => String(a.dueAt).localeCompare(String(b.dueAt)) || a.title.localeCompare(b.title);

/**
 * One person's list: runs due today, this week's and month's audits not done
 * yet, and anything still open from the last LOCK_AFTER_DAYS. Done runs from
 * before today drop off.
 */
async function myRuns(schoolId, userId, now = new Date()) {
  const today = schoolToday(now);
  await ensureRuns(schoolId, today);
  const from = addDays(today, -LOCK_AFTER_DAYS - 31);
  const months = monthsBetween(from, addDays(today, 62));
  const snaps = await Promise.all(months.map(m => runs().where("assigneeIds", "array-contains", userId).where("dueMonth", "==", m).get()));
  const all = snaps.flatMap(s => s.docs.map(d => ({ id: d.id, data: d.data() })))
    .filter(r => r.data.schoolId === schoolId)
    .map(r => shapeRun(r.id, r.data, now));
  const visible = all.filter(r => {
    if (r.state === "missed") return false;
    if (r.status === "done") return r.completedAt && schoolToday(new Date(r.completedAt)) === today;
    if (r.kind === "daily") return r.dueDate <= today;
    return true;   // audits, onboarding, one-offs stay until done
  });
  return visible.sort((a, b) => (a.status === "done") - (b.status === "done") || byDue(a, b));
}

function mayTick(run, actor, isManager) {
  return isManager || (run.assigneeIds || []).includes(actor.id);
}

/** Tick or untick one item, with an optional note. */
async function setItem(schoolId, runIdIn, itemId, input, actor, { isManager = false } = {}) {
  const ref = runs().doc(String(runIdIn || ""));
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw new ChecklistError("That checklist was not found.", 404, "NOT_FOUND");
    const d = snap.data();
    if (!mayTick(d, actor, isManager)) throw new ChecklistError("This checklist is not assigned to you.", 403, "FORBIDDEN");
    if (isLocked(d)) throw new ChecklistError("This checklist was missed and is now closed.", 409, "LOCKED");
    const items = (d.items || []).map(i => ({ ...i }));
    const item = items.find(i => i.id === itemId);
    if (!item) throw new ChecklistError("That item was not found.", 404, "NOT_FOUND");
    const at = nowISO();
    if (input?.note !== undefined) item.note = text(input.note, 200);
    if (input?.done === true && !item.done) {
      if (item.photoRequired && !item.photo) throw new ChecklistError("This item needs a photo before it can be ticked.", 400, "PHOTO_REQUIRED");
      Object.assign(item, { done: true, doneAt: at, doneBy: actor.id, doneByName: actor.name });
    } else if (input?.done === false && item.done) {
      if (item.doneBy !== actor.id && !isManager) throw new ChecklistError("Only the person who ticked it, or a manager, can untick it.", 403, "FORBIDDEN");
      Object.assign(item, { done: false, doneAt: "", doneBy: "", doneByName: "" });
    }
    const doneCount = items.filter(i => i.done).length;
    const allDone = doneCount === items.length;
    const completedAt = allDone ? (d.status === "done" ? d.completedAt : at) : "";
    const update = {
      items, doneCount, status: allDone ? "done" : "open", completedAt,
      late: allDone ? completedAt > d.dueAt : false, updatedAt: at,
    };
    tx.update(ref, update);
    return shapeRun(snap.id, { ...d, ...update });
  });
}

const PHOTO_KINDS = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};

async function savePhoto(schoolId, runIdIn, itemId, { buffer, contentType }, actor, { isManager = false } = {}) {
  const { id, data } = await requireRun(schoolId, runIdIn);
  if (!mayTick(data, actor, isManager)) throw new ChecklistError("This checklist is not assigned to you.", 403, "FORBIDDEN");
  if (isLocked(data)) throw new ChecklistError("This checklist was missed and is now closed.", 409, "LOCKED");
  const item = (data.items || []).find(i => i.id === itemId);
  if (!item) throw new ChecklistError("That item was not found.", 404, "NOT_FOUND");
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new ChecklistError("Choose a photo to upload.", 400, "NO_FILE");
  if (buffer.length > MAX_PHOTO_BYTES) throw new ChecklistError("The photo is too large. The limit is 5 MB.", 413, "TOO_LARGE");
  const ext = PHOTO_KINDS[String(contentType || "").split(";")[0].trim().toLowerCase()];
  if (!ext) throw new ChecklistError("A photo must be JPG, PNG or WebP.", 400, "BAD_TYPE");
  const path = `checklist-photos/${schoolId}/${id}/${itemId}.${ext}`;
  if (item.photo?.path && item.photo.path !== path) await store.remove(item.photo.path).catch(() => {});
  await store.save(path, buffer, `image/${ext === "jpg" ? "jpeg" : ext}`);
  const photo = { path, contentType: `image/${ext === "jpg" ? "jpeg" : ext}`, size: buffer.length, by: actor.id, at: nowISO() };
  const ref = runs().doc(id);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.data();
    const items = (d.items || []).map(i => (i.id === itemId ? { ...i, photo } : i));
    tx.update(ref, { items, updatedAt: nowISO() });
    return shapeRun(id, { ...d, items });
  });
}

/** Anyone who may see the run (an assignee or a manager) may see its photos. */
async function readPhoto(schoolId, runIdIn, itemId, actor, { isManager = false } = {}) {
  const { data } = await requireRun(schoolId, runIdIn);
  if (!mayTick(data, actor, isManager)) throw new ChecklistError("That checklist was not found.", 404, "NOT_FOUND");
  const item = (data.items || []).find(i => i.id === itemId);
  if (!item?.photo?.path) throw new ChecklistError("This item has no photo.", 404, "NO_PHOTO");
  return { contentType: item.photo.contentType, buffer: await store.read(item.photo.path) };
}

async function getRun(schoolId, id, actor, { isManager = false } = {}) {
  const r = await requireRun(schoolId, id);
  if (!mayTick(r.data, actor, isManager)) throw new ChecklistError("That checklist was not found.", 404, "NOT_FOUND");
  return shapeRun(r.id, r.data);
}

// ── Compliance ───────────────────────────────────────────────────────

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const blank = () => ({ total: 0, done: 0, late: 0, open: 0, overdue: 0, missed: 0 });
const count = (acc, state) => { acc.total += 1; acc[state] += 1; return acc; };

/** Today: every run due today plus anything open and overdue but not locked. */
async function today(schoolId, now = new Date()) {
  const date = schoolToday(now);
  await ensureRuns(schoolId, date);
  const list = (await runsBetween(schoolId, addDays(date, -LOCK_AFTER_DAYS - 31), addDays(date, 31)))
    .map(r => shapeRun(r.id, r.data, now))
    .filter(r => r.dueDate === date
      || (r.state === "overdue")
      || (r.status === "open" && r.kind !== "daily" && r.dueDate > date)
      || (r.status === "done" && r.completedAt && schoolToday(new Date(r.completedAt)) === date && r.dueDate !== date && r.kind !== "daily"))
    .sort(byDue);
  const totals = list.reduce((acc, r) => count(acc, r.state), blank());
  return { date, totals, runs: list };
}

/**
 * Completion over a range (≤ MAX_RANGE_DAYS), by checklist and by person.
 * A shared ("anyone") run counts once for its checklist and, for people,
 * goes to whoever ticked its items (or every assignee if none did).
 */
async function compliance(schoolId, { from, to } = {}, now = new Date()) {
  const today = schoolToday(now);
  const end = isRealDate(to) ? to : today;
  const start = isRealDate(from) ? from : addDays(end, -29);
  if (start > end) throw new ChecklistError("The start date is after the end date.", 400, "BAD_RANGE");
  if (addDays(start, MAX_RANGE_DAYS - 1) < end) throw new ChecklistError(`Pick a range of ${MAX_RANGE_DAYS} days or fewer.`, 400, "RANGE_TOO_LONG");
  const list = (await runsBetween(schoolId, start, end)).map(r => shapeRun(r.id, r.data, now));
  const byChecklist = new Map();
  const byPerson = new Map();
  for (const r of list) {
    const c = byChecklist.get(r.checklistId) || { checklistId: r.checklistId, title: r.title, kind: r.kind, ...blank() };
    byChecklist.set(r.checklistId, count(c, r.state));
    const tickers = [...new Set(r.items.filter(i => i.done).map(i => i.doneBy))];
    const people = r.completion === "anyone" && tickers.length
      ? tickers.map(id => ({ id, name: r.items.find(i => i.doneBy === id)?.doneByName || "" }))
      : r.assigneeIds.map((id, i) => ({ id, name: r.assigneeNames[i] || "" }));
    for (const p of people) {
      const row = byPerson.get(p.id) || { userId: p.id, name: p.name, ...blank() };
      if (!row.name && p.name) row.name = p.name;
      byPerson.set(p.id, count(row, r.state));
    }
  }
  const finish = row => ({ ...row, rate: pct(row.done + row.late, row.total - row.open), onTimeRate: pct(row.done, row.total - row.open) });
  return {
    from: start, to: end,
    totals: finish(list.reduce((acc, r) => count(acc, r.state), blank())),
    byChecklist: [...byChecklist.values()].map(finish).sort((a, b) => a.title.localeCompare(b.title)),
    byPerson: [...byPerson.values()].map(finish).sort((a, b) => a.name.localeCompare(b.name)),
    runs: list.sort((a, b) => b.dueAt.localeCompare(a.dueAt) || a.title.localeCompare(b.title)),
  };
}

/** Schools with at least one active checklist, for the scheduler. */
async function schoolsWithChecklists() {
  const snap = await checklists().where("status", "==", "active").get();
  return [...new Set(snap.docs.map(d => d.data().schoolId).filter(Boolean))];
}

/** Open runs whose due time has passed, for the scheduler. */
async function overdueRuns(schoolId, now = new Date()) {
  const date = schoolToday(now);
  const list = await runsBetween(schoolId, addDays(date, -2), date);
  const at = now.toISOString();
  return list.filter(r => r.data.status === "open" && r.data.dueAt < at).map(r => ({ id: r.id, ...r.data }));
}

module.exports = {
  ChecklistError,
  KINDS, DAYS, DAY_LABELS, ASSIGNABLE_ROLES, MAX_ITEMS, LOCK_AFTER_DAYS, MAX_RANGE_DAYS,
  periodFor, weekStart, dayKeyOf, dueAtOf, runId, stateOf,
  listChecklists, requireChecklist, createChecklist, updateChecklist, archiveChecklist,
  staffOf, ensureRuns, startOnboarding,
  myRuns, getRun, setItem, savePhoto, readPhoto,
  today, compliance, overdueRuns, schoolsWithChecklists,
  _forget: forget,
};
