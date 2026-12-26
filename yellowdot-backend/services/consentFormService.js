/**
 * consentFormService.js — Digital Forms & Consent
 * ─────────────────────────────────────────────────────────────────────
 * Replaces the paper slips that go home for trips, photos and medical care.
 * The school writes a form (usually from a template), chooses which classes it
 * is for and publishes it; each child's parent agrees or declines on the
 * phone, answers any extra questions, types their name and draws a signature.
 * The school sees, class by class, who has agreed, who has declined and who
 * has not answered, and can remind those who have not.
 *
 * A form moves:
 *
 *   draft ──publish──▶ published ──close──▶ closed
 *                          ▲                  │
 *                          └─────reopen───────┘
 *
 * A draft can be changed freely or deleted. Once published, its wording and
 * questions are frozen — every signature must refer to the text the parent
 * actually read — and only the due date can change. Published forms are never
 * deleted; closing one stops new answers.
 *
 * One answer per child per form. While the form is open the parent may change
 * it (e.g. withdraw photo consent); the earlier answers are kept in `history`.
 *
 * Who a form is for is worked out when it is read, from the school's active
 * children (all, or those in the chosen classes), so a child admitted after
 * publishing is asked too.
 *
 * Collections
 *   consentForms/{id}
 *     schoolId, centerId, status, category, templateId, title, description,
 *     questions: [{ id, type: "yes_no"|"text"|"choice", label, required, options[] }],
 *     allowDecline, requireSignature,
 *     appliesTo: "all"|"selected", classIds[], classNames[],
 *     dueDate ("YYYY-MM-DD" or ""),
 *     createdAt/By/ByName, updatedAt/By, publishedAt/By/ByName,
 *     closedAt/By/ByName, lastRemindedAt, lastRemindedByName
 *   consentResponses/{formId}__{studentId}
 *     formId, schoolId, studentId, studentName, classId, className,
 *     decision: "agreed"|"declined", answers: { [questionId]: value },
 *     signedName, hasSignature, parentUserId, parentName, signedAt,
 *     history: [{ decision, answers, signedName, parentName, signedAt }]
 *     signedVia: "parent_app"|"paper", recordedBy/ByName (paper only), hasSlipPhoto
 *   consentSignatures/{formId}__{studentId}
 *     image: the drawn signature (a PNG data URL) or, for a paper slip, a
 *     photo of the slip (kind: "slip"); kept apart so lists never carry it
 *   consentRemovals/{auto}
 *     a paper record removed as a mistake: the record, who removed it, when
 *
 * Paper slips: staff record the answer from a slip a parent sent back. It
 * never overwrites an answer the parent gave in the app; the parent is told
 * and can still answer in the app, which then replaces the paper record.
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { photoTooLarge } = require("../utils/photo");

const forms      = () => db.collection("consentForms");
const responses  = () => db.collection("consentResponses");
const signatures = () => db.collection("consentSignatures");
const removals   = () => db.collection("consentRemovals");
const nowISO = () => new Date().toISOString();

const STATUSES    = ["draft", "published", "closed"];
const CATEGORIES  = ["trip", "photo", "medical", "general"];
const QUESTION_TYPES = ["yes_no", "text", "choice"];
const DECISIONS   = ["agreed", "declined"];
const DATE_RE     = /^\d{4}-\d{2}-\d{2}$/;
const MAX_QUESTIONS = 10;
const MAX_OPTIONS   = 8;
const MAX_HISTORY   = 20;
const MAX_SIGNATURE_CHARS = 200_000;      // a drawn PNG is usually 5–30 KB
const REMIND_COOLDOWN_MS  = 60 * 60 * 1000;

class ConsentError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "ConsentError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().replace(/[ \t]+/g, " ").slice(0, max) : "");
/** Keeps line breaks (paragraphs of a consent text), trims each line. */
const longText = (v, max) => (typeof v === "string"
  ? v.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)
  : "");

function isRealDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const responseId = (formId, studentId) => `${formId}__${studentId}`;

// ── Templates ────────────────────────────────────────────────────────

