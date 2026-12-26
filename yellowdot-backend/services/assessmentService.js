/**
 * assessmentService.js — Assessments & Progress Reports
 * ─────────────────────────────────────────────────────────────────────
 * Once a term, the class teacher rates each child on a skills checklist for
 * the child's age group, writes a remark for each learning area and one for
 * the term, and picks highlights from the term's Child Journey observations.
 * The principal (admin tier) reviews it, sends it back with a note or
 * publishes it; parents are told and can read it and download it as a PDF.
 *
 *   draft ──submit──▶ submitted ──publish──▶ published
 *     ▲                 │  ▲                    │
 *     └──── returned ◀──┘  └──── withdraw ──────┘
 *            (with a note)
 *
 * A teacher edits a draft or a returned report; the admin tier may also edit
 * one that is submitted. A published report is frozen; withdrawing it hides it
 * from parents and makes it editable by the admin tier again.
 *
 * Terms: the academic year runs April to March (utils/academicYear.js); each
 * school splits it into 2, 3 or 4 equal terms (default 2). The number cannot
 * change in a year that already has reports, so every report of a year uses
 * the same terms. A report stores its term's label and dates.
 *
 * Skills: the built-in checklist (assessmentSkills.js) less those the school
 * has hidden, plus the school's own. A report snapshots its skills when it is
 * first saved, so later checklist changes never alter a report in progress.
 * Each class is mapped to an age group in settings; that decides the skills.
 *
 * Ratings: beginning · developing · achieved · exceeding, or not_observed.
 *
 * Collections
 *   assessmentSettings/{schoolId}
 *     termCount, classAgeGroups: { classId: ageGroup }, hiddenSkillIds[]
 *   assessmentSkills/{id}
 *     schoolId, area, ageGroup, label, createdAt/By/ByName
 *   progressReports/{schoolId}__{studentId}__{termId}
 *     schoolId, studentId, studentName, classId, className, ageGroup,
 *     academicYear, termId, termLabel, termStart, termEnd, status,
 *     skills: [{ id, area, label }], ratings: { skillId: rating },
 *     areaRemarks: { area: text }, overallRemark,
 *     highlights: [{ id, date, domain, level, text }],
 *     returnNote, teacherName, submittedAt/By/ByName, returnedAt/ByName,
 *     publishedAt/By/ByName, createdAt/By, updatedAt/By/ByName
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { getAcademicYear } = require("../utils/academicYear");
const { LEARNING_AREAS, AGE_GROUPS } = require("./lessonPlanService");
const { BUILT_IN_SKILLS } = require("./assessmentSkills");
const journeySvc = require("./journeyService");

const settingsCol = () => db.collection("assessmentSettings");
const skillsCol   = () => db.collection("assessmentSkills");
const reportsCol  = () => db.collection("progressReports");
const nowISO = () => new Date().toISOString();

const AREA_IDS = LEARNING_AREAS.map(a => a.id);
const AGE_IDS  = AGE_GROUPS.map(a => a.id);
const RATINGS  = [
  { id: "beginning",    label: "Beginning",       short: "B" },
  { id: "developing",   label: "Developing",      short: "D" },
  { id: "achieved",     label: "Achieved",        short: "A" },
  { id: "exceeding",    label: "Exceeding",       short: "E" },
  { id: "not_observed", label: "Not observed yet", short: "–" },
];
const RATING_IDS = RATINGS.map(r => r.id);
const TERM_COUNTS = [2, 3, 4];
const STATUSES = ["draft", "submitted", "returned", "published"];
const MAX_HIGHLIGHTS = 6;
const MAX_CUSTOM_SKILLS = 300;
const MIN_OVERALL = 10;

class AssessmentError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "AssessmentError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().replace(/[ \t]+/g, " ").slice(0, max) : "");
const longText = (v, max) => (typeof v === "string"
  ? v.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)
  : "");

// ── Terms ────────────────────────────────────────────────────────────

const pad = n => String(n).padStart(2, "0");
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m is 1-12
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-27" with n terms → [{ id, label, start, end, months }] */
function termsOf(academicYear, n) {
  const y = Number(String(academicYear).slice(0, 4));
  const len = 12 / n;
  return Array.from({ length: n }, (_, k) => {
    const first = 3 + k * len;                         // 0-based month from Jan of year y
    const last = first + len - 1;
    const sy = y + Math.floor(first / 12), sm = (first % 12) + 1;
    const ey = y + Math.floor(last / 12),  em = (last % 12) + 1;
    return {
      id: `${academicYear}-T${k + 1}`,
      label: `Term ${k + 1}`,
      start: `${sy}-${pad(sm)}-01`,
      end: `${ey}-${pad(em)}-${pad(lastDay(ey, em))}`,
      months: `${MONTHS[sm - 1]} – ${MONTHS[em - 1]}`,
      academicYear,
    };
  });
}

