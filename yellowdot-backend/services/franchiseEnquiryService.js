/**
 * franchiseEnquiryService.js — Franchise Management · enquiries and opening a centre
 * ─────────────────────────────────────────────────────────────────────
 *   franchiseOpeningTemplates/{orgId}   the head office's own opening checklist
 *     sections: [{ id, name, points: [{ id, text, daysBefore }] }]
 *
 *   franchiseEnquiries/{id}   a person who wants a franchise
 *     orgId, name, phone, email, city, source, receivedOn, details
 *     stage     enquiry ◀─▶ meeting ◀─▶ agreement ──▶ opening ──▶ live
 *     closed    null | { reason, note, at }   can be reopened where it was
 *     nextDate, nextNote   what to do next, and when
 *     history   [{ at, by, kind, text }]      newest last
 *     opening   null | { date, tasks: [{ id, section, text, daysBefore, dueDate, doneOn, note }] }
 *               A copy of the checklist, so later changes to it do not reach
 *               a centre already being opened. daysBefore is null once a date
 *               was set by hand; such a task stays put when the opening moves.
 *     schoolId  the linked school it became, once live
 *
 * The enquirer is head office's own contact, so names and phone numbers here
 * are its own data. Nothing here is shown to any school or read from one.
 */
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { FranchiseError, nowISO, notFound, notLinked, str, isRealDate, audit: log, schoolNames } = require("./franchiseShared");
const { cleanTemplate, fixedId, newId } = require("./franchiseAuditService");

const EARLY = Object.freeze(["enquiry", "meeting", "agreement"]);
const STAGES = Object.freeze([...EARLY, "opening", "live"]);
const STAGE_NAME = { enquiry: "Enquiry", meeting: "Meeting", agreement: "Agreement", opening: "Opening", live: "Live" };
const SOURCES = Object.freeze(["website", "referral", "social", "event", "walk_in", "phone", "other"]);
const REASONS = Object.freeze(["budget", "location", "no_reply", "not_suitable", "chose_other", "other"]);
const MAX_NOTES = 200;
const MAX_TASKS = 200;
const MAX_DAYS = 730;

const col = () => db.collection("franchiseEnquiries");
const templates = () => db.collection("franchiseOpeningTemplates");
const niceDay = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// ── Opening checklist ────────────────────────────────────────────────────────

const STARTER = [
  ["Agreement and money", [["Franchise agreement signed and copy saved", 120], ["Franchise fee received", 120], ["Owner's business registration and bank account ready", 100]]],
  ["Premises", [["Location visited and approved", 110], ["Rent agreement signed", 100], ["Layout and interior plan approved", 90], ["Interior work finished", 30], ["Signboard put up", 15]]],
  ["Permissions and safety", [["Local permissions and registrations applied for", 90], ["Fire safety equipment installed and checked", 25], ["Cameras and entry control working", 20], ["First-aid box and emergency numbers in place", 10]]],
  ["Furniture and materials", [["Furniture and play equipment ordered", 60], ["Learning materials ordered", 45], ["Everything delivered and set up", 14]]],
  ["People", [["Centre head hired", 60], ["Teachers and helpers hired", 40], ["Staff background checks done", 25], ["Staff training finished", 10]]],
  ["App and admissions", [["School created in KUE BOXS Care and linked to head office", 40], ["Classes, fees and staff logins set up", 30], ["Admissions opened", 45], ["Local marketing started", 45], ["Open day held", 7]]],
];
const STARTER_SECTIONS = STARTER.map(([name, points]) => ({
  id: fixedId(`open/${name}`), name, points: points.map(([text, daysBefore]) => ({ id: fixedId(`open/${name}/${text}`), text, daysBefore })),
}));

const daysOf = v => {
  const n = v === "" || v === null || v === undefined ? 0 : Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_DAYS) throw new FranchiseError(`Days before opening must be a whole number from 0 to ${MAX_DAYS}.`);
  return n;
};