const TEMPLATES = [
  {
    id: "trip",
    category: "trip",
    label: "Trip or outing",
    title: "Consent for a class outing",
    description:
      "Our class is going on an outing.\n\n" +
      "Where: \nDate: \nLeaving at:          Back by: \nTravel: school bus, with class teachers and helpers\n\n" +
      "Children will be supervised by their teachers throughout. Please send your child in school uniform " +
      "with a water bottle and a light snack.\n\n" +
      "I allow my child to go on this outing with the school.",
    allowDecline: true,
    requireSignature: true,
    questions: [
      { type: "text",   label: "A phone number we can reach you on that day", required: true },
      { type: "yes_no", label: "Does your child get travel sickness?", required: true },
      { type: "text",   label: "Anything the teachers should know for the day (allergies, fears, medicines)", required: false },
    ],
  },
  {
    id: "photo",
    category: "photo",
    label: "Photos and videos",
    title: "Photo and video consent",
    description:
      "We take photos and short videos of the children during the day to share their learning with you " +
      "in the parent app.\n\n" +
      "Photos in the app are seen only by the parents of children in them. We never share your child's " +
      "full name with a photo outside the school.\n\n" +
      "I allow the school to take photos and videos of my child and share them with me in the parent app.",
    allowDecline: true,
    requireSignature: true,
    questions: [
      { type: "yes_no", label: "Photos of my child may appear on the school's social media and website", required: true },
      { type: "yes_no", label: "Photos of my child may appear in printed school material (brochures, annual book)", required: true },
      { type: "yes_no", label: "My child may appear in group photos shared with other parents of the class", required: true },
    ],
  },
  {
    id: "medical",
    category: "medical",
    label: "Emergency medical care",
    title: "Emergency medical treatment consent",
    description:
      "If your child is hurt or falls ill at school, we will call you first.\n\n" +
      "If it is an emergency and we cannot reach you or another emergency contact, a member of staff will " +
      "take your child to the nearest hospital and stay with them until you arrive.\n\n" +
      "I allow the school to arrange emergency medical treatment for my child, and the doctors to give the " +
      "treatment they judge necessary, if I cannot be reached.",
    allowDecline: true,
    requireSignature: true,
    questions: [
      { type: "yes_no", label: "Staff may give basic first aid (cleaning a cut, a plaster, a cold compress)", required: true },
      { type: "text",   label: "Preferred hospital or family doctor (name and phone)", required: false },
      { type: "text",   label: "Allergies or medical conditions the doctors should know about", required: false },
    ],
  },
  {
    id: "general",
    category: "general",
    label: "Blank form",
    title: "",
    description: "",
    allowDecline: true,
    requireSignature: true,
    questions: [],
  },
];

const TEMPLATE_BY_ID = Object.fromEntries(TEMPLATES.map(t => [t.id, t]));

// ── Shapes ───────────────────────────────────────────────────────────

const shapeForm = (id, d) => ({
  id,
  status: d.status || "draft",
  category: d.category || "general",
  templateId: d.templateId || "",
  title: d.title || "",
  description: d.description || "",
  questions: Array.isArray(d.questions) ? d.questions : [],
  allowDecline: d.allowDecline !== false,
  requireSignature: d.requireSignature !== false,
  appliesTo: d.appliesTo === "selected" ? "selected" : "all",
  classIds: d.classIds || [],
  classNames: d.classNames || [],
  dueDate: d.dueDate || "",
  createdAt: d.createdAt || "", createdByName: d.createdByName || "",
  updatedAt: d.updatedAt || "",
  publishedAt: d.publishedAt || "", publishedByName: d.publishedByName || "",
  closedAt: d.closedAt || "", closedByName: d.closedByName || "",
  lastRemindedAt: d.lastRemindedAt || "", lastRemindedByName: d.lastRemindedByName || "",
});

const shapeResponse = d => ({
  studentId: d.studentId,
  decision: d.decision,
  answers: d.answers || {},
  signedName: d.signedName || "",
  hasSignature: !!d.hasSignature,
  hasSlipPhoto: !!d.hasSlipPhoto,
  signedVia: d.signedVia === "paper" ? "paper" : "parent_app",
  recordedByName: d.signedVia === "paper" ? d.recordedByName || "" : "",
  parentName: d.parentName || "",
  signedAt: d.signedAt || "",
  changed: (d.history || []).length,
  history: (d.history || []).map(h => ({
    decision: h.decision, signedName: h.signedName || "", parentName: h.parentName || "", signedAt: h.signedAt || "",
    signedVia: h.signedVia === "paper" ? "paper" : "parent_app", recordedByName: h.recordedByName || "",
  })),
});

