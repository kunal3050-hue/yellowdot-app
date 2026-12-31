/**
 * hiringService.js — Staff Hiring (openings, applicants, interviews)
 * ─────────────────────────────────────────────────────────────────────
 * An opening is shared as a public link; people apply there, or the office
 * types them in. Each applicant moves through:
 *
 *   new → shortlisted → interview → offered → hired
 *    └──────────┴──────┬─────┴─────────┘
 *                   rejected (reason)  ── reopen ──▶ shortlisted
 *
 * Any open stage may move to any other. "hired" is reached only through
 * hire(), which links the employee just added; "rejected" needs a reason.
 *
 * Collections
 *   jobOpenings/{id}
 *     schoolId, title, designationId, designationName, employmentType,
 *     positions, place, description, requirements, pay, lastDate
 *     ("YYYY-MM-DD" | ""), acceptOnline, status (draft | open | closed),
 *     createdAt/By, updatedAt/By/ByName
 *   jobApplicants/{id}
 *     schoolId, openingId, openingTitle, name, phone, phoneKey, email, city,
 *     qualification, experienceYears, expectedPay, availableFrom, message,
 *     source, referredBy, stage, rejectReason, rejectNote, staffId,
 *     interviews [{ id, date, time, mode, place, interviewerId,
 *     interviewerName, result, feedback }],
 *     cv { path, name, contentType, size } | null, consentAt,
 *     stageChangedAt, createdAt/By/ByName, updatedAt
 *   jobApplicantActivity/{id}
 *     schoolId, applicantId, type, text, fromStage, toStage, at, by, byName
 *
 * The opening's id is its public link: a random Firestore id, and the public
 * read returns only what the advert says. Every staff lookup is
 * school-scoped; another school's record is a 404.
 */

const crypto = require("node:crypto");
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const store = require("./privateFileStore");

const openings   = () => db.collection("jobOpenings");
const applicants = () => db.collection("jobApplicants");
const activity   = () => db.collection("jobApplicantActivity");
const nowISO = () => new Date().toISOString();

const STAGES = [
  { id: "new",         label: "New" },
  { id: "shortlisted", label: "Shortlisted" },
  { id: "interview",   label: "Interview" },
  { id: "offered",     label: "Offered" },
  { id: "hired",       label: "Hired" },
  { id: "rejected",    label: "Not selected" },
];
const OPEN_STAGES = ["new", "shortlisted", "interview", "offered"];
const SOURCES = [
  { id: "online",   label: "Apply link" },
  { id: "walk_in",  label: "Walk-in" },
  { id: "referral", label: "Referral" },
  { id: "job_site", label: "Job site" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "other",    label: "Other" },
];
const REJECT_REASONS = [
  { id: "experience",  label: "Not enough experience" },
  { id: "skills",      label: "Skills do not match" },
  { id: "pay",         label: "Pay expectation" },
  { id: "distance",    label: "Distance or timings" },
  { id: "declined",    label: "Applicant declined" },
  { id: "no_response", label: "No response" },
  { id: "filled",      label: "Position filled" },
  { id: "other",       label: "Other" },
];
const EMPLOYMENT_TYPES = [   // staffService's ids: a hire prefills Add Employee
  { id: "full_time",  label: "Full time" },
  { id: "part_time",  label: "Part time" },
  { id: "contract",   label: "Contract" },
  { id: "intern",     label: "Intern" },
];
const INTERVIEW_MODES = [
  { id: "in_person",  label: "In person" },
  { id: "demo_class", label: "Demo class" },
  { id: "phone",      label: "Phone" },
  { id: "video",      label: "Video call" },
];
const INTERVIEW_RESULTS = [
  { id: "pending", label: "Not held yet" },
  { id: "yes",     label: "Good fit" },
  { id: "maybe",   label: "Unsure" },
  { id: "no",      label: "Not a fit" },
  { id: "no_show", label: "Did not come" },
];
const STATUSES = ["draft", "open", "closed"];
const LOGGED_TYPES = ["note", "call"];
const MAX_CV_BYTES = 3 * 1024 * 1024;
const MAX_INTERVIEWS = 10;
const MAX_ONLINE_PER_DAY = 100;