async function getTemplate(org) {
  const snap = await templates().doc(org.orgId).get();
  return snap.exists ? { sections: snap.data().sections, starter: false } : { sections: STARTER_SECTIONS, starter: true };
}

async function saveTemplate(org, input, actor) {
  const sections = cleanTemplate(input, p => ({ daysBefore: daysOf(p?.daysBefore) }));
  await templates().doc(org.orgId).set({ orgId: org.orgId, sections, updatedAt: nowISO(), updatedBy: actor.userId });
  await log("OPENING_CHECKLIST_SAVED", { orgId: org.orgId, actor });
  return { sections, starter: false };
}

/** A job's date for an opening day. Never made late by the planning itself: a day already gone becomes today. */
function dueFor(openOn, daysBefore, today, was = "") {
  const due = addDays(openOn, -daysBefore);
  if (due >= today) return due;
  return was && was < today ? was : today;
}

// ── Reading ──────────────────────────────────────────────────────────────────

function progress(opening, today) {
  if (!opening) return null;
  const left = opening.tasks.filter(t => !t.doneOn);
  return { date: opening.date, total: opening.tasks.length, done: opening.tasks.length - left.length, late: left.filter(t => t.dueDate < today).length };
}

const isActive = d => !d.closed && d.stage !== "live";

function brief(id, d, today) {
  return {
    enquiryId: id, name: d.name, phone: d.phone || "", email: d.email || "", city: d.city || "", source: d.source || "other",
    receivedOn: d.receivedOn || "", stage: d.stage, closed: d.closed ? { reason: d.closed.reason, note: d.closed.note || "" } : null,
    nextDate: d.nextDate || "", nextNote: d.nextNote || "",
    due: isActive(d) && !!d.nextDate && d.nextDate <= today,
    opening: progress(d.opening, today), schoolId: d.schoolId || "",
  };
}

function full(id, d, today = schoolToday()) {
  return {
    ...brief(id, d, today), details: d.details || "",
    history: (d.history || []).map(h => ({ at: h.at, by: h.by || "", kind: h.kind, text: h.text })).reverse(),
    tasks: (d.opening?.tasks || []).map(t => ({
      id: t.id, section: t.section, text: t.text, dueDate: t.dueDate, doneOn: t.doneOn || "", note: t.note || "", late: !t.doneOn && t.dueDate < today,
    })),
  };
}

async function all(orgId) {
  return (await col().where("orgId", "==", orgId).get()).docs.map(d => ({ id: d.id, data: d.data() }));
}

async function list(org, today = schoolToday()) {
  return { enquiries: (await all(org.orgId)).map(e => brief(e.id, e.data, today)).sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || a.name.localeCompare(b.name)) };
}