function parseTermId(termId) {
  const m = /^(\d{4}-\d{2})-T([1-4])$/.exec(String(termId || ""));
  if (!m) throw new AssessmentError("That is not a valid term.", 400, "BAD_TERM");
  return { academicYear: m[1], index: Number(m[2]) };
}

async function termById(schoolId, termId) {
  const { academicYear, index } = parseTermId(termId);
  const { termCount } = await getSettings(schoolId);
  const term = termsOf(academicYear, termCount)[index - 1];
  if (!term) throw new AssessmentError("That term does not exist this year.", 400, "BAD_TERM");
  return term;
}

function currentTerm(termCount, today = schoolToday()) {
  return termsOf(getAcademicYear(today), termCount).find(t => today >= t.start && today <= t.end);
}

// ── Settings ─────────────────────────────────────────────────────────

async function getSettings(schoolId) {
  const doc = await settingsCol().doc(schoolId).get();
  const d = doc.exists ? doc.data() : {};
  return {
    termCount: TERM_COUNTS.includes(d.termCount) ? d.termCount : 2,
    classAgeGroups: d.classAgeGroups || {},
    hiddenSkillIds: d.hiddenSkillIds || [],
  };
}

async function reportsOfYear(schoolId, academicYear) {
  const snap = await reportsCol().where("schoolId", "==", schoolId).where("academicYear", "==", academicYear).get();
  return snap.docs.map(d => d.data());
}

/** Admin tier. termCount, classAgeGroups and hiddenSkillIds may each be sent alone. */
async function saveSettings(input, { schoolId, actor }) {
  const cur = await getSettings(schoolId);
  const next = { ...cur };
  if (input.termCount !== undefined) {
    const n = Number(input.termCount);
    if (!TERM_COUNTS.includes(n)) throw new AssessmentError("Choose 2, 3 or 4 terms.", 400, "BAD_TERMS");
    if (n !== cur.termCount) {
      const year = getAcademicYear(schoolToday());
      if ((await reportsOfYear(schoolId, year)).length) {
        throw new AssessmentError(`Reports already exist for ${year}, so its terms cannot change. Change it at the start of next year.`, 409, "TERMS_LOCKED");
      }
    }
    next.termCount = n;
  }
  if (input.classAgeGroups !== undefined) {
    const classes = Object.fromEntries((await listClasses(schoolId)).map(c => [c.id, c]));
    next.classAgeGroups = Object.fromEntries(Object.entries(input.classAgeGroups || {})
      .filter(([cid, age]) => classes[cid] && AGE_IDS.includes(age)));
  }
  if (input.hiddenSkillIds !== undefined) {
    const builtIn = new Set(BUILT_IN_SKILLS.map(s => s.id));
    next.hiddenSkillIds = [...new Set((input.hiddenSkillIds || []).filter(id => builtIn.has(id)))];
  }
  await settingsCol().doc(schoolId).set({ ...next, schoolId, updatedAt: nowISO(), updatedBy: actor.id, updatedByName: actor.name });
  return next;
}

// ── Skills ───────────────────────────────────────────────────────────

async function customSkills(schoolId) {
  const snap = await skillsCol().where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => ({ id: d.id, area: d.data().area, ageGroup: d.data().ageGroup, label: d.data().label, builtIn: false }));
}