/** The earlier answer, as a history entry. */
const historyEntry = r => ({
  decision: r.decision, answers: r.answers || {}, signedName: r.signedName || "",
  parentName: r.parentName || "", parentUserId: r.parentUserId || "", signedAt: r.signedAt || "",
  signedVia: r.signedVia === "paper" ? "paper" : "parent_app", recordedByName: r.recordedByName || "",
});

// ── Validation ───────────────────────────────────────────────────────

function cleanQuestions(input) {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw new ConsentError("Questions must be a list.", 400, "BAD_QUESTIONS");
  if (input.length > MAX_QUESTIONS) throw new ConsentError(`A form can have at most ${MAX_QUESTIONS} questions.`, 400, "BAD_QUESTIONS");
  const seen = new Set();
  return input.map((q, i) => {
    const type = QUESTION_TYPES.includes(q?.type) ? q.type : null;
    if (!type) throw new ConsentError(`Question ${i + 1} needs a type.`, 400, "BAD_QUESTIONS");
    const label = text(q.label, 200);
    if (!label) throw new ConsentError(`Question ${i + 1} needs some text.`, 400, "BAD_QUESTIONS");
    let id = text(q.id, 24).replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id || seen.has(id)) id = `q${i + 1}`;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    const out = { id, type, label, required: q.required !== false, options: [] };
    if (type === "choice") {
      const options = [...new Set((Array.isArray(q.options) ? q.options : []).map(o => text(o, 80)).filter(Boolean))];
      if (options.length < 2 || options.length > MAX_OPTIONS) {
        throw new ConsentError(`Question ${i + 1} needs between 2 and ${MAX_OPTIONS} choices.`, 400, "BAD_QUESTIONS");
      }
      out.options = options;
    }
    return out;
  });
}

function cleanDueDate(v) {
  if (v === undefined) return undefined;
  const s = text(v, 10);
  if (!s) return "";
  if (!isRealDate(s)) throw new ConsentError("Choose a valid due date.", 400, "BAD_DATE");
  return s;
}

/** The fields a draft may set. Unknown keys are ignored. */
async function cleanDraft(input, schoolId, { creating }) {
  const out = {};
  if (creating || input.title !== undefined) out.title = text(input.title, 120);
  if (creating || input.description !== undefined) out.description = longText(input.description, 4000);
  if (input.category !== undefined) {
    if (!CATEGORIES.includes(input.category)) throw new ConsentError("Choose a kind of form.", 400, "BAD_CATEGORY");
    out.category = input.category;
  }
  const questions = cleanQuestions(input.questions);
  if (questions !== undefined) out.questions = questions;
  if (input.allowDecline !== undefined) out.allowDecline = !!input.allowDecline;
  if (input.requireSignature !== undefined) out.requireSignature = !!input.requireSignature;
  const dueDate = cleanDueDate(input.dueDate);
  if (dueDate !== undefined) out.dueDate = dueDate;
  if (input.appliesTo !== undefined || input.classIds !== undefined) {
    const appliesTo = input.appliesTo === "selected" ? "selected" : "all";
    out.appliesTo = appliesTo;
    if (appliesTo === "all") { out.classIds = []; out.classNames = []; }
    else {
      const wanted = [...new Set((Array.isArray(input.classIds) ? input.classIds : []).map(c => text(c, 128)).filter(Boolean))];
      const classMap = await schoolClasses(schoolId);
      const known = wanted.filter(id => classMap[id]);
      if (!known.length) throw new ConsentError("Choose at least one class.", 400, "BAD_CLASSES");
      out.classIds = known;
      out.classNames = known.map(id => classMap[id]);
    }
  }
  return out;
}

/** What a form needs before parents can be asked to sign it. */
function assertPublishable(form) {
  if (!form.title) throw new ConsentError("Give the form a title.", 400, "NEEDS_TITLE");
  if (form.description.length < 20) throw new ConsentError("Write what parents are agreeing to.", 400, "NEEDS_TEXT");
  if (form.appliesTo === "selected" && !form.classIds.length) throw new ConsentError("Choose at least one class.", 400, "BAD_CLASSES");
  if (form.dueDate && form.dueDate < schoolToday()) throw new ConsentError("The due date has already passed.", 400, "BAD_DATE");
}

// ── Classes and children ─────────────────────────────────────────────