/** One enquiry, with the linked schools it could become (or the one it became). */
async function get(org, id) {
  const mine = await all(org.orgId);
  const found = mine.find(e => e.id === id);
  if (!found) throw notFound("Enquiry");
  const taken = new Set(mine.filter(e => e.id !== id).map(e => e.data.schoolId).filter(Boolean));
  const ids = [...new Set([...org.schoolIds.filter(s => !taken.has(s)), ...(found.data.schoolId ? [found.data.schoolId] : [])])];
  const names = await schoolNames(ids);
  return {
    enquiry: full(found.id, found.data),
    schools: ids.map(schoolId => ({ schoolId, name: names.get(schoolId).name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ── Changing ─────────────────────────────────────────────────────────────────

const entry = (actor, kind, text) => ({ at: nowISO(), by: actor?.name || actor?.email || "", kind, text });
const closedError = () => new FranchiseError("This enquiry is closed. Reopen it first.", 409, "CLOSED");

/** Change one enquiry inside a transaction. `fn(data)` returns the update and may add a `history` line under `line`. */
async function change(org, id, fn, { whenClosed = false } = {}) {
  const ref = col().doc(String(id || "x"));
  const after = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || d.orgId !== org.orgId) throw notFound("Enquiry");
    if (d.closed && !whenClosed) throw closedError();
    const { line, ...patch } = fn(d);
    const out = { ...patch, updatedAt: nowISO(), ...(line ? { history: [...(d.history || []), line] } : {}) };
    tx.update(ref, out);
    return { ...d, ...out };
  });
  return full(ref.id, after);
}

function cleanPerson(input, today) {
  const data = {
    name: str(input?.name, 100), phone: str(input?.phone, 20), email: str(input?.email, 120).toLowerCase(), city: str(input?.city, 120),
    source: SOURCES.includes(input?.source) ? input.source : "other", receivedOn: str(input?.receivedOn, 10) || today, details: str(input?.details, 2000),
  };
  if (!data.name) throw new FranchiseError("Enter the person's name.");
  if (!data.phone && !data.email) throw new FranchiseError("Enter a phone number or an email.");
  if (data.phone && data.phone.replace(/\D/g, "").length < 7) throw new FranchiseError("That phone number looks too short.");
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw new FranchiseError("That email address does not look right.");
  if (!isRealDate(data.receivedOn) || data.receivedOn > today) throw new FranchiseError("Enter the day they got in touch, today or earlier.");
  return data;
}
const phoneKey = p => String(p || "").replace(/\D/g, "").slice(-10);

async function create(org, input, actor, today = schoolToday()) {
  const data = cleanPerson(input, today);
  if (input?.allowDuplicate !== true) {
    const same = (await all(org.orgId)).find(({ data: d }) => (data.phone && phoneKey(d.phone) === phoneKey(data.phone)) || (data.email && d.email === data.email));
    if (same) throw new FranchiseError(`${same.data.name} is already here with the same phone number or email.`, 409, "DUPLICATE");
  }
  const now = nowISO();
  const doc = {
    ...data, orgId: org.orgId, stage: "enquiry", closed: null, nextDate: "", nextNote: "", opening: null, schoolId: "",
    history: [entry(actor, "added", "Enquiry added")], createdAt: now, createdBy: actor.userId, updatedAt: now,
  };
  const ref = col().doc();
  await ref.set(doc);
  await log("ENQUIRY_ADDED", { orgId: org.orgId, actor, details: { enquiryId: ref.id } });
  return full(ref.id, doc);
}

const update = (org, id, input, _actor, today = schoolToday()) => {
  const data = cleanPerson(input, today);
  return change(org, id, () => data, { whenClosed: true });
};

function addNote(org, id, input, actor) {
  const text = str(input?.text, 500);
  if (!text) throw new FranchiseError("Write the note first.");
  return change(org, id, d => {
    if ((d.history || []).filter(h => h.kind === "note").length >= MAX_NOTES) throw new FranchiseError(`An enquiry can have at most ${MAX_NOTES} notes.`, 400, "TOO_MANY");
    return { line: entry(actor, "note", text) };
  }, { whenClosed: true });
}

/** What to do next. An empty date clears it. */
function setNext(org, id, input, _actor, today = schoolToday()) {
  const nextDate = str(input?.date, 10), nextNote = str(input?.note, 200);
  if (nextDate && (!isRealDate(nextDate) || nextDate < today)) throw new FranchiseError("Pick today or a later day.");
  if (nextDate && !nextNote) throw new FranchiseError("Write what to do next.");
  return change(org, id, () => ({ nextDate, nextNote: nextDate ? nextNote : "" }));
}

/** Moves between the first three stages. From opening it only steps back to agreement, and only while nothing is ticked. */
function setStage(org, id, input, actor) {
  const stage = input?.stage;
  if (!EARLY.includes(stage)) throw new FranchiseError("Pick a stage.");
  return change(org, id, d => {
    if (d.stage === "live") throw new FranchiseError("This centre is live. Undo that first.", 409, "LIVE");
    if (d.stage === "opening" && d.opening?.tasks.some(t => t.doneOn)) {
      throw new FranchiseError("Some opening jobs are already done, so it cannot go back. Close the enquiry if the opening is off.", 409, "OPENING_STARTED");
    }
    if (d.stage === stage) return {};
    return { stage, opening: null, line: entry(actor, "stage", `Moved to ${STAGE_NAME[stage]}`) };
  });
}

/** Start the opening from the checklist, or move the opening day. */
async function setOpening(org, id, input, actor, today = schoolToday()) {
  const date = str(input?.date, 10);
  if (!isRealDate(date) || date < today) throw new FranchiseError("Pick the opening day, today or later.");
  const { sections } = await getTemplate(org);
  const out = await change(org, id, d => {
    if (d.stage === "live") throw new FranchiseError("This centre is already live.", 409, "LIVE");
    if (d.stage === "opening") {
      if (d.opening.date === date) return {};
      const tasks = d.opening.tasks.map(t => (t.doneOn || t.daysBefore === null ? t : { ...t, dueDate: dueFor(date, t.daysBefore, today, t.dueDate) }));
      return { opening: { date, tasks }, line: entry(actor, "stage", `Opening day moved from ${niceDay(d.opening.date)} to ${niceDay(date)}`) };
    }
    if (d.stage !== "agreement") throw new FranchiseError("Move it to Agreement before starting the opening.", 409, "BAD_STAGE");
    const tasks = sections.flatMap(s => s.points.map(p => ({
      id: newId(), section: s.name, text: p.text, daysBefore: p.daysBefore, dueDate: dueFor(date, p.daysBefore, today), doneOn: "", note: "",
    })));
    return { stage: "opening", opening: { date, tasks }, line: entry(actor, "stage", `Opening started, planned for ${niceDay(date)}`) };
  });
  await log("OPENING_DATE_SET", { orgId: org.orgId, actor, details: { enquiryId: id, date } });
  return out;
}

const changeTasks = (org, id, fn) => change(org, id, d => {
  if (!d.opening) throw new FranchiseError("The opening has not started yet.", 409, "BAD_STAGE");
  return { opening: { ...d.opening, tasks: fn(d.opening.tasks) } };
});

function taskDate(v) {
  const dueDate = str(v, 10);
  if (!isRealDate(dueDate)) throw new FranchiseError("Enter the day it is due.");
  return dueDate;
}

function addTask(org, id, input) {
  const text = str(input?.text, 200), dueDate = taskDate(input?.dueDate);
  if (!text) throw new FranchiseError("Write what needs to be done.");
  return changeTasks(org, id, tasks => {
    if (tasks.length >= MAX_TASKS) throw new FranchiseError(`An opening can have at most ${MAX_TASKS} jobs.`, 400, "TOO_MANY");
    return [...tasks, { id: newId(), section: "Added for this centre", text, daysBefore: null, dueDate, doneOn: "", note: "" }];
  });
}

/** Only the fields sent are changed: { done, note, dueDate }. */
function saveTask(org, id, taskId, input = {}, today = schoolToday()) {
  const dueDate = input.dueDate === undefined ? null : taskDate(input.dueDate);
  return changeTasks(org, id, tasks => {
    if (!tasks.some(t => t.id === taskId)) throw notFound("Job");
    return tasks.map(t => (t.id !== taskId ? t : {
      ...t,
      ...(typeof input.done === "boolean" ? { doneOn: input.done ? t.doneOn || today : "" } : {}),
      ...(input.note !== undefined ? { note: str(input.note, 300) } : {}),
      ...(dueDate && dueDate !== t.dueDate ? { dueDate, daysBefore: null } : {}),
    }));
  });
}

const removeTask = (org, id, taskId) => changeTasks(org, id, tasks => {
  if (!tasks.some(t => t.id === taskId)) throw notFound("Job");
  return tasks.filter(t => t.id !== taskId);
});

/** Tie the centre to its school. An empty schoolId undoes a wrong choice. */
async function goLive(org, id, input, actor) {
  const schoolId = str(input?.schoolId, 64);
  if (schoolId) {
    if (!org.schoolIds.includes(schoolId)) throw notLinked();
    if ((await all(org.orgId)).some(e => e.id !== id && e.data.schoolId === schoolId)) throw new FranchiseError("Another enquiry already became that school.", 409, "SCHOOL_IN_USE");
  }
  const names = schoolId ? await schoolNames([schoolId]) : null;
  const out = await change(org, id, d => {
    if (d.stage !== (schoolId ? "opening" : "live")) {
      throw new FranchiseError(schoolId ? "Only a centre that is being opened can go live." : "This centre is not live.", 409, "BAD_STAGE");
    }
    return schoolId
      ? { stage: "live", schoolId, nextDate: "", nextNote: "", line: entry(actor, "stage", `Live as ${names.get(schoolId).name}`) }
      : { stage: "opening", schoolId: "", line: entry(actor, "stage", "Moved back to Opening") };
  });
  await log(schoolId ? "CENTRE_LIVE" : "CENTRE_LIVE_UNDONE", { orgId: org.orgId, schoolId, actor, details: { enquiryId: id } });
  return out;
}

function close(org, id, input, actor) {
  if (!REASONS.includes(input?.reason)) throw new FranchiseError("Pick why it did not go ahead.");
  const closed = { reason: input.reason, note: str(input.note, 300), at: nowISO() };
  return change(org, id, d => {
    if (d.stage === "live") throw new FranchiseError("This centre is live, so it cannot be closed.", 409, "LIVE");
    return { closed, nextDate: "", nextNote: "", line: entry(actor, "stage", "Closed") };
  });
}

const reopen = (org, id, _input, actor) => change(org, id, d => {
  if (!d.closed) throw new FranchiseError("This enquiry is not closed.", 409, "NOT_CLOSED");
  return { closed: null, line: entry(actor, "stage", "Reopened") };
}, { whenClosed: true });

/** For good, notes included. The activity log keeps only its id. */
async function remove(org, id, actor) {
  const ref = col().doc(String(id || "x"));
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().orgId !== org.orgId) throw notFound("Enquiry");
    if (!snap.data().closed) throw new FranchiseError("Close the enquiry before deleting it.", 409, "NOT_CLOSED");
    tx.delete(ref);
  });
  await log("ENQUIRY_DELETED", { orgId: org.orgId, actor, details: { enquiryId: ref.id } });
  return {};
}