/** Every skill, built-in and the school's, each with `hidden`. */
async function listSkills(schoolId) {
  const { hiddenSkillIds } = await getSettings(schoolId);
  const hidden = new Set(hiddenSkillIds);
  return [...BUILT_IN_SKILLS.map(s => ({ ...s, hidden: hidden.has(s.id) })), ...(await customSkills(schoolId)).map(s => ({ ...s, hidden: false }))];
}

/** The skills a report for this age group rates now, in area order. */
async function skillsFor(schoolId, ageGroup) {
  const all = (await listSkills(schoolId)).filter(s => s.ageGroup === ageGroup && !s.hidden);
  return AREA_IDS.flatMap(a => all.filter(s => s.area === a)).map(({ id, area, label }) => ({ id, area, label }));
}

async function addSkill(input, { schoolId, actor }) {
  const label = text(input.label, 160);
  if (!label) throw new AssessmentError("Write the skill.", 400, "NEEDS_LABEL");
  if (!AREA_IDS.includes(input.area)) throw new AssessmentError("Choose a learning area.", 400, "BAD_AREA");
  if (!AGE_IDS.includes(input.ageGroup)) throw new AssessmentError("Choose an age group.", 400, "BAD_AGE");
  if ((await customSkills(schoolId)).length >= MAX_CUSTOM_SKILLS) throw new AssessmentError("The checklist is full.", 400, "FULL");
  const ref = skillsCol().doc();
  await ref.set({ schoolId, area: input.area, ageGroup: input.ageGroup, label, createdAt: nowISO(), createdBy: actor.id, createdByName: actor.name });
  return { id: ref.id, area: input.area, ageGroup: input.ageGroup, label, builtIn: false, hidden: false };
}

async function removeSkill(id, { schoolId }) {
  const doc = await skillsCol().doc(String(id)).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new AssessmentError("Skill not found.", 404, "NOT_FOUND");
  await skillsCol().doc(doc.id).delete();
  return { deleted: true, id };
}

// ── Classes and children ─────────────────────────────────────────────

