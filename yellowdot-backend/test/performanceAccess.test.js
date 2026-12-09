/**
 * performanceAccess.test.js — Performance · who can read whose records
 *
 * staff-performance is the self-service key. Before this test every read was
 * guarded by that key alone and returned the whole school, including parent
 * feedback (with parent names) and per-person timelines and AI summaries.
 *
 * Asserted here:
 *   1. School-wide and parent-feedback reads need staff-performance-manage.
 *   2. Reviews, goals, awards and promotions answer a non-manager with only
 *      their own records — whatever staffId they ask for — and never a draft
 *      review. Managers still see everyone, filtered as they ask.
 *   3. A single review is visible to its subject (unless draft) or a manager.
 */

const test   = require("node:test");
const assert = require("node:assert");
const router   = require("../routes/performanceRoutes");
const svc      = require("../services/performanceService");
const staffSvc = require("../services/staffService");

// ── Harness (same shape as payrollAccess.test.js) ────────────────────────────

function mockRes() {
  return {
    _status: 200,
    status(c) { this._status = c; return this; },
    json(b)   { this.body = b; return this; },
  };
}

function layerFor(path, method = "get") {
  const layer = router.stack.find(l => l.route && l.route.path === path && l.route.methods[method]);
  assert.ok(layer, `no ${method.toUpperCase()} ${path} on the performance router`);
  return layer;
}

async function runChain(layer, req) {
  const res = mockRes();
  const handles = layer.route.stack.map(l => l.handle).slice(1);   // skip authenticate
  let i = 0;
  let reachedHandler = false;
  async function dispatch() {
    if (i >= handles.length) { reachedHandler = true; return; }
    const handle = handles[i++];
    let calledNext = false;
    const maybe = handle(req, res, () => { calledNext = true; });
    if (maybe && typeof maybe.then === "function") await maybe;
    if (calledNext) await dispatch();
  }
  await dispatch();
  return { res, reachedHandler };
}

const TEACHER = { role: "teacher", userId: "u-teacher", permissions: ["staff-performance"] };
const MANAGER = { role: "admin",   userId: "u-admin",   permissions: ["staff-performance", "staff-performance-manage"] };

function reqFor(user, extra = {}) {
  return { user: { schoolId: "school-a", centerId: "centre-1", ...user }, params: {}, query: {}, body: {}, ...extra };
}

async function withStubs(stubs, fn) {
  const saved = [];
  for (const [obj, name, impl] of stubs) { saved.push([obj, name, obj[name]]); obj[name] = impl; }
  try { return await fn(); }
  finally { for (const [obj, name, orig] of saved) obj[name] = orig; }
}

const linkedAsTeacher = [staffSvc, "getByLinkedUserId", async () => ({ staffId: "s-teacher" })];

// ── 1. Manager-only reads ────────────────────────────────────────────────────

const MANAGER_ONLY = [
  "/api/parent-feedback",
  "/api/parent-feedback/staff/:staffId/summary",
  "/api/performance-timeline/:staffId",
  "/api/performance-dashboard",
  "/api/performance-ai-summary/:staffId",
];

test("a teacher cannot read parent feedback, timelines, AI summaries or the dashboard", async () => {
  for (const path of MANAGER_ONLY) {
    // Even for their own staffId: these quote parent names and ratings.
    const { res, reachedHandler } = await runChain(layerFor(path), reqFor(TEACHER, { params: { staffId: "s-teacher" } }));
    assert.equal(res._status, 403, `teacher must get 403 on GET ${path}`);
    assert.equal(reachedHandler, false);
  }
});

test("a manager gets past the guard on every manager-only read", async () => {
  for (const path of MANAGER_ONLY) {
    const layer = layerFor(path);
    const guards = { route: { stack: layer.route.stack.slice(0, -1) } };
    const { res, reachedHandler } = await runChain(guards, reqFor(MANAGER));
    assert.equal(res._status, 200, `manager blocked on GET ${path}`);
    assert.equal(reachedHandler, true);
  }
});

