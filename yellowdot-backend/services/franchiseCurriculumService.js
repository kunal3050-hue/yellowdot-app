/**
 * franchiseCurriculumService.js — Franchise Management · shared curriculum
 * ─────────────────────────────────────────────────────────────────────
 * Head office writes year, month and week plans and activities with the same
 * rules teachers have (lessonPlanService), in a space of its own: plans are
 * stored under schoolId "hq:{orgId}", which no school can have, and are for an
 * age group instead of a class.
 *
 * Sending gives each school its own copy:
 *   franchiseCurriculum/{schoolId}__{sourceId}
 *     orgId, schoolId, sourceId, kind (year | month | week | activity),
 *     ageGroup, period, title, content, activities (head office's own ones the
 *     plan uses, in full), sentAt, usedAt, usedFor (class names, school only)
 *
 * A copy sits in Lesson Plans until someone at the school uses it. That writes
 * an ordinary plan or library activity which then belongs to the school.
 * Sending again replaces only the waiting copy, never what a teacher has.
 */
const crypto = require("node:crypto");
const { db } = require("../firebaseAdmin");
const lessons = require("./lessonPlanService");
const { FranchiseError, nowISO, notFound, notLinked, str, audit: log, schoolNames, orgOfSchool } = require("./franchiseShared");

const copies = () => db.collection("franchiseCurriculum");
const spaceOf = org => `hq:${org.orgId}`;
const AGES = lessons.AGE_GROUPS.map(a => ({ id: a.id, name: a.label }));
const copyId = (schoolId, sourceId) => `${schoolId}__${sourceId}`;

/** What lessonPlanService needs to work in head office's space. */
const ctxOf = (org, actor) => ({
  schoolId: spaceOf(org), centerId: "", canManage: true, classes: AGES,
  actor: { id: actor?.userId || "", name: actor?.name || "Head office" },
});

const meta = () => ({
  classes: AGES, current: lessons.currentPeriods(), maxItemsPerDay: lessons.MAX_ITEMS_PER_DAY, canManage: true, me: "",
});

const contentOf = p => ({
  theme: p.theme, goals: p.goals, notes: p.notes,
  ...(p.level === "year" ? { months: p.months } : p.level === "month" ? { areaGoals: p.areaGoals }
    : { days: Object.fromEntries(lessons.DAYS.map(k => [k, p.days[k].map(i => ({ activityId: i.activityId, title: i.title, learningArea: i.learningArea, durationMins: i.durationMins, note: i.note }))])) }),
});
const activityOf = a => ({
  title: a.title, learningArea: a.learningArea, ageGroups: a.ageGroups, durationMins: a.durationMins,
  objective: a.objective, materials: a.materials, steps: a.steps,
});
const isEmpty = p => (p.level === "week" ? !p.counts.total
  : !p.theme && !p.goals && !(p.level === "year" ? p.months.some(m => m.theme || m.focus) : Object.values(p.areaGoals).some(Boolean)));

/** Anything a teacher typed counts, not only activities: using a copy must never wipe it unasked. */
const isStarted = p => !isEmpty(p) || !!(p.theme || p.goals || p.notes);

async function snapshot(org, { kind, id }) {
  if (kind === "activity") {
    const a = await lessons.findActivity(id, spaceOf(org));
    if (!a || a.builtIn) throw notFound("Activity");
    return { kind, sourceId: a.id, ageGroup: "", period: "", title: a.title, content: null, activities: [{ id: a.id, ...activityOf(a) }] };
  }
  const p = await lessons.getPlan(id, spaceOf(org));
  if (isEmpty(p)) throw new FranchiseError("This plan is empty. Fill it in before sending it.", 400, "EMPTY");
  const used = p.level === "week" ? [...new Set(lessons.DAYS.flatMap(k => p.days[k].map(i => i.activityId)).filter(Boolean))] : [];
  const found = (await Promise.all(used.map(a => lessons.findActivity(a, spaceOf(org))))).filter(a => a && !a.builtIn);
  return {
    kind: p.level, sourceId: p.id, ageGroup: p.classId, period: p.period, title: p.theme || "",
    content: contentOf(p), activities: found.map(a => ({ id: a.id, ...activityOf(a) })),
  };
}

async function send(org, input, actor) {
  const schoolIds = [...new Set((Array.isArray(input?.schoolIds) ? input.schoolIds : []).map(s => str(s, 64)).filter(Boolean))];
  if (!schoolIds.length) throw new FranchiseError("Choose at least one school.");
  if (schoolIds.some(id => !org.schoolIds.includes(id))) throw notLinked();
  const snap = await snapshot(org, { kind: input.kind === "activity" ? "activity" : "plan", id: str(input.id, 200) });
  const now = nowISO();
  const batch = db.batch();
  for (const schoolId of schoolIds) {
    batch.set(copies().doc(copyId(schoolId, snap.sourceId)), { ...snap, orgId: org.orgId, schoolId, sentAt: now, sentBy: actor.userId, usedAt: "", usedFor: [] });
  }
  await batch.commit();
  await log("CURRICULUM_SENT", { orgId: org.orgId, actor, details: { kind: snap.kind, title: snap.title, period: snap.period, schoolIds } });
  return { sent: schoolIds.length, schoolIds, title: snap.title, kind: snap.kind };
}