async function listClasses(schoolId) {
  const snap = await db.collection("classes").where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(c => (c.status || "Active") === "Active")
    .map(c => ({ id: c.id, name: c.name || c.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function activeStudents(schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(s => (s.status || "Active") === "Active")
    .map(s => ({ studentId: s.studentId || s.id, studentName: s.studentName || "", classId: s.classId || "", className: s.class || "" }));
}

/** A child as reports read it, or null. Tolerates docs keyed by studentId. */
async function childById(studentId, schoolId) {
  const id = String(studentId || "");
  if (!id) return null;
  let snap = await db.collection("students").doc(id).get();
  let data = snap.exists ? snap.data() : null;
  if (!data) {
    const q = await db.collection("students").where("studentId", "==", id).limit(1).get();
    data = q.docs[0]?.data() || null;
  }
  if (!data || data.schoolId !== schoolId) return null;
  let classId = data.classId || "";
  if (!classId && data.class) classId = (await listClasses(schoolId)).find(c => c.name === data.class)?.id || "";
  return { studentId: data.studentId || id, studentName: data.studentName || "", classId, className: data.class || "" };
}

// ── Reports ──────────────────────────────────────────────────────────

const reportId = (schoolId, studentId, termId) => `${schoolId}__${studentId}__${termId}`;

function toReport(id, d) {
  const skills = d.skills || [];
  const ratings = d.ratings || {};
  const rated = skills.filter(s => RATING_IDS.includes(ratings[s.id])).length;
  return {
    id, saved: true,
    studentId: d.studentId, studentName: d.studentName || "", classId: d.classId || "", className: d.className || "",
    ageGroup: d.ageGroup, academicYear: d.academicYear, termId: d.termId, termLabel: d.termLabel,
    termStart: d.termStart, termEnd: d.termEnd, status: d.status,
    skills, ratings, areaRemarks: d.areaRemarks || {}, overallRemark: d.overallRemark || "",
    highlights: d.highlights || [], returnNote: d.returnNote || "",
    teacherName: d.teacherName || "",
    progress: { rated, total: skills.length },
    submittedAt: d.submittedAt || "", submittedByName: d.submittedByName || "",
    returnedAt: d.returnedAt || "", returnedByName: d.returnedByName || "",
    publishedAt: d.publishedAt || "", publishedByName: d.publishedByName || "",
    updatedAt: d.updatedAt || "", updatedByName: d.updatedByName || "",
  };
}

async function getReportDoc(id, schoolId) {
  const doc = await reportsCol().doc(String(id)).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new AssessmentError("Report not found.", 404, "NOT_FOUND");
  return doc;
}

async function ageGroupOf(schoolId, classId) {
  const { classAgeGroups } = await getSettings(schoolId);
  const age = classAgeGroups[classId];
  if (!age) throw new AssessmentError("This class has no age group yet. The principal sets it under Assessments › Setup.", 400, "NEEDS_AGE_GROUP");
  return age;
}

/** The term's observations of a child from Child Journey, newest first, staff view. */
async function observationsFor(schoolId, studentId, term) {
  const list = await journeySvc.getForStaff({ schoolId, studentId, kinds: ["observation"], limit: 500 });
  return list
    .filter(e => e.date >= term.start && e.date <= term.end)
    .map(e => ({ id: e.id, date: e.date, domain: e.domain, level: e.level, text: e.observationText || e.caption || "", visibility: e.visibility }));
}

/**
 * One child's report for a term: the saved one, or a blank one built from the
 * current checklist (not saved until the teacher saves). Comes with the term's
 * observations to pick highlights from.
 */
async function getForChild(studentId, termId, { schoolId }) {
  const child = await childById(studentId, schoolId);
  if (!child) throw new AssessmentError("Child not found.", 404, "NOT_FOUND");
  const term = await termById(schoolId, termId);
  const id = reportId(schoolId, child.studentId, term.id);
  const doc = await reportsCol().doc(id).get();
  let report;
  if (doc.exists) report = toReport(id, doc.data());
  else {
    const ageGroup = await ageGroupOf(schoolId, child.classId);
    const skills = await skillsFor(schoolId, ageGroup);
    report = {
      ...toReport(id, {
        ...child, ageGroup, academicYear: term.academicYear, termId: term.id, termLabel: term.label,
        termStart: term.start, termEnd: term.end, status: "draft", skills,
      }),
      saved: false,
    };
  }
  return { report, observations: await observationsFor(schoolId, child.studentId, term), term };
}

function cleanRatings(input, skills) {
  const ids = new Set(skills.map(s => s.id));
  return Object.fromEntries(Object.entries(input || {}).filter(([k, v]) => ids.has(k) && RATING_IDS.includes(v)));
}

async function cleanHighlights(input, schoolId, studentId, term) {
  const wanted = [...new Set((Array.isArray(input) ? input : []).map(h => (typeof h === "string" ? h : h?.id)).filter(Boolean))];
  if (wanted.length > MAX_HIGHLIGHTS) throw new AssessmentError(`Pick at most ${MAX_HIGHLIGHTS} highlights.`, 400, "TOO_MANY");
  if (!wanted.length) return [];
  const obs = Object.fromEntries((await observationsFor(schoolId, studentId, term)).map(o => [o.id, o]));
  return wanted.filter(id => obs[id]).map(id => ({ id, date: obs[id].date, domain: obs[id].domain, level: obs[id].level, text: obs[id].text }));
}

/**
 * Save ratings, remarks and highlights. A teacher may save a draft or a
 * returned report; the admin tier may also save one that is submitted.
 */
async function saveReport(studentId, termId, input, { schoolId, centerId, actor, canManage }) {
  const child = await childById(studentId, schoolId);
  if (!child) throw new AssessmentError("Child not found.", 404, "NOT_FOUND");
  const term = await termById(schoolId, termId);
  const id = reportId(schoolId, child.studentId, term.id);
  const ref = reportsCol().doc(id);
  const highlights = await cleanHighlights(input.highlights, schoolId, child.studentId, term);
  const fresh = await (async () => {
    const existing = await ref.get();
    if (existing.exists) return null;
    const ageGroup = await ageGroupOf(schoolId, child.classId);
    return { ageGroup, skills: await skillsFor(schoolId, ageGroup) };
  })();
  const now = nowISO();
  const saved = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const prev = snap.exists ? snap.data() : null;
    const status = prev?.status || "draft";
    const editable = status === "draft" || status === "returned" || (status === "submitted" && canManage);
    if (!editable) {
      throw new AssessmentError(status === "published"
        ? "This report has been published. The principal can withdraw it to change it."
        : "This report is with the principal for review.", 409, "LOCKED");
    }
    const skills = prev?.skills || fresh.skills;
    const data = {
      schoolId, centerId: prev?.centerId ?? centerId ?? "",
      studentId: child.studentId, studentName: child.studentName,
      classId: prev?.classId || child.classId, className: prev?.className || child.className,
      ageGroup: prev?.ageGroup || fresh.ageGroup,
      academicYear: term.academicYear, termId: term.id, termLabel: term.label, termStart: term.start, termEnd: term.end,
      status, skills,
      ratings: cleanRatings(input.ratings, skills),
      areaRemarks: Object.fromEntries(AREA_IDS.map(a => [a, longText(input.areaRemarks?.[a], 600)]).filter(([, v]) => v)),
      overallRemark: longText(input.overallRemark, 1500),
      highlights,
      returnNote: prev?.returnNote || "",
      teacherName: prev?.teacherName || (canManage ? "" : actor.name),
      createdAt: prev?.createdAt || now, createdBy: prev?.createdBy || actor.id,
      updatedAt: now, updatedBy: actor.id, updatedByName: actor.name,
    };
    for (const k of ["submittedAt", "submittedBy", "submittedByName", "returnedAt", "returnedByName", "publishedAt", "publishedBy", "publishedByName"]) {
      if (prev?.[k]) data[k] = prev[k];
    }
    tx.set(ref, data);
    return data;
  });
  return toReport(id, saved);
}

function assertComplete(d) {
  const missing = (d.skills || []).filter(s => !RATING_IDS.includes(d.ratings?.[s.id])).length;
  if (missing) throw new AssessmentError(`Rate every skill first (${missing} left). Use “Not observed yet” where it applies.`, 400, "INCOMPLETE");
  if ((d.overallRemark || "").length < MIN_OVERALL) throw new AssessmentError("Write the remark for the term.", 400, "NEEDS_REMARK");
}

/** Move a report between states inside a transaction. `check` throws if the move is not allowed. */
async function transition(id, schoolId, check, patch) {
  const ref = reportsCol().doc(String(id));
  const saved = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw new AssessmentError("Report not found.", 404, "NOT_FOUND");
    const d = snap.data();
    check(d);
    const next = { ...d, ...patch, updatedAt: nowISO() };
    tx.set(ref, next);
    return next;
  });
  return toReport(id, saved);
}