/** classId → name, every class of the school (inactive too, so stored ids resolve). */
async function schoolClasses(schoolId) {
  const snap = await db.collection("classes").where("schoolId", "==", schoolId).get();
  const map = {};
  snap.docs.forEach(d => {
    const c = d.data();
    if ((c.status || "Active") === "Active") map[d.id] = c.name || d.id;
  });
  return map;
}

async function listClasses(schoolId) {
  const map = await schoolClasses(schoolId);
  return Object.entries(map).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The school's active children, with their class. Raw docs: docToStudent drops classId. */
async function activeChildren(schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(s => (s.status || "Active") === "Active")
    .map(s => ({
      studentId: s.studentId || s.id,
      studentName: s.studentName || "",
      classId: s.classId || "",
      className: s.class || "",
    }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
}

/** Does this form ask this child? */
function appliesToChild(form, child) {
  if (form.appliesTo !== "selected") return true;
  if (child.classId && form.classIds.includes(child.classId)) return true;
  // Older children carry only a class name.
  return !child.classId && !!child.className && form.classNames.includes(child.className);
}

/** One child of the school as appliesToChild needs it, or null. Doc id first, then the studentId field. */
async function childById(studentId, schoolId) {
  const id = text(studentId, 64);
  if (!id) return null;
  let snap = await db.collection("students").doc(id).get();
  if (!snap.exists) {
    const q = await db.collection("students").where("studentId", "==", id).limit(1).get();
    snap = q.empty ? null : q.docs[0];
  }
  const s = snap ? snap.data() : null;
  if (!s || s.schoolId !== schoolId) return null;
  return { studentId: s.studentId || snap.id, studentName: s.studentName || "", classId: s.classId || "", className: s.class || "" };
}

async function targetChildren(form, schoolId) {
  return (await activeChildren(schoolId)).filter(c => appliesToChild(form, c));
}

async function responsesFor(formId, schoolId) {
  const snap = await responses().where("formId", "==", formId).get();
  const out = {};
  snap.docs.forEach(d => { const r = d.data(); if (r.schoolId === schoolId) out[r.studentId] = r; });
  return out;
}

function tally(children, byStudent) {
  const counts = { total: children.length, agreed: 0, declined: 0, pending: 0 };
  for (const c of children) {
    const r = byStudent[c.studentId];
    if (!r) counts.pending++;
    else counts[r.decision === "agreed" ? "agreed" : "declined"]++;
  }
  return counts;
}

// ── Staff: reading ───────────────────────────────────────────────────

async function getForm(id, schoolId) {
  const fid = text(id, 128);
  if (!fid) throw new ConsentError("Form not found.", 404, "NOT_FOUND");
  const snap = await forms().doc(fid).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new ConsentError("Form not found.", 404, "NOT_FOUND");
  return shapeForm(snap.id, snap.data());
}

/** Every form of the school, newest first, with how many have answered. */
async function list(schoolId) {
  const [snap, children, respSnap] = await Promise.all([
    forms().where("schoolId", "==", schoolId).get(),
    activeChildren(schoolId),
    responses().where("schoolId", "==", schoolId).get(),
  ]);
  const byForm = {};
  respSnap.docs.forEach(d => { const r = d.data(); (byForm[r.formId] ||= {})[r.studentId] = r; });
  return snap.docs
    .map(d => shapeForm(d.id, d.data()))
    .map(f => ({
      ...f,
      counts: f.status === "draft" ? null : tally(children.filter(c => appliesToChild(f, c)), byForm[f.id] || {}),
    }))
    .sort((a, b) => (b.publishedAt || b.createdAt).localeCompare(a.publishedAt || a.createdAt));
}

/** One form, with every child it asks and their answer (or none). */
async function detail(id, schoolId) {
  const form = await getForm(id, schoolId);
  const [children, byStudent] = await Promise.all([targetChildren(form, schoolId), responsesFor(form.id, schoolId)]);
  const rows = children.map(c => ({
    ...c,
    status: byStudent[c.studentId] ? byStudent[c.studentId].decision : "pending",
    response: byStudent[c.studentId] ? shapeResponse(byStudent[c.studentId]) : null,
  }));
  // Answers from children who have since left, or moved out of the classes, stay on record.
  const shown = new Set(children.map(c => c.studentId));
  const former = Object.values(byStudent)
    .filter(r => !shown.has(r.studentId))
    .map(r => ({ studentId: r.studentId, studentName: r.studentName || "", classId: r.classId || "", className: r.className || "",
                 status: r.decision, response: shapeResponse(r), former: true }));
  return { form, counts: tally(children, byStudent), rows: [...rows, ...former] };
}

async function getSignature(formId, studentId, schoolId) {
  await getForm(formId, schoolId);
  const snap = await signatures().doc(responseId(text(formId, 128), text(studentId, 64))).get();
  return snap.exists ? snap.data().image || "" : "";
}

// ── Staff: writing ───────────────────────────────────────────────────

async function create(input, { schoolId, centerId, actor }) {
  const template = TEMPLATE_BY_ID[input.templateId] || TEMPLATE_BY_ID.general;
  const base = {
    title: template.title, description: template.description, category: template.category,
    allowDecline: template.allowDecline, requireSignature: template.requireSignature,
    questions: template.questions.map((q, i) => ({ ...q, id: `q${i + 1}` })),
  };
  // Duplicating an existing form copies its wording and questions.
  if (input.copyFrom) {
    const src = await getForm(input.copyFrom, schoolId);
    Object.assign(base, {
      title: `${src.title} (copy)`.slice(0, 120), description: src.description, category: src.category,
      allowDecline: src.allowDecline, requireSignature: src.requireSignature, questions: src.questions,
      appliesTo: src.appliesTo, classIds: src.classIds,
    });
  }
  const clean = await cleanDraft({ ...base, ...stripUndefined(pickDraft(input)) }, schoolId, { creating: true });
  const now = nowISO();
  const doc = {
    schoolId, centerId: centerId || "", status: "draft", templateId: input.copyFrom ? "" : template.id,
    category: template.category, allowDecline: true, requireSignature: true, questions: [],
    appliesTo: "all", classIds: [], classNames: [], dueDate: "",
    ...clean,
    createdAt: now, createdBy: actor.id, createdByName: actor.name,
    updatedAt: now, updatedBy: actor.id,
  };
  const ref = await forms().add(doc);
  return shapeForm(ref.id, doc);
}

const DRAFT_KEYS = ["title", "description", "category", "questions", "allowDecline", "requireSignature", "dueDate", "appliesTo", "classIds"];
const pickDraft = input => Object.fromEntries(DRAFT_KEYS.filter(k => input[k] !== undefined).map(k => [k, input[k]]));
const stripUndefined = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** A draft changes freely; a published or closed form only its due date. */
async function update(id, input, { schoolId, actor }) {
  const form = await getForm(id, schoolId);
  let changes;
  if (form.status === "draft") {
    changes = await cleanDraft(pickDraft(input), schoolId, { creating: false });
  } else {
    const frozen = DRAFT_KEYS.filter(k => k !== "dueDate" && input[k] !== undefined);
    if (frozen.length) {
      throw new ConsentError("Parents have already been asked to sign this form, so its wording cannot change. Duplicate it to make a new version.", 409, "FROZEN");
    }
    changes = {};
    const dueDate = cleanDueDate(input.dueDate);
    if (dueDate !== undefined) changes.dueDate = dueDate;
  }
  const patch = { ...changes, updatedAt: nowISO(), updatedBy: actor.id };
  await forms().doc(form.id).update(patch);
  return { ...form, ...patch };
}

async function remove(id, { schoolId }) {
  const form = await getForm(id, schoolId);
  if (form.status !== "draft") throw new ConsentError("Only a draft can be deleted. Close the form instead.", 409, "NOT_DRAFT");
  await forms().doc(form.id).delete();
  return { id: form.id };
}

/** Returns the form and the children whose parents are now to be asked. */
async function publish(id, { schoolId, actor }) {
  const form = await getForm(id, schoolId);
  if (form.status !== "draft") throw new ConsentError("This form has already been sent.", 409, "NOT_DRAFT");
  assertPublishable(form);
  const children = await targetChildren(form, schoolId);
  if (!children.length) throw new ConsentError("No children are in the chosen classes.", 400, "NO_CHILDREN");
  const now = nowISO();
  const patch = { status: "published", publishedAt: now, publishedBy: actor.id, publishedByName: actor.name, updatedAt: now, updatedBy: actor.id };
  await forms().doc(form.id).update(patch);
  return { form: { ...form, ...patch }, children };
}

async function close(id, { schoolId, actor }) {
  const form = await getForm(id, schoolId);
  if (form.status !== "published") throw new ConsentError("Only an open form can be closed.", 409, "NOT_OPEN");
  const now = nowISO();
  const patch = { status: "closed", closedAt: now, closedBy: actor.id, closedByName: actor.name, updatedAt: now, updatedBy: actor.id };
  await forms().doc(form.id).update(patch);
  return { ...form, ...patch };
}

async function reopen(id, input, { schoolId, actor }) {
  const form = await getForm(id, schoolId);
  if (form.status !== "closed") throw new ConsentError("Only a closed form can be reopened.", 409, "NOT_CLOSED");
  const dueDate = cleanDueDate(input.dueDate);
  const nextDue = dueDate !== undefined ? dueDate : form.dueDate;
  if (nextDue && nextDue < schoolToday()) {
    throw new ConsentError("Choose a new due date: the old one has passed.", 400, "BAD_DATE");
  }
  const now = nowISO();
  const patch = { status: "published", dueDate: nextDue, closedAt: "", closedBy: "", closedByName: "", updatedAt: now, updatedBy: actor.id };
  await forms().doc(form.id).update(patch);
  return { ...form, ...patch };
}

/** The children still to answer, and the cooldown stamp. At most once an hour. */
async function remind(id, { schoolId, actor, now = Date.now() }) {
  const form = await getForm(id, schoolId);
  if (form.status !== "published") throw new ConsentError("Only an open form can be reminded about.", 409, "NOT_OPEN");
  if (form.lastRemindedAt && now - Date.parse(form.lastRemindedAt) < REMIND_COOLDOWN_MS) {
    const mins = Math.ceil((REMIND_COOLDOWN_MS - (now - Date.parse(form.lastRemindedAt))) / 60000);
    throw new ConsentError(`Parents were reminded less than an hour ago. Try again in ${mins} min.`, 429, "TOO_SOON");
  }
  const [children, byStudent] = await Promise.all([targetChildren(form, schoolId), responsesFor(form.id, schoolId)]);
  const pending = children.filter(c => !byStudent[c.studentId]);
  if (!pending.length) throw new ConsentError("Every parent has already answered.", 409, "NONE_PENDING");
  const stamp = new Date(now).toISOString();
  await forms().doc(form.id).update({ lastRemindedAt: stamp, lastRemindedBy: actor.id, lastRemindedByName: actor.name });
  return { form: { ...form, lastRemindedAt: stamp, lastRemindedByName: actor.name }, pending };
}

// ── Parents ──────────────────────────────────────────────────────────

/** The parent's view of a form: no audit fields, no staff names. */
const parentForm = f => ({
  id: f.id, status: f.status, category: f.category, title: f.title, description: f.description,
  questions: f.questions, allowDecline: f.allowDecline, requireSignature: f.requireSignature,
  dueDate: f.dueDate, publishedAt: f.publishedAt, closedAt: f.closedAt,
});

/**
 * Forms that ask this child: every open one, and closed ones the child has an
 * answer for (so a parent can see what they agreed to). Drafts never show.
 */
async function forChild(child, schoolId) {
  const [snap, respSnap] = await Promise.all([
    forms().where("schoolId", "==", schoolId).get(),
    responses().where("studentId", "==", child.studentId).get(),
  ]);
  const mine = {};
  respSnap.docs.forEach(d => { const r = d.data(); if (r.schoolId === schoolId) mine[r.formId] = r; });
  const today = schoolToday();
  return snap.docs
    .map(d => shapeForm(d.id, d.data()))
    .filter(f => f.status !== "draft" && appliesToChild(f, child) && (f.status === "published" || mine[f.id]))
    .map(f => ({
      ...parentForm(f),
      response: mine[f.id] ? shapeResponse(mine[f.id]) : null,
      overdue: f.status === "published" && !mine[f.id] && !!f.dueDate && f.dueDate < today,
    }))
    .sort((a, b) => {
      const rank = x => (x.status === "published" && !x.response ? 0 : x.status === "published" ? 1 : 2);
      return rank(a) - rank(b) || (b.publishedAt || "").localeCompare(a.publishedAt || "");
    });
}

async function formForChild(id, child, schoolId) {
  const form = await getForm(id, schoolId).catch(() => null);
  if (!form || form.status === "draft" || !appliesToChild(form, child)) {
    throw new ConsentError("Form not found.", 404, "NOT_FOUND");
  }
  const snap = await responses().doc(responseId(form.id, child.studentId)).get();
  const response = snap.exists && snap.data().schoolId === schoolId ? snap.data() : null;
  if (form.status === "closed" && !response) throw new ConsentError("Form not found.", 404, "NOT_FOUND");
  return { form, response };
}

/** Answers given for the form's questions. `strict`: required ones must be there (the app); a paper slip records what is on it. */
function cleanAnswers(form, input, { strict = true } = {}) {
  const given = input && typeof input === "object" ? input : {};
  const out = {};
  for (const q of form.questions) {
    const raw = given[q.id];
    let value = "";
    if (q.type === "yes_no") {
      value = raw === "yes" || raw === true ? "yes" : raw === "no" || raw === false ? "no" : "";
    } else if (q.type === "choice") {
      value = q.options.includes(raw) ? raw : "";
    } else {
      value = text(raw, 500);
    }
    if (!value && q.required && strict) throw new ConsentError(`Answer: “${q.label}”`, 400, "MISSING_ANSWER");
    if (value) out[q.id] = value;
  }
  return out;
}

/**
 * A parent's answer for one child. Signing again while the form is open
 * replaces the answer and keeps the earlier one in history.
 */
async function sign(id, input, { child, schoolId, parent }) {
  const { form, response: previous } = await formForChild(id, child, schoolId);
  if (form.status !== "published") throw new ConsentError("This form is closed. Contact the school to change your answer.", 409, "CLOSED");

  const decision = DECISIONS.includes(input.decision) ? input.decision : null;
  if (!decision) throw new ConsentError("Choose whether you agree.", 400, "NEEDS_DECISION");
  if (decision === "declined" && !form.allowDecline) throw new ConsentError("This form can only be agreed to.", 400, "NEEDS_DECISION");

  // Extra questions are only asked of a parent who agrees.
  const answers = decision === "agreed" ? cleanAnswers(form, input.answers) : {};

  const signedName = text(input.signedName, 80);
  if (signedName.length < 2) throw new ConsentError("Type your full name to sign.", 400, "NEEDS_NAME");

  const image = typeof input.signature === "string" ? input.signature : "";
  const hasImage = image.startsWith("data:image/png;base64,") && image.length > 200;
  if (image && !hasImage) throw new ConsentError("The signature could not be read. Sign again.", 400, "BAD_SIGNATURE");
  if (image.length > MAX_SIGNATURE_CHARS) throw new ConsentError("The signature is too large. Clear it and sign again.", 413, "BAD_SIGNATURE");
  if (form.requireSignature && !hasImage) throw new ConsentError("Draw your signature in the box.", 400, "NEEDS_SIGNATURE");

  const now = nowISO();
  const history = previous ? [...(previous.history || []), historyEntry(previous)].slice(-MAX_HISTORY) : [];
  const doc = {
    formId: form.id, schoolId, studentId: child.studentId, studentName: child.studentName || "",
    classId: child.classId || "", className: child.className || "",
    decision, answers, signedName, hasSignature: hasImage,
    parentUserId: parent.userId, parentName: parent.name || "",
    signedAt: now, signedVia: "parent_app", history,
  };
  const rid = responseId(form.id, child.studentId);
  const batch = db.batch();
  batch.set(responses().doc(rid), doc);
  if (hasImage) batch.set(signatures().doc(rid), { image, formId: form.id, studentId: child.studentId, schoolId, signedAt: now });
  else batch.delete(signatures().doc(rid));
  await batch.commit();
  return { form: parentForm(form), response: shapeResponse(doc), changed: !!previous };
}

// ── Staff: paper slips ───────────────────────────────────────────────

/** The child, if this open form asks them today; otherwise 404. */
async function askedChild(form, studentId, schoolId) {
  const id = text(studentId, 64);
  const child = id && (await targetChildren(form, schoolId)).find(c => c.studentId === id);
  if (!child) throw new ConsentError("This form does not ask that child.", 404, "CHILD_NOT_ASKED");
  return child;
}

/**
 * Record the answer on a paper slip a parent sent back. Refused when the
 * parent has answered in the app; a paper record can be recorded again to
 * correct it (the earlier one is kept in history).
 */
async function recordPaper(id, input, { schoolId, actor }) {
  const form = await getForm(id, schoolId);
  if (form.status !== "published") throw new ConsentError("Reopen the form to record a slip.", 409, "NOT_OPEN");
  const child = await askedChild(form, input.studentId, schoolId);
  const rid = responseId(form.id, child.studentId);
  const prevSnap = await responses().doc(rid).get();
  const previous = prevSnap.exists && prevSnap.data().schoolId === schoolId ? prevSnap.data() : null;
  if (previous && previous.signedVia !== "paper") {
    throw new ConsentError("The parent has already answered in the app. Their answer stands.", 409, "ANSWERED_IN_APP");
  }

  const decision = DECISIONS.includes(input.decision) ? input.decision : null;
  if (!decision) throw new ConsentError("Choose what the slip says.", 400, "NEEDS_DECISION");
  if (decision === "declined" && !form.allowDecline) throw new ConsentError("This form can only be agreed to.", 400, "NEEDS_DECISION");
  const answers = decision === "agreed" ? cleanAnswers(form, input.answers, { strict: false }) : {};
  const signedName = text(input.signedName, 80);
  if (signedName.length < 2) throw new ConsentError("Type the name the parent signed with.", 400, "NEEDS_NAME");

  const photo = typeof input.slipPhoto === "string" ? input.slipPhoto : "";
  const hasPhoto = /^data:image\/(jpeg|png|webp);base64,/.test(photo) && photo.length > 200;
  if (photo && !hasPhoto) throw new ConsentError("The slip photo could not be read. Take it again.", 400, "BAD_PHOTO");
  if (photoTooLarge(photo)) throw new ConsentError("The slip photo is too large.", 413, "PHOTO_TOO_LARGE");

  const now = nowISO();
  const doc = {
    formId: form.id, schoolId, studentId: child.studentId, studentName: child.studentName || "",
    classId: child.classId || "", className: child.className || "",
    decision, answers, signedName, hasSignature: false, hasSlipPhoto: hasPhoto,
    parentUserId: "", parentName: "",
    signedAt: now, signedVia: "paper", recordedBy: actor.id, recordedByName: actor.name,
    history: previous ? [...(previous.history || []), historyEntry(previous)].slice(-MAX_HISTORY) : [],
  };
  const batch = db.batch();
  batch.set(responses().doc(rid), doc);
  if (hasPhoto) batch.set(signatures().doc(rid), { image: photo, kind: "slip", formId: form.id, studentId: child.studentId, schoolId, signedAt: now });
  else batch.delete(signatures().doc(rid));
  await batch.commit();
  return { form, child, response: shapeResponse(doc), corrected: !!previous };
}

/**
 * Take back a paper record made by mistake (wrong child, misread slip). Only
 * paper records; only by whoever recorded it or the admin tier (canRemoveAny).
 * The child goes back to "not answered"; the record is kept in consentRemovals.
 */
async function removePaper(id, studentId, { schoolId, actor, canRemoveAny }) {
  const form = await getForm(id, schoolId);
  const rid = responseId(form.id, text(studentId, 64));
  const snap = await responses().doc(rid).get();
  const r = snap.exists && snap.data().schoolId === schoolId ? snap.data() : null;
  if (!r) throw new ConsentError("There is no answer to remove.", 404, "NOT_FOUND");
  if (r.signedVia !== "paper") throw new ConsentError("Only a paper slip record can be removed. The parent's own answer stands.", 409, "NOT_PAPER");
  if (!canRemoveAny && r.recordedBy !== actor.id) {
    throw new ConsentError("Only whoever recorded this slip, or the centre's admins, can remove it.", 403, "NOT_YOURS");
  }
  const batch = db.batch();
  batch.set(removals().doc(), { ...r, responseId: rid, removedAt: nowISO(), removedBy: actor.id, removedByName: actor.name });
  batch.delete(responses().doc(rid));
  batch.delete(signatures().doc(rid));
  await batch.commit();
  return { studentId: r.studentId };
}

module.exports = {
  ConsentError,
  TEMPLATES, CATEGORIES, QUESTION_TYPES, STATUSES, MAX_QUESTIONS, MAX_OPTIONS, REMIND_COOLDOWN_MS,
  listClasses, activeChildren, appliesToChild, childById,
  list, detail, getForm, getSignature,
  create, update, remove, publish, close, reopen, remind,
  forChild, formForChild, sign, parentForm,
  recordPaper, removePaper,
};
