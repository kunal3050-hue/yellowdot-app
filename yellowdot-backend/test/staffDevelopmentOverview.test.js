/** Training & Reviews: one row per person; the half the caller may not open is not sent. */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const { development, reviewState } = require("../services/staffDevelopmentOverviewService");
const training = require("../services/trainingService");

const RUN = `sdev${Date.now()}${Math.floor(Math.random() * 1000)}`;
const TODAY = "2026-12-31";
const id = k => `${RUN}-${k}`;
const put = (col, k, d) => db.collection(col).doc(id(k)).set({ schoolId: RUN, ...d });
const read = can => development({ schoolId: RUN, can, today: TODAY });

test.before(async () => {
  const staff = (k, f = {}) => put("staff", k, { staffId: id(k), active: true, employmentStatus: "active", firstName: k, displayName: k, role: "teacher", ...f });
  await staff("asha"); await staff("dev"); await staff("gone", { active: false, employmentStatus: "resigned" });
  await db.collection("staff").doc(id("other")).set({ schoolId: `${RUN}-2`, staffId: id("other"), active: true, employmentStatus: "active", displayName: "other" });
  await training.createTraining(RUN, { name: "First aid", requiredFor: { everyone: true, roles: [], designationIds: [] } }, { id: "t", name: "t" });
  await put("performanceReviews", "r1", { staffId: id("asha"), period: "Q3-2026", status: "acknowledged", updatedAt: "2026-10-01" });
  await put("performanceReviews", "r2", { staffId: id("asha"), period: "FY-2026", status: "draft", updatedAt: "2026-12-01" });
  const goal = (k, status, targetDate) => put("performanceGoals", k, { staffId: id("asha"), title: k, status, targetDate });
  await goal("g1", "completed", "2026-01-01"); await goal("g2", "in_progress", "2026-12-30");
  await goal("g3", "in_progress", TODAY); await goal("g4", "cancelled", "2026-01-01");
});

test("each person's training, newest review and goals; leavers and other schools are not listed", async () => {
  const d = await read({ training: true, reviews: true });
  assert.deepEqual(d.people.map(p => p.name), ["asha", "dev"]);
  const [asha, dev] = d.people;
  assert.equal(asha.training[0].state, "missing");
  assert.deepEqual([asha.review.state, asha.review.period, asha.review.due], ["draft", "FY-2026", true]);
  assert.deepEqual(asha.goals, { total: 3, done: 1, overdue: 1 });
  assert.equal(dev.review.state, "none");
  assert.equal(dev.roleName, "Teacher");
});

test("a review is due a year after the last finished one, or after joining", () => {
  const done = submittedAt => [{ reviewId: "r", status: "submitted", submittedAt }];
  assert.equal(reviewState(done("2026-10-03T05:00:00Z"), "", TODAY).due, false);
  assert.equal(reviewState(done("2025-10-03T05:00:00Z"), "", TODAY).due, true);
  assert.equal(reviewState([], "2026-06-01", TODAY).due, false);
  assert.equal(reviewState([], "2024-06-01", TODAY).due, true);
  assert.equal(reviewState([], "", TODAY).due, true);
});

test("a half the caller may not open is not sent", async () => {
  const t = (await read({ training: true })).people[0];
  assert.ok(t.training && !("review" in t) && !("goals" in t));
  const r = (await read({ reviews: true })).people[0];
  assert.ok(r.goals && !("training" in r));
});