const need = (d, ...states) => {
  if (!states.includes(d.status)) {
    const say = { draft: "still a draft", submitted: "waiting for review", returned: "back with the teacher", published: "already published" };
    throw new AssessmentError(`This report is ${say[d.status] || d.status}.`, 409, "WRONG_STATUS");
  }
};

const submit = (id, { schoolId, actor }) => transition(id, schoolId,
  d => { need(d, "draft", "returned"); assertComplete(d); },
  { status: "submitted", submittedAt: nowISO(), submittedBy: actor.id, submittedByName: actor.name, teacherName: actor.name });

const sendBack = (id, note, { schoolId, actor }) => {
  const returnNote = longText(note, 800);
  if (!returnNote) throw new AssessmentError("Say what should change.", 400, "NEEDS_NOTE");
  return transition(id, schoolId, d => need(d, "submitted"),
    { status: "returned", returnNote, returnedAt: nowISO(), returnedBy: actor.id, returnedByName: actor.name });
};

const publish = (id, { schoolId, actor }) => transition(id, schoolId,
  d => { need(d, "submitted"); assertComplete(d); },
  { status: "published", returnNote: "", publishedAt: nowISO(), publishedBy: actor.id, publishedByName: actor.name });

const withdraw = (id, { schoolId, actor }) => transition(id, schoolId,
  d => need(d, "published"),
  { status: "submitted", publishedAt: "", publishedBy: "", publishedByName: "", withdrawnAt: nowISO(), withdrawnByName: actor.name });