// ── 2. Self-scoped lists ─────────────────────────────────────────────────────

const LISTS = [
  ["/api/performance-reviews", "listReviews",    "reviews"],
  ["/api/performance-goals",   "listGoals",      "goals"],
  ["/api/staff-awards",        "listAwards",     "awards"],
  ["/api/staff-promotions",    "listPromotions", "promotions"],
];

for (const [path, method] of LISTS) {
  test(`GET ${path}: a teacher gets only their own, whatever staffId they ask for`, async () => {
    let askedFor = "unset";
    await withStubs([linkedAsTeacher, [svc, method, async (q) => { askedFor = q.staffId; return []; }]], async () => {
      const { res } = await runChain(layerFor(path), reqFor(TEACHER, { query: { staffId: "s-someone-else" } }));
      assert.equal(res._status, 200);
      assert.equal(askedFor, "s-teacher", "the query must be pinned to the caller's own staffId");

      const all = await runChain(layerFor(path), reqFor(TEACHER));
      assert.equal(all.res._status, 200);
      assert.equal(askedFor, "s-teacher", "no staffId must not mean everyone");
    });
  });

  test(`GET ${path}: a manager still reads everyone, or the staffId they ask for`, async () => {
    let askedFor = "unset";
    await withStubs([[svc, method, async (q) => { askedFor = q.staffId; return []; }]], async () => {
      await runChain(layerFor(path), reqFor(MANAGER));
      assert.equal(askedFor, undefined);
      await runChain(layerFor(path), reqFor(MANAGER, { query: { staffId: "s-x" } }));
      assert.equal(askedFor, "s-x");
    });
  });
}

test("a teacher never sees their own draft reviews in the list", async () => {
  const rows = [
    { reviewId: "r1", staffId: "s-teacher", status: "draft" },
    { reviewId: "r2", staffId: "s-teacher", status: "submitted" },
  ];
  await withStubs([linkedAsTeacher, [svc, "listReviews", async () => rows]], async () => {
    const { res } = await runChain(layerFor("/api/performance-reviews"), reqFor(TEACHER));
    assert.deepEqual(res.body.reviews.map(r => r.reviewId), ["r2"]);
  });
});

test("a teacher with no linked staff record gets 404, not the school", async () => {
  await withStubs([[staffSvc, "getByLinkedUserId", async () => null], [svc, "listGoals", async () => { throw new Error("must not query"); }]], async () => {
    const { res } = await runChain(layerFor("/api/performance-goals"), reqFor(TEACHER));
    assert.equal(res._status, 404);
  });
});

// ── 3. Single review ─────────────────────────────────────────────────────────

test("GET /api/performance-reviews/:id: subject sees a submitted review; not a colleague's, not a draft", async () => {
  const reviews = {
    own:   { reviewId: "own",   staffId: "s-teacher", status: "submitted", schoolId: "school-a", tenantId: "school-a" },
    draft: { reviewId: "draft", staffId: "s-teacher", status: "draft",     schoolId: "school-a", tenantId: "school-a" },
    other: { reviewId: "other", staffId: "s-someone", status: "submitted", schoolId: "school-a", tenantId: "school-a" },
  };
  const layer = layerFor("/api/performance-reviews/:id");
  await withStubs([linkedAsTeacher, [svc, "getReview", async (id) => reviews[id]]], async () => {
    const at = async (user, id) => (await runChain(layer, reqFor(user, { params: { id } }))).res._status;
    assert.equal(await at(TEACHER, "own"),   200);
    assert.equal(await at(TEACHER, "draft"), 404);
    assert.equal(await at(TEACHER, "other"), 404);
    assert.equal(await at(MANAGER, "other"), 200);
    assert.equal(await at(MANAGER, "draft"), 200);
  });
});