// ── For the other head office pages ──────────────────────────────────────────

/** What the overview shows: what is due now, and centres being opened. */
async function summary(orgId, today = schoolToday()) {
  const active = (await all(orgId)).filter(e => isActive(e.data)).map(e => brief(e.id, e.data, today));
  return {
    active: active.length,
    due: active.filter(e => e.due).sort((a, b) => a.nextDate.localeCompare(b.nextDate))
      .map(e => ({ enquiryId: e.enquiryId, name: e.name, nextDate: e.nextDate, nextNote: e.nextNote })),
    opening: active.filter(e => e.stage === "opening").sort((a, b) => a.opening.date.localeCompare(b.opening.date))
      .map(e => ({ enquiryId: e.enquiryId, name: e.name, city: e.city, ...e.opening })),
  };
}

/** Who enquired for each school that went live, to fill in its register entry. */
async function ownersOfOpened(orgId) {
  return new Map((await all(orgId)).filter(e => e.data.stage === "live" && e.data.schoolId)
    .map(({ data: d }) => [d.schoolId, { ownerName: d.name, ownerPhone: d.phone || "", ownerEmail: d.email || "", territory: d.city || "" }]));
}

module.exports = {
  STAGES, SOURCES, REASONS, STARTER_SECTIONS, dueFor,
  getTemplate, saveTemplate, list, get, create, update, addNote, setNext, setStage, setOpening,
  addTask, saveTask, removeTask, goLive, close, reopen, remove, summary, ownersOfOpened,
};