class HiringError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "HiringError";
    this.status = status;
    this.code = code;
  }
}

// ── Cleaning input ───────────────────────────────────────────────────

const line = (v, max) => (typeof v === "string" || typeof v === "number" ? String(v).trim().replace(/\s+/g, " ").slice(0, max) : "");
const para = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const idsOf = list => list.map(x => x.id);

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function cleanDate(v, label) {
  const s = line(v, 10);
  if (s && !isRealDate(s)) throw new HiringError(`${label} is not a real date.`, 400, "BAD_DATE");
  return s;
}
function oneOf(v, ids, label, fallback) {
  const s = line(v, 40);
  if (!s && fallback !== undefined) return fallback;
  if (!ids.includes(s)) throw new HiringError(`Pick the ${label}.`, 400, "BAD_CHOICE");
  return s;
}
function cleanPhone(v) {
  const phone = line(v, 24).replace(/[\s()-]/g, "");
  if (!phone) throw new HiringError("Give a phone number.", 400, "NO_PHONE");
  if (!/^\+?\d{10,13}$/.test(phone)) throw new HiringError("Give a phone number of 10 to 13 digits.", 400, "BAD_PHONE");
  return phone;
}
const phoneKey = phone => String(phone || "").replace(/\D/g, "").slice(-10);
function cleanEmail(v) {
  const s = line(v, 120).toLowerCase();
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new HiringError("That email address does not look right.", 400, "BAD_EMAIL");
  return s;
}

function cleanDetails(input = {}) {
  const name = line(input.name, 80);
  if (!name) throw new HiringError("Give the applicant's name.", 400, "NO_NAME");
  const phone = cleanPhone(input.phone);
  const years = input.experienceYears === "" || input.experienceYears === undefined || input.experienceYears === null
    ? null : Number(input.experienceYears);
  if (years !== null && (!Number.isFinite(years) || years < 0 || years > 60)) {
    throw new HiringError("Years of experience should be between 0 and 60.", 400, "BAD_YEARS");
  }
  return {
    name, phone, phoneKey: phoneKey(phone), email: cleanEmail(input.email),
    city: line(input.city, 80), qualification: line(input.qualification, 120),
    experienceYears: years, expectedPay: line(input.expectedPay, 60),
    availableFrom: cleanDate(input.availableFrom, "The start date"),
    message: para(input.message, 1500),
  };
}