/** Where each plan and activity went: { [sourceId]: [{ schoolId, sentAt, usedAt }] } and the schools. */
async function sentList(org) {
  const [snap, names] = await Promise.all([copies().where("orgId", "==", org.orgId).get(), schoolNames(org.schoolIds)]);
  const sent = {};
  for (const d of snap.docs.map(x => x.data()).filter(x => org.schoolIds.includes(x.schoolId))) {
    (sent[d.sourceId] ||= []).push({ schoolId: d.schoolId, sentAt: d.sentAt, usedAt: d.usedAt || "" });
  }
  return { sent, schools: org.schoolIds.map(schoolId => ({ schoolId, ...names.get(schoolId) })).sort((a, b) => a.name.localeCompare(b.name)) };
}

// ── The school's side ────────────────────────────────────────────────────────

const toItem = (id, d) => ({
  id, kind: d.kind, ageGroup: d.ageGroup, period: d.period, title: d.title, content: d.content,
  activities: d.activities, sentAt: d.sentAt, usedAt: d.usedAt || "", usedFor: d.usedFor || [],
});

async function inbox(schoolId) {
  const org = await orgOfSchool(schoolId);
  if (!org) return { linked: false, items: [] };
  const snap = await copies().where("schoolId", "==", schoolId).where("orgId", "==", org.orgId).get();
  return { linked: true, headOffice: org.name, items: snap.docs.map(d => toItem(d.id, d.data())).sort((a, b) => !!a.usedAt - !!b.usedAt || b.sentAt.localeCompare(a.sentAt)) };
}

/** Same activity, same words → the same library entry, so using two plans never doubles it. */
const libraryId = (schoolId, a) => `hq${crypto.createHash("sha1").update(JSON.stringify([schoolId, a.id, activityOf(a)])).digest("hex").slice(0, 22)}`;

/**
 * Turn a copy into the school's own plan(s) or library activity.
 * input: { classIds (["" ] = whole school), period (weeks only), replace }
 */
async function use(id, input, ctx) {
  const org = await orgOfSchool(ctx.schoolId);
  const ref = copies().doc(String(id || "x"));
  const snap = await ref.get();
  const d = snap.exists ? snap.data() : null;
  if (!org || !d || d.schoolId !== ctx.schoolId || d.orgId !== org.orgId) throw notFound("Plan");
  if (d.kind === "year" && !ctx.canManage) throw new FranchiseError("Only the principal or centre admin can change the year plan.", 403, "MANAGE_ONLY");

  const saved = [], skipped = [];
  const targets = [];
  if (d.kind !== "activity") {
    const classes = await lessons.listClasses(ctx.schoolId);
    const classIds = [...new Set((Array.isArray(input?.classIds) ? input.classIds : []).map(String))];
    if (!classIds.length) throw new FranchiseError(d.kind === "week" ? "Choose at least one class." : "Choose the whole school or a class.");
    const period = d.kind === "week" && input?.period ? lessons.cleanPeriod("week", input.period) : d.period;
    for (const classId of classIds) {
      const cls = classes.find(c => c.id === classId);
      if (!cls && (classId || d.kind === "week")) throw new FranchiseError("Class not found.", 404, "BAD_CLASS");
      const className = cls ? cls.name : "Whole school";
      const have = await lessons.getPlan(lessons.planId(ctx.schoolId, d.kind, classId, period), ctx.schoolId).catch(e => { if (e.code === "NOT_FOUND") return null; throw e; });
      if (have && isStarted(have) && input?.replace !== true) skipped.push({ classId, className });
      else targets.push({ classId, className, period });
    }
  }

  if (d.kind === "activity" || targets.length) {
    const idIn = new Map();
    for (const a of d.activities || []) idIn.set(a.id, await lessons.addOnce(libraryId(ctx.schoolId, a), activityOf(a), ctx));
    // Built-in activities have the same id everywhere; anything else unknown to the school is only a title.
    const own = i => ({ ...i, activityId: idIn.get(i.activityId) || (lessons.isBuiltIn(i.activityId) ? i.activityId : "") });
    const content = d.content?.days ? { ...d.content, days: Object.fromEntries(lessons.DAYS.map(k => [k, (d.content.days[k] || []).map(own)])) } : d.content;
    for (const t of targets) {
      await lessons.savePlan({ ...content, level: d.kind, classId: t.classId, period: t.period }, ctx);
      saved.push({ classId: t.classId, className: t.className });
    }
    await ref.update({ usedAt: d.usedAt || nowISO(), usedFor: [...new Set([...(d.usedFor || []), ...saved.map(s => s.className)])] });
  }
  return { saved, skipped, added: d.kind === "activity" ? 1 : 0 };
}

module.exports = { spaceOf, ctxOf, meta, send, sentList, inbox, use };
