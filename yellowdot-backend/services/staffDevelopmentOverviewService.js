/**
 * staffDevelopmentOverviewService.js — Training & Reviews, one row per person
 * ───────────────────────────────────────────────────────────────────────────
 * GET /api/staff/development → each employee's required training, latest review
 * and goals. Training and Performance keep their own pages and access keys;
 * `can` says which half the caller may see, and the other is not sent.
 */
const { schoolToday } = require("../utils/schoolDate");
const staffSvc    = require("./staffService");
const roleSvc     = require("./roleService");
const trainingSvc = require("./trainingService");
const performance = require("./performanceService");
const { LEFT, roleNamer } = require("./staffOverviewService");

const OPEN_GOAL = new Set(["not_started", "in_progress", "overdue"]);

const REVIEW_EVERY_DAYS = 365;
const yearBefore = iso => new Date(Date.parse(`${iso}T00:00:00Z`) - REVIEW_EVERY_DAYS * 86400000).toISOString().slice(0, 10);

/**
 * A person's review: the open draft if there is one, else the last finished
 * one. Reviews carry no due date, so one is due when a draft is unfinished, or
 * a year has passed since the last finished review — or since joining, for
 * someone never reviewed.
 */
function reviewState(list, joiningDate, today) {
  const newest = key => (a, b) => (b[key] || "").localeCompare(a[key] || "");
  const draft = list.filter(r => r.status === "draft").sort(newest("updatedAt"))[0];
  if (draft) return { state: "draft", due: true, reviewId: draft.reviewId, period: draft.period, on: "" };
  const done = list.map(r => ({ ...r, on: (r.submittedAt || r.acknowledgedAt || r.updatedAt || r.createdAt || "").slice(0, 10) })).sort(newest("on"))[0];
  const since = done ? done.on : joiningDate;
  return { state: done ? "done" : "none", due: !since || since < yearBefore(today), reviewId: done?.reviewId || "", period: done?.period || "", on: done?.on || "" };
}

const isOverdue = (g, today) => OPEN_GOAL.has(g.status) && (g.status === "overdue" || (!!g.targetDate && g.targetDate < today));

function byStaff(rows) {
  const map = new Map();
  rows.forEach(r => map.set(r.staffId, [...(map.get(r.staffId) || []), r]));
  return id => map.get(id) || [];
}

async function development({ schoolId, can, today = schoolToday() }) {
  const [team, roles, compliance, reviews, goals] = await Promise.all([
    staffSvc.getAll({ schoolId }),
    roleSvc.getAll(schoolId),
    can.training ? trainingSvc.compliance(schoolId, today) : null,
    can.reviews ? performance.listReviews({ schoolId }) : [],
    can.reviews ? performance.listGoals({ schoolId }) : [],
  ]);
  const roleName = roleNamer(roles);
  const trainingOf = byStaff(compliance?.rows || []), reviewsOf = byStaff(reviews), goalsOf = byStaff(goals);

  const people = team.filter(s => s.active && !LEFT.has(s.employmentStatus)).map(s => {
    const counted = goalsOf(s.staffId).filter(g => g.status !== "cancelled");
    return {
      staffId: s.staffId, name: s.displayName || s.employeeCode, photoUrl: s.photoUrl,
      roleName: roleName(s.role),
      ...(can.training && {
        training: trainingOf(s.staffId).map(t => ({ trainingId: t.trainingId, name: t.trainingName, state: t.state, expiresOn: t.expiresOn || "", waiting: !!t.waiting })),
      }),
      ...(can.reviews && {
        review: reviewState(reviewsOf(s.staffId), s.joiningDate, today),
        goals: { total: counted.length, done: counted.filter(g => g.status === "completed").length, overdue: counted.filter(g => isOverdue(g, today)).length },
      }),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  return { date: today, can, people, trainings: compliance?.trainings || [], toCheck: compliance?.totals.toCheck || 0 };
}

module.exports = { development, reviewState };