/** What a file really is, from its first bytes; null when it is not a CV type. */
function sniffCv(buffer) {
  const starts = (...bytes) => bytes.every((b, i) => buffer[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46)) return { ext: "pdf", contentType: "application/pdf" };
  if (starts(0xff, 0xd8, 0xff)) return { ext: "jpg", contentType: "image/jpeg" };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { ext: "png", contentType: "image/png" };
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return { ext: "doc", contentType: "application/msword" };
  if (starts(0x50, 0x4b, 0x03, 0x04) && buffer.includes("word/")) {
    return { ext: "docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  }
  return null;
}

function checkCv(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new HiringError("The file is empty.", 400, "NO_FILE");
  if (buffer.length > MAX_CV_BYTES) throw new HiringError("The CV is too large. The limit is 3 MB.", 413, "TOO_LARGE");
  const kind = sniffCv(buffer);
  if (!kind) throw new HiringError("The CV should be a PDF, Word, JPG or PNG file.", 400, "BAD_FILE");
  return kind;
}

/** { name, data: base64 } from the public form, or null when no CV came. */
function decodeCv(cv) {
  if (!cv || typeof cv.data !== "string" || !cv.data) return null;
  const buffer = Buffer.from(cv.data.replace(/^data:[^,]*,/, ""), "base64");
  return { buffer, kind: checkCv(buffer) };
}

async function writeCv(schoolId, applicantId, { buffer, kind }) {
  const path = `job-cvs/${schoolId}/${applicantId}/${crypto.randomBytes(6).toString("hex")}.${kind.ext}`;
  await store.save(path, buffer, kind.contentType);
  return { path, ext: kind.ext, contentType: kind.contentType, size: buffer.length };
}

// ── Openings ─────────────────────────────────────────────────────────

function shapeOpening(id, d) {
  return {
    id, title: d.title || "", designationId: d.designationId || "", designationName: d.designationName || "",
    employmentType: d.employmentType || "full_time", positions: d.positions || 1, place: d.place || "",
    description: d.description || "", requirements: d.requirements || "", pay: d.pay || "",
    lastDate: d.lastDate || "", acceptOnline: d.acceptOnline !== false,
    status: STATUSES.includes(d.status) ? d.status : "draft",
    createdAt: d.createdAt || "", updatedAt: d.updatedAt || "", updatedByName: d.updatedByName || "",
  };
}

const takesOnline = (o, today = schoolToday()) =>
  o.status === "open" && o.acceptOnline && (!o.lastDate || o.lastDate >= today);

async function cleanOpening(schoolId, input = {}) {
  const title = line(input.title, 80);
  if (!title) throw new HiringError("Give the job a title.", 400, "NO_TITLE");
  const positions = Number(input.positions || 1);
  if (!Number.isInteger(positions) || positions < 1 || positions > 50) {
    throw new HiringError("The number of people should be between 1 and 50.", 400, "BAD_POSITIONS");
  }
  let designationId = "", designationName = "";
  if (input.designationId) {
    const doc = await db.collection("designations").doc(String(input.designationId)).get();
    if (!doc.exists || doc.data().schoolId !== schoolId) throw new HiringError("That designation was not found.", 404, "NOT_FOUND");
    designationId = doc.id;
    designationName = doc.data().name || "";
  }
  return {
    title, positions, designationId, designationName,
    employmentType: oneOf(input.employmentType, idsOf(EMPLOYMENT_TYPES), "job type", "full_time"),
    place: line(input.place, 120), description: para(input.description, 4000),
    requirements: para(input.requirements, 3000), pay: line(input.pay, 80),
    lastDate: cleanDate(input.lastDate, "The last date"),
    acceptOnline: input.acceptOnline !== false,
    status: oneOf(input.status, STATUSES, "status", "draft"),
  };
}

async function requireOpening(schoolId, id) {
  const doc = await openings().doc(String(id || "-")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new HiringError("That opening was not found.", 404, "NOT_FOUND");
  return shapeOpening(doc.id, doc.data());
}

async function listOpenings(schoolId) {
  const [snap, people] = await Promise.all([openings().where("schoolId", "==", schoolId).get(), allApplicants(schoolId)]);
  const order = { open: 0, draft: 1, closed: 2 };
  return snap.docs.map(d => {
    const o = shapeOpening(d.id, d.data());
    const mine = people.filter(a => a.openingId === o.id);
    return {
      ...o, takesOnline: takesOnline(o),
      counts: {
        total: mine.length,
        fresh: mine.filter(a => a.stage === "new").length,
        active: mine.filter(a => OPEN_STAGES.includes(a.stage)).length,
        hired: mine.filter(a => a.stage === "hired").length,
      },
    };
  }).sort((a, b) => order[a.status] - order[b.status] || b.createdAt.localeCompare(a.createdAt));
}

async function createOpening(schoolId, input, actor) {
  const clean = await cleanOpening(schoolId, input);
  const ref = openings().doc();
  const at = nowISO();
  const doc = { schoolId, ...clean, createdAt: at, createdBy: actor.id, updatedAt: at, updatedBy: actor.id, updatedByName: actor.name };
  await ref.set(doc);
  return shapeOpening(ref.id, doc);
}

async function updateOpening(schoolId, id, input, actor) {
  const before = await requireOpening(schoolId, id);
  const clean = await cleanOpening(schoolId, { ...before, ...input });
  await openings().doc(id).set({ ...clean, updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name }, { merge: true });
  if (clean.title !== before.title) {
    const mine = (await allApplicants(schoolId)).filter(a => a.openingId === id);
    await Promise.all(mine.map(a => applicants().doc(a.id).update({ openingTitle: clean.title })));
  }
  return requireOpening(schoolId, id);
}

/** Only an opening nobody applied to; one with applicants is closed instead. */
async function deleteOpening(schoolId, id) {
  await requireOpening(schoolId, id);
  if ((await allApplicants(schoolId)).some(a => a.openingId === id)) {
    throw new HiringError("People have applied for this job. Close it instead.", 409, "HAS_APPLICANTS");
  }
  await openings().doc(id).delete();
  return { ok: true, id };
}

// ── The public page ──────────────────────────────────────────────────

const gone = () => new HiringError("This job is no longer taking applications.", 404, "NOT_OPEN");

/** The opening behind a public link, with its school; throws unless it takes applications. */
async function publicOpening(id) {
  const key = String(id || "");
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(key)) throw gone();
  const doc = await openings().doc(key).get();
  if (!doc.exists) throw gone();
  const o = shapeOpening(doc.id, doc.data());
  if (!takesOnline(o)) throw gone();
  return { schoolId: doc.data().schoolId, opening: o };
}

/** Only what the advert says. */
const advert = (o, schoolName) => ({
  id: o.id, title: o.title, schoolName, place: o.place, pay: o.pay, positions: o.positions, lastDate: o.lastDate,
  employmentType: EMPLOYMENT_TYPES.find(t => t.id === o.employmentType)?.label || "",
  description: o.description, requirements: o.requirements,
});

async function applyOnline(schoolId, opening, input = {}) {
  const details = cleanDetails(input);
  if (input.consent !== true) {
    throw new HiringError("Please agree to the school keeping your details for this application.", 400, "NO_CONSENT");
  }
  const cv = decodeCv(input.cv);
  const today = schoolToday();
  const mine = await applicants().where("openingId", "==", opening.id).get();
  const todays = mine.docs.filter(d => d.data().source === "online" && schoolToday(new Date(d.data().createdAt)) === today);
  if (todays.length >= MAX_ONLINE_PER_DAY) {
    throw new HiringError("This job has had many applications today. Please try again tomorrow.", 429, "BUSY");
  }
  return addApplicant(schoolId, opening, { ...details, source: "online", referredBy: "", consentAt: nowISO() }, cv,
    { id: "online", name: "Apply link" });
}

// ── Applicants ───────────────────────────────────────────────────────

function shapeApplicant(id, d) {
  return {
    id, openingId: d.openingId || "", openingTitle: d.openingTitle || "",
    name: d.name || "", phone: d.phone || "", phoneKey: d.phoneKey || "", email: d.email || "", city: d.city || "",
    qualification: d.qualification || "", experienceYears: d.experienceYears ?? null, expectedPay: d.expectedPay || "",
    availableFrom: d.availableFrom || "", message: d.message || "", source: d.source || "other", referredBy: d.referredBy || "",
    stage: d.stage || "new", rejectReason: d.rejectReason || "", rejectNote: d.rejectNote || "", staffId: d.staffId || "",
    interviews: (d.interviews || []).slice().sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)),
    cv: d.cv ? { ext: d.cv.ext, contentType: d.cv.contentType, size: d.cv.size } : null,
    stageChangedAt: d.stageChangedAt || d.createdAt || "", createdAt: d.createdAt || "", createdByName: d.createdByName || "",
  };
}