/** Publish every submitted report of a class for a term. Returns the published reports. */
async function publishClass(classId, termId, ctx) {
  parseTermId(termId);
  const snap = await reportsCol().where("schoolId", "==", ctx.schoolId).where("termId", "==", termId).get();
  const ids = snap.docs.filter(d => d.data().classId === classId && d.data().status === "submitted").map(d => d.id);
  const published = [];
  for (const id of ids) {
    try { published.push(await publish(id, ctx)); }
    catch (e) { if (e.name !== "AssessmentError") throw e; }
  }
  return published;
}

/**
 * A class for a term: every active child with their report's status and how
 * far it has got. Children without a report show as "not_started".
 */
async function classOverview(classId, termId, { schoolId }) {
  const term = await termById(schoolId, termId);
  const classes = await listClasses(schoolId);
  const cls = classes.find(c => c.id === classId);
  if (!cls) throw new AssessmentError("Class not found.", 404, "BAD_CLASS");
  const [students, snap, settings] = await Promise.all([
    activeStudents(schoolId),
    reportsCol().where("schoolId", "==", schoolId).where("termId", "==", term.id).get(),
    getSettings(schoolId),
  ]);
  const byStudent = Object.fromEntries(snap.docs.map(d => [d.data().studentId, toReport(d.id, d.data())]));
  const kids = students.filter(s => (s.classId ? s.classId === cls.id : s.className === cls.name))
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
  const rows = kids.map(s => {
    const r = byStudent[s.studentId];
    return {
      studentId: s.studentId, studentName: s.studentName,
      status: r ? r.status : "not_started",
      progress: r ? r.progress : null,
      reportId: r?.id || "", updatedAt: r?.updatedAt || "", updatedByName: r?.updatedByName || "",
    };
  });
  const counts = Object.fromEntries(["not_started", ...STATUSES].map(st => [st, rows.filter(r => r.status === st).length]));
  return { class: cls, term, ageGroup: settings.classAgeGroups[cls.id] || "", rows, counts };
}

/** Every submitted report in the school for a term, for the principal's queue. */
async function awaitingReview(termId, { schoolId }) {
  parseTermId(termId);
  const snap = await reportsCol().where("schoolId", "==", schoolId).where("termId", "==", termId).get();
  return snap.docs.map(d => toReport(d.id, d.data()))
    .filter(r => r.status === "submitted")
    .sort((a, b) => a.className.localeCompare(b.className) || a.studentName.localeCompare(b.studentName));
}

async function getReport(id, { schoolId }) {
  const doc = await getReportDoc(id, schoolId);
  return toReport(doc.id, doc.data());
}

// ── Parents ──────────────────────────────────────────────────────────

/** Published reports of a child, newest term first, without staff-only fields. */
async function publishedFor(studentId, schoolId) {
  const snap = await reportsCol().where("schoolId", "==", schoolId).where("studentId", "==", studentId).get();
  return snap.docs.map(d => toReport(d.id, d.data()))
    .filter(r => r.status === "published")
    .sort((a, b) => b.termId.localeCompare(a.termId))
    .map(parentView);
}

function parentView(r) {
  const { returnNote: _n, returnedAt: _a, returnedByName: _b, submittedByName: _s, updatedByName: _u, saved: _v, ...rest } = r;
  return rest;
}

async function publishedReport(id, studentId, schoolId) {
  const doc = await reportsCol().doc(String(id)).get();
  const d = doc.exists ? doc.data() : null;
  if (!d || d.schoolId !== schoolId || d.studentId !== studentId || d.status !== "published") {
    throw new AssessmentError("Report not found.", 404, "NOT_FOUND");
  }
  return parentView(toReport(doc.id, d));
}

module.exports = {
  AssessmentError,
  RATINGS, TERM_COUNTS, STATUSES, MAX_HIGHLIGHTS, BUILT_IN_SKILLS,
  termsOf, currentTerm, termById, parseTermId, reportId,
  getSettings, saveSettings, listSkills, skillsFor, addSkill, removeSkill,
  listClasses, childById,
  getForChild, saveReport, submit, sendBack, publish, withdraw, publishClass,
  classOverview, awaitingReview, getReport,
  publishedFor, publishedReport,
};