async function allApplicants(schoolId) {
  const snap = await applicants().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => shapeApplicant(d.id, d.data()));
}

async function requireApplicant(schoolId, id) {
  const doc = await applicants().doc(String(id || "-")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new HiringError("That applicant was not found.", 404, "NOT_FOUND");
  return { raw: doc.data(), a: shapeApplicant(doc.id, doc.data()) };
}

async function listApplicants(schoolId, { openingId = "", stage = "", q = "" } = {}) {
  const words = line(q, 60).toLowerCase();
  const digits = words.replace(/\D/g, "");
  return (await allApplicants(schoolId)).filter(a => {
    if (openingId && a.openingId !== openingId) return false;
    if (stage === "open" ? !OPEN_STAGES.includes(a.stage) : stage && a.stage !== stage) return false;
    if (!words) return true;
    return `${a.name} ${a.email} ${a.city} ${a.qualification}`.toLowerCase().includes(words)
      || (digits.length >= 3 && a.phoneKey.includes(digits));
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const log = (schoolId, applicantId, entry, actor) => activity().add({
  schoolId, applicantId, type: entry.type, text: entry.text || "", fromStage: entry.fromStage || "", toStage: entry.toStage || "",
  at: nowISO(), by: actor.id, byName: actor.name,
});

async function addApplicant(schoolId, opening, details, cv, actor) {
  const ref = applicants().doc();
  const at = nowISO();
  const file = cv ? await writeCv(schoolId, ref.id, cv) : null;
  const doc = {
    schoolId, openingId: opening.id, openingTitle: opening.title, ...details,
    stage: "new", rejectReason: "", rejectNote: "", staffId: "", interviews: [], cv: file,
    stageChangedAt: at, createdAt: at, createdBy: actor.id, createdByName: actor.name, updatedAt: at,
  };
  await ref.set(doc);
  await log(schoolId, ref.id, { type: "created" }, actor);
  return shapeApplicant(ref.id, doc);
}

/** Typed in by the office. */
async function createApplicant(schoolId, input, actor) {
  const opening = await requireOpening(schoolId, input?.openingId);
  return addApplicant(schoolId, opening, {
    ...cleanDetails(input), source: oneOf(input.source, idsOf(SOURCES), "source", "walk_in"),
    referredBy: line(input.referredBy, 80), consentAt: "",
  }, null, actor);
}

async function getApplicant(schoolId, id) {
  const { a } = await requireApplicant(schoolId, id);
  const [log, everyone] = await Promise.all([activity().where("applicantId", "==", a.id).get(), allApplicants(schoolId)]);
  return {
    applicant: a,
    activity: log.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => x.schoolId === schoolId)
      .sort((x, y) => y.at.localeCompare(x.at))
      .map(({ id: aid, type, text, fromStage, toStage, at, byName }) => ({ id: aid, type, text, fromStage, toStage, at, byName })),
    others: everyone.filter(o => o.id !== a.id && a.phoneKey && o.phoneKey === a.phoneKey)
      .map(o => ({ id: o.id, name: o.name, openingTitle: o.openingTitle, stage: o.stage, createdAt: o.createdAt })),
  };
}

async function updateApplicant(schoolId, id, input, actor) {
  const { a } = await requireApplicant(schoolId, id);
  const patch = cleanDetails({ ...a, ...input });
  if (input.source !== undefined && a.source !== "online") patch.source = oneOf(input.source, idsOf(SOURCES), "source");
  if (input.referredBy !== undefined) patch.referredBy = line(input.referredBy, 80);
  if (input.openingId && input.openingId !== a.openingId) {
    const o = await requireOpening(schoolId, input.openingId);
    patch.openingId = o.id;
    patch.openingTitle = o.title;
    await log(schoolId, id, { type: "note", text: `Moved from ${a.openingTitle} to ${o.title}.` }, actor);
  }
  await applicants().doc(id).update({ ...patch, updatedAt: nowISO() });
  return (await requireApplicant(schoolId, id)).a;
}

async function setStage(schoolId, a, toStage, extra, actor, text = "") {
  const at = nowISO();
  await applicants().doc(a.id).update({ stage: toStage, stageChangedAt: at, updatedAt: at, ...extra });
  await log(schoolId, a.id, { type: "stage", fromStage: a.stage, toStage, text }, actor);
  return (await requireApplicant(schoolId, a.id)).a;
}

/** Between open stages, or to "rejected" with a reason. */
async function moveStage(schoolId, id, input = {}, actor) {
  const { a } = await requireApplicant(schoolId, id);
  if (a.stage === "hired") throw new HiringError("This person has already been hired.", 409, "HIRED");
  if (input.stage === "rejected") {
    const reason = oneOf(input.reason, idsOf(REJECT_REASONS), "reason");
    const note = line(input.note, 300);
    return setStage(schoolId, a, "rejected", { rejectReason: reason, rejectNote: note }, actor, note);
  }
  if (!OPEN_STAGES.includes(input.stage)) throw new HiringError("That stage cannot be picked.", 400, "BAD_STAGE");
  if (a.stage === input.stage) return a;
  return setStage(schoolId, a, input.stage, { rejectReason: "", rejectNote: "" }, actor);
}

/** The employee was just added (Add Employee, prefilled): link them. */
async function hire(schoolId, id, input = {}, actor) {
  const { a } = await requireApplicant(schoolId, id);
  if (a.stage === "hired") throw new HiringError("This person has already been hired.", 409, "HIRED");
  const doc = await db.collection("staff").doc(String(input.staffId || "-")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId || doc.data().deletedAt) {
    throw new HiringError("That employee was not found.", 404, "NOT_FOUND");
  }
  return setStage(schoolId, a, "hired", { staffId: doc.id, rejectReason: "", rejectNote: "" }, actor);
}

async function addActivity(schoolId, id, input = {}, actor) {
  await requireApplicant(schoolId, id);
  const text = para(input.text, 2000);
  if (!text) throw new HiringError("Write what happened.", 400, "NO_TEXT");
  await log(schoolId, id, { type: oneOf(input.type, LOGGED_TYPES, "type", "note"), text }, actor);
  return getApplicant(schoolId, id);
}

/** Everything about them goes, the CV first: a failure leaves the record to retry. */
async function deleteApplicant(schoolId, id) {
  const { raw } = await requireApplicant(schoolId, id);
  if (raw.cv?.path) await store.remove(raw.cv.path);
  const entries = await activity().where("applicantId", "==", id).get();
  await Promise.all(entries.docs.map(d => activity().doc(d.id).delete()));
  await applicants().doc(id).delete();
  return { ok: true, id };
}

// ── CV ───────────────────────────────────────────────────────────────

async function saveCv(schoolId, id, buffer) {
  const { raw } = await requireApplicant(schoolId, id);
  const kind = checkCv(buffer);
  const cv = await writeCv(schoolId, id, { buffer, kind });
  await applicants().doc(id).update({ cv, updatedAt: nowISO() });
  if (raw.cv?.path) await store.remove(raw.cv.path).catch(e => console.error("[hiring] old CV not removed:", e.message));
  return (await requireApplicant(schoolId, id)).a;
}

async function readCv(schoolId, id) {
  const { raw } = await requireApplicant(schoolId, id);
  if (!raw.cv?.path) throw new HiringError("There is no CV for this applicant.", 404, "NOT_FOUND");
  const safe = (raw.name || "applicant").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "applicant";
  return { buffer: await store.read(raw.cv.path), contentType: raw.cv.contentType, filename: `CV-${safe}.${raw.cv.ext || "pdf"}` };
}

// ── Interviews ───────────────────────────────────────────────────────

/** Active staff logins of the school: who can be asked to interview. */
async function interviewers(schoolId) {
  return (await require("./staffChecklistService").staffOf(schoolId)).map(({ userId, name, role }) => ({ userId, name, role }));
}

async function cleanInterview(schoolId, input) {
  const date = cleanDate(input.date, "The interview date");
  if (!date) throw new HiringError("Pick the interview date.", 400, "NO_DATE");
  const time = line(input.time, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HiringError("Set the interview time.", 400, "BAD_TIME");
  let interviewerId = "", interviewerName = "";
  if (input.interviewerId) {
    const who = (await interviewers(schoolId)).find(u => u.userId === input.interviewerId);
    if (!who) throw new HiringError("The interviewer is not active staff here.", 400, "BAD_INTERVIEWER");
    interviewerId = who.userId;
    interviewerName = who.name;
  }
  return {
    date, time, interviewerId, interviewerName,
    mode: oneOf(input.mode, idsOf(INTERVIEW_MODES), "kind of interview", "in_person"),
    place: line(input.place, 160),
    result: oneOf(input.result, idsOf(INTERVIEW_RESULTS), "result", "pending"),
    feedback: para(input.feedback, 1500),
  };
}

/**
 * Add an interview, or change one (its result and feedback included). Returns
 * the applicant, the interview, and `tell`: whether the interviewer needs to
 * hear (a new one, or its date, time or interviewer changed).
 */
async function saveInterview(schoolId, id, interviewId, input = {}, actor) {
  const { a } = await requireApplicant(schoolId, id);
  if (!OPEN_STAGES.includes(a.stage)) throw new HiringError("This applicant is closed. Reopen them first.", 409, "CLOSED");
  const before = interviewId ? a.interviews.find(i => i.id === interviewId) : null;
  if (interviewId && !before) throw new HiringError("That interview was not found.", 404, "NOT_FOUND");
  if (!before && a.interviews.length >= MAX_INTERVIEWS) throw new HiringError("There are already 10 interviews.", 400, "TOO_MANY");
  const clean = await cleanInterview(schoolId, { ...before, ...input });
  const interview = { id: before?.id || crypto.randomBytes(5).toString("hex"), ...clean };
  const list = before ? a.interviews.map(i => (i.id === before.id ? interview : i)) : [...a.interviews, interview];
  await applicants().doc(id).update({ interviews: list, updatedAt: nowISO() });
  const decided = before && before.result !== interview.result && interview.result !== "pending";
  if (!before) await log(schoolId, id, { type: "interview", text: `Interview set for ${interview.date} at ${interview.time}.` }, actor);
  else if (decided) {
    const label = INTERVIEW_RESULTS.find(r => r.id === interview.result).label;
    await log(schoolId, id, { type: "interview", text: [`Interview: ${label}.`, interview.feedback].filter(Boolean).join(" ") }, actor);
  }
  const fresh = (await requireApplicant(schoolId, id)).a;
  const applicant = !before && ["new", "shortlisted"].includes(a.stage) ? await setStage(schoolId, fresh, "interview", {}, actor) : fresh;
  const moved = !before || ["date", "time", "interviewerId"].some(k => before[k] !== interview[k]);
  return { applicant, interview, tell: moved && interview.result === "pending" && !!interview.interviewerId };
}

async function removeInterview(schoolId, id, interviewId, actor) {
  const { a } = await requireApplicant(schoolId, id);
  const hit = a.interviews.find(i => i.id === interviewId);
  if (!hit) throw new HiringError("That interview was not found.", 404, "NOT_FOUND");
  await applicants().doc(id).update({ interviews: a.interviews.filter(i => i.id !== interviewId), updatedAt: nowISO() });
  await log(schoolId, id, { type: "interview", text: `Interview on ${hit.date} cancelled.` }, actor);
  return (await requireApplicant(schoolId, id)).a;
}

/** Interviews still to be held, for open applicants, from `from` onwards. */
async function upcomingInterviews(schoolId, from = schoolToday(), to = "9999-12-31") {
  return (await allApplicants(schoolId))
    .filter(a => OPEN_STAGES.includes(a.stage))
    .flatMap(a => a.interviews.filter(i => i.result === "pending" && i.date >= from && i.date <= to)
      .map(i => ({ ...i, applicantId: a.id, applicantName: a.name, openingTitle: a.openingTitle })))
    .sort((x, y) => `${x.date} ${x.time}`.localeCompare(`${y.date} ${y.time}`));
}

module.exports = {
  STAGES, OPEN_STAGES, SOURCES, REJECT_REASONS, EMPLOYMENT_TYPES, INTERVIEW_MODES, INTERVIEW_RESULTS,
  MAX_CV_BYTES, MAX_ONLINE_PER_DAY, HiringError, sniffCv,
  listOpenings, createOpening, updateOpening, deleteOpening, publicOpening, advert, applyOnline,
  listApplicants, createApplicant, getApplicant, updateApplicant, moveStage, hire, addActivity, deleteApplicant,
  saveCv, readCv, interviewers, saveInterview, removeInterview, upcomingInterviews,
};
