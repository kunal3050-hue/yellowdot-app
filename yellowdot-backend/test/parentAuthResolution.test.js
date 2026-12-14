/**
 * Parent identity resolution inside authMiddleware.authenticate.
 *
 * The gap this closes: journeyAccess.test.js unit-tests requireOwnChild against
 * a hand-built req.user that ALREADY has `student` set, and no other test drives
 * `authenticate` end-to-end for a parent. So the whole suite passed while every
 * parent holding a users/{uid} document authenticated with student=undefined and
 * was then denied by every child-scoped endpoint (403 NO_LINKED_STUDENT).
 *
 * These tests drive the real middleware, with only Firebase itself faked, and
 * assert the invariant that was missing:
 *
 *   role="parent"  ⟹  req.user.student is populated, whichever branch resolved
 *                     the profile — users/{uid}, email fallback, or students.
 */
const test   = require("node:test");
const assert = require("node:assert");

// ── Fake Firestore: doc get/set + where(...).limit(n).get() ──────────────────
// Deliberately minimal. authenticate() uses exactly these calls, and the parent
// lookup depends on `limit`, which the shared _fakeFirestore helper lacks.
function makeFakeFirestore() {
  const store = {};
  const coll  = n => (store[n] = store[n] || new Map());
  const snap  = (id, data) => ({ id, exists: !!data, data: () => data });

  function query(name, filters, lim) {
    return {
      where: (f, op, v) => query(name, [...filters, [f, op, v]], lim),
      limit: n => query(name, filters, n),
      async get() {
        let rows = [...coll(name).entries()]
          .filter(([, d]) => filters.every(([f, , v]) => d[f] === v));
        if (lim != null) rows = rows.slice(0, lim);
        const docs = rows.map(([id, d]) => snap(id, d));
        return { empty: docs.length === 0, size: docs.length, docs };
      },
    };
  }

  const db = {
    collection(name) {
      return {
        doc(id) {
          return {
            id,
            async get() { return snap(id, coll(name).get(id)); },
            async set(data, opts) {
              coll(name).set(id, opts && opts.merge
                ? { ...(coll(name).get(id) || {}), ...data }
                : { ...data });
            },
          };
        },
        where: (f, op, v) => query(name, [[f, op, v]]),
      };
    },
  };

  return {
    db,
    reset(seed = {}) {
      for (const k of Object.keys(store)) delete store[k];
      for (const [name, rows] of Object.entries(seed)) {
        rows.forEach((r, i) => {
          // `_id` lets a test pin the Firestore document id independently of
          // the row's fields — needed to seed a student that has no studentId
          // field at all, where the document id is the only id there is.
          const { _id, ...data } = r;
          coll(name).set(_id || r.userId || r.studentId || `d${i}`, data);
        });
      }
    },
  };
}

const fake     = makeFakeFirestore();
const fakeAuth = { verifyIdToken: async () => ({}) };

// Inject before authMiddleware pulls in firebaseAdmin.
const fbPath = require.resolve("../firebaseAdmin");
require.cache[fbPath] = {
  id: fbPath, filename: fbPath, loaded: true,
  exports: { db: fake.db, auth: fakeAuth, admin: {} },
};

const { authenticate, requireOwnChild } = require("../middleware/authMiddleware");

// ── Harness ──────────────────────────────────────────────────────────────────
function mockRes() {
  return { _status: 200, status(c) { this._status = c; return this; }, json(b) { this.body = b; return this; } };
}

/** Runs the real authenticate() and returns { req, res, nextCalled }. */
async function auth(seed, decoded) {
  fake.reset(seed);
  fakeAuth.verifyIdToken = async () => decoded;
  const req = { headers: { authorization: "Bearer test-token" }, params: {}, query: {}, body: {} };
  const res = mockRes();
  let nextCalled = false;
  await authenticate(req, res, () => { nextCalled = true; });
  return { req, res, nextCalled };
}

const PARENT_EMAIL = "meera@example.com";
const SCHOOL       = "ydseawoods";

const studentByFather = {
  studentId: "YD001", studentName: "Aarav Sharma",
  fatherEmail: PARENT_EMAIL, schoolId: SCHOOL, centerId: "c1",
};
const studentByMother = {
  studentId: "YD002", studentName: "Diya Nair",
  motherEmail: PARENT_EMAIL, schoolId: SCHOOL, centerId: "c1",
};
const parentUserDoc = {
  userId: "uid-parent", email: PARENT_EMAIL, name: "Meera Sharma",
  role: "parent", schoolId: SCHOOL, centerId: "c1", centers: ["c1"],
};
const parentToken = { uid: "uid-parent", email: PARENT_EMAIL, name: "Meera Sharma" };

/** requireOwnChild is what every child-scoped endpoint actually gates on. */
function ownChildPasses(req) {
  let ok = false;
  requireOwnChild(req, mockRes(), () => { ok = true; });
  return ok;
}

/**
 * Run requireOwnChild with a studentId in the query, the way a client that
 * wants a particular child asks for one. Returns what the guard decided:
 * whether it passed, the response it wrote, and the scope it resolved.
 */
function askFor(req, studentId) {
  const res = mockRes();
  let passed = false;
  requireOwnChild({ ...req, params: {}, body: {}, query: { studentId } },
    res, () => { passed = true; });
  return { passed, res };
}

/** The scope requireOwnChild resolved for a request that named no child. */
function scopeOf(req) {
  const target = { ...req, params: {}, body: {}, query: {} };
  requireOwnChild(target, mockRes(), () => {});
  return { ownChildId: target.ownChildId, ownChildIds: target.ownChildIds };
}

// ── 1. Parent with a users/{uid} document ────────────────────────────────────
// The P1 regression. Before the fix this resolved role="parent" with
// student=undefined, because the users/{uid} branch returned before the
// students lookup could run.

test("parent with users/{uid}: child link is attached, not dropped", async () => {
  const { req, nextCalled } = await auth(
    { users: [parentUserDoc], students: [studentByFather] },
    parentToken,
  );

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.student, { studentId: "YD001", studentName: "Aarav Sharma" });
  assert.equal(ownChildPasses(req), true, "requireOwnChild must let a linked parent through");
  assert.equal(req.ownChildId, "YD001");
});

test("parent with users/{uid}: user doc stays authoritative for tenant scoping", async () => {
  // The child link is ADDITIVE — it must not rewrite schoolId/centerId/centers,
  // which the users document has always owned on this path.
  const { req } = await auth(
    {
      users:    [{ ...parentUserDoc, schoolId: "school-from-user-doc", centerId: "centre-from-user-doc", centers: ["centre-from-user-doc"] }],
      students: [{ ...studentByFather, schoolId: "school-from-student", centerId: "centre-from-student" }],
    },
    parentToken,
  );

  assert.equal(req.user.schoolId, "school-from-user-doc");
  assert.equal(req.user.centerId, "centre-from-user-doc");
  assert.deepEqual(req.user.centers, ["centre-from-user-doc"]);
  assert.equal(req.user.student.studentId, "YD001");
});

// ── 2. Parent found by email (users doc under a different uid) ───────────────
// Google sign-in mints a new uid; the email fallback finds the existing profile.

test("parent found by email fallback: child link is attached", async () => {
  const { req, nextCalled } = await auth(
    {
      users:    [{ ...parentUserDoc, userId: "old-password-uid" }],
      students: [studentByFather],
    },
    { uid: "new-google-uid", email: PARENT_EMAIL, name: "Meera Sharma" },
  );

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "parent");
  assert.equal(req.user.userId, "new-google-uid", "req.user carries the CURRENT uid");
  assert.deepEqual(req.user.student, { studentId: "YD001", studentName: "Aarav Sharma" });
  assert.equal(ownChildPasses(req), true);
});

// ── 3 & 4. Parent found by fatherEmail / motherEmail (no users doc) ──────────
// The path that already worked. Pinned so a future change can't regress it.

test("parent found by fatherEmail: resolves with child link", async () => {
  const { req, nextCalled } = await auth({ students: [studentByFather] }, parentToken);

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "parent");
  assert.equal(req.user.schoolId, SCHOOL);
  assert.deepEqual(req.user.student, { studentId: "YD001", studentName: "Aarav Sharma" });
  assert.equal(ownChildPasses(req), true);
});

test("parent found by motherEmail: resolves with child link", async () => {
  const { req, nextCalled } = await auth({ students: [studentByMother] }, parentToken);

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.student, { studentId: "YD002", studentName: "Diya Nair" });
  assert.equal(ownChildPasses(req), true);
});

test("fatherEmail is preferred when both parents share one address", async () => {
  const { req } = await auth(
    { students: [studentByFather, { ...studentByMother, motherEmail: PARENT_EMAIL }] },
    parentToken,
  );
  assert.equal(req.user.student.studentId, "YD001");
});

// ── 5. Mixed-case email ──────────────────────────────────────────────────────
// The token email is lowercased before every lookup; student emails are
// lowercased on write by studentService.

test("mixed-case token email still resolves the child link (no users doc)", async () => {
  const { req } = await auth(
    { students: [studentByFather] },
    { uid: "uid-parent", email: "Meera@Example.COM", name: "Meera Sharma" },
  );

  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.student, { studentId: "YD001", studentName: "Aarav Sharma" });
});

test("mixed-case token email still resolves the child link (with users doc)", async () => {
  const { req } = await auth(
    { users: [parentUserDoc], students: [studentByFather] },
    { uid: "uid-parent", email: "MEERA@example.com", name: "Meera Sharma" },
  );

  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.student, { studentId: "YD001", studentName: "Aarav Sharma" });
});

// ── 6. Parent with no linked student ─────────────────────────────────────────
// Must stay FAIL-CLOSED. Attaching the link may never invent one.

test("parent user doc with no matching student: no student, endpoints still deny", async () => {
  const { req, nextCalled } = await auth(
    { users: [parentUserDoc], students: [{ ...studentByFather, fatherEmail: "someone@else.com" }] },
    parentToken,
  );

  assert.equal(nextCalled, true, "authentication itself still succeeds");
  assert.equal(req.user.role, "parent");
  assert.equal(req.user.student, undefined);
  assert.equal(ownChildPasses(req), false, "requireOwnChild must fail closed");
});

test("no users doc and no matching student: role is unknown, profileMissing set", async () => {
  const { req } = await auth(
    { students: [{ ...studentByFather, fatherEmail: "someone@else.com" }] },
    parentToken,
  );

  assert.equal(req.user.role, "unknown");
  assert.equal(req.user.profileMissing, true);
  assert.deepEqual(req.user.permissions, []);
});

test("token with no email at all: role is unknown, no student", async () => {
  const { req } = await auth({ students: [studentByFather] }, { uid: "uid-parent", name: "Meera" });

  assert.equal(req.user.role, "unknown");
  assert.equal(req.user.student, undefined);
});

// ── 7. Existing staff login is untouched ─────────────────────────────────────

test("staff login: profile resolves unchanged and gains no student link", async () => {
  const { req, nextCalled } = await auth(
    {
      users: [{
        userId: "uid-teacher", email: "tara@school.com", name: "Tara Teacher",
        role: "teacher", schoolId: SCHOOL, centerId: "c1", centers: ["c1"],
      }],
      // A student whose father shares the teacher's address — the lookup must
      // not run for staff at all.
      students: [{ ...studentByFather, fatherEmail: "tara@school.com" }],
    },
    { uid: "uid-teacher", email: "tara@school.com", name: "Tara Teacher" },
  );

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "teacher");
  assert.equal(req.user.schoolId, SCHOOL);
  assert.equal(req.user.centerId, "c1");
  assert.equal(req.user.student, undefined, "staff must never gain a child link");
  assert.ok(req.user.permissions.includes("attendance"));
  assert.equal(ownChildPasses(req), false, "staff still rejected from parent-only endpoints");
});

test("staff login via email fallback: unchanged, and gains no student link", async () => {
  const { req } = await auth(
    {
      users: [{
        userId: "old-uid", email: "tara@school.com", name: "Tara Teacher",
        role: "teacher", schoolId: SCHOOL, centerId: "c1", centers: ["c1"],
      }],
      students: [{ ...studentByFather, fatherEmail: "tara@school.com" }],
    },
    { uid: "new-google-uid", email: "tara@school.com", name: "Tara Teacher" },
  );

  assert.equal(req.user.role, "teacher");
  assert.equal(req.user.userId, "new-google-uid");
  assert.equal(req.user.student, undefined);
});

// ── Auth-level failures are unchanged ────────────────────────────────────────

test("missing Authorization header still 401s before any lookup", async () => {
  const req = { headers: {}, params: {}, query: {}, body: {} };
  const res = mockRes();
  let nextCalled = false;
  await authenticate(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, false);
  assert.equal(res._status, 401);
});

test("an expired token still 401s with TOKEN_EXPIRED", async () => {
  fake.reset({});
  fakeAuth.verifyIdToken = async () => {
    const e = new Error("expired"); e.code = "auth/id-token-expired"; throw e;
  };
  const req = { headers: { authorization: "Bearer stale" }, params: {}, query: {}, body: {} };
  const res = mockRes();
  let nextCalled = false;
  await authenticate(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, false);
  assert.equal(res._status, 401);
  assert.equal(res.body.code, "TOKEN_EXPIRED");
});

// ── 7. Student document with no studentId FIELD ──────────────────────────────
// The regression. `_findLinkedStudent` read `.studentId` straight off the
// document, so a student whose id lives only in the Firestore document id —
// an import, a migration, a seed, a hand-written fixture — matched the query
// and then resolved to `studentId: undefined`. requireOwnChild saw no linked
// id and denied EVERY child-scoped endpoint with NO_LINKED_STUDENT: the
// family's fees, journey, attendance and care.
//
// It was hard to spot from the outside because parentProfileService's own
// copy of this lookup already does `s.studentId || d.id`, so /api/parent/me
// and /api/parent/children kept working throughout — a parent saw a populated
// home screen above a wall of "no student linked".

const studentNoIdField = {
  _id: "stu-001",                       // the document id is the only id
  studentName: "Anvi Patel",
  fatherEmail: PARENT_EMAIL,
  schoolId: SCHOOL, centerId: "c1",
};

test("student with no studentId field: link falls back to the document id", async () => {
  const { req, nextCalled } = await auth(
    { users: [parentUserDoc], students: [studentNoIdField] },
    parentToken,
  );

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.student, { studentId: "stu-001", studentName: "Anvi Patel" });
  assert.equal(ownChildPasses(req), true, "requireOwnChild must let this parent through");
  assert.equal(req.ownChildId, "stu-001");
});

test("student with no studentId field: works on the students-only branch too", async () => {
  // No users/{uid} document — the parent is resolved entirely from the student
  // record, and that branch reads the same link.
  const { req, nextCalled } = await auth({ students: [studentNoIdField] }, parentToken);

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.student, { studentId: "stu-001", studentName: "Anvi Patel" });
  assert.equal(ownChildPasses(req), true);
});

test("student with no studentId field: works on the email-fallback branch too", async () => {
  const { req, nextCalled } = await auth(
    {
      users:    [{ ...parentUserDoc, userId: "old-password-uid" }],
      students: [studentNoIdField],
    },
    { uid: "new-google-uid", email: PARENT_EMAIL, name: "Meera Sharma" },
  );

  assert.equal(nextCalled, true);
  assert.equal(req.user.student.studentId, "stu-001");
  assert.equal(ownChildPasses(req), true);
});

test("a present studentId field still wins over the document id", async () => {
  // The fallback must not override a record that names itself. studentService
  // writes both, and the field is what every other consumer reads.
  const { req } = await auth(
    { users: [parentUserDoc], students: [{ ...studentNoIdField, studentId: "YD001" }] },
    parentToken,
  );

  assert.equal(req.user.student.studentId, "YD001");
  // req.ownChildId is set by requireOwnChild, not by authenticate.
  assert.equal(ownChildPasses(req), true);
  assert.equal(req.ownChildId, "YD001");
});

test("a student with no studentId field is still refused for the wrong parent", async () => {
  // The fallback invents an id where one was missing; it must not invent a LINK.
  const { req } = await auth(
    {
      users:    [parentUserDoc],
      students: [{ ...studentNoIdField, fatherEmail: "someone@else.com" }],
    },
    parentToken,
  );

  assert.equal(req.user.student, undefined);
  assert.equal(ownChildPasses(req), false, "requireOwnChild must still fail closed");
});


// ── 8. A family with more than one child ─────────────────────────────────────
//
// `_findLinkedStudents` used to be limit(1), so `req.user.student` held exactly
// ONE child and requireOwnChild scoped every child-scoped endpoint to it. For
// GET /api/parent/billing that meant a two-child family was shown one child's
// balance as what the household owed — ₹7,000 against ₹14,000 — and any attempt
// to read the sibling came back 403 CHILD_SCOPE_VIOLATION.
//
// parentProfileService's copy of this lookup has always read the full set, which
// is why /api/parent/me listed both children above a balance covering one.
//
// These are the tests that would have caught it, plus the ones that keep the
// widening honest: the set still comes only from the caller's own email link.

const SIBLINGS = [
  { ...studentByFather },                                        // YD001, father
  { ...studentByMother },                                        // YD002, mother
];

test("two children, linked through different parents: BOTH resolve", async () => {
  const { req, nextCalled } = await auth(
    { users: [parentUserDoc], students: SIBLINGS },
    parentToken,
  );

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.students, [
    { studentId: "YD001", studentName: "Aarav Sharma" },
    { studentId: "YD002", studentName: "Diya Nair" },
  ]);
  // `student` stays the first link, because it is what decides the one child a
  // request naming none is scoped to, and several endpoints read it directly.
  assert.deepEqual(req.user.student, { studentId: "YD001", studentName: "Aarav Sharma" });

  assert.deepEqual(scopeOf(req), { ownChildId: "YD001", ownChildIds: ["YD001", "YD002"] });
});

test("two children: both resolve on the students-only branch too", async () => {
  const { req } = await auth({ students: SIBLINGS }, parentToken);

  assert.equal(req.user.role, "parent");
  assert.deepEqual(req.user.students.map(c => c.studentId), ["YD001", "YD002"]);
  // Tenant scoping still comes from the FIRST match, as it did when this
  // lookup returned one record.
  assert.equal(req.user.schoolId, SCHOOL);
  assert.equal(req.user.centerId, "c1");
});

test("two children: both resolve on the email-fallback branch too", async () => {
  const { req } = await auth(
    { users: [{ ...parentUserDoc, userId: "old-password-uid" }], students: SIBLINGS },
    { uid: "new-google-uid", email: PARENT_EMAIL, name: "Meera Sharma" },
  );

  assert.deepEqual(req.user.students.map(c => c.studentId), ["YD001", "YD002"]);
});

test("one parent listed as father on one child and mother on the other: both resolve", async () => {
  // Common in practice, and the case the short-circuit missed entirely: the
  // father query matched, so the mother query never ran.
  const { req } = await auth(
    {
      students: [
        { studentId: "YD001", studentName: "Aarav Sharma", fatherEmail: PARENT_EMAIL, schoolId: SCHOOL, centerId: "c1" },
        { studentId: "YD002", studentName: "Diya Sharma",  motherEmail: PARENT_EMAIL, schoolId: SCHOOL, centerId: "c1" },
      ],
    },
    parentToken,
  );

  assert.deepEqual(req.user.students.map(c => c.studentId), ["YD001", "YD002"]);
  assert.deepEqual(scopeOf(req).ownChildIds, ["YD001", "YD002"]);
});

test("one child carrying the address in BOTH fields is counted once", async () => {
  const { req } = await auth(
    {
      students: [{
        studentId: "YD001", studentName: "Aarav Sharma",
        fatherEmail: PARENT_EMAIL, motherEmail: PARENT_EMAIL,
        schoolId: SCHOOL, centerId: "c1",
      }],
    },
    parentToken,
  );

  assert.deepEqual(req.user.students.map(c => c.studentId), ["YD001"]);
  assert.deepEqual(scopeOf(req).ownChildIds, ["YD001"]);
});

test("a sibling can now be asked for by id, and resolves to that sibling", async () => {
  const { req } = await auth({ users: [parentUserDoc], students: SIBLINGS }, parentToken);

  const asked = { ...req, params: {}, body: {}, query: { studentId: "YD002" } };
  let passed = false;
  requireOwnChild(asked, mockRes(), () => { passed = true; });

  assert.equal(passed, true, "a parent's own second child is not a scope violation");
  assert.equal(asked.ownChildId, "YD002", "and the request is scoped to the child asked for");
  assert.deepEqual(asked.ownChildIds, ["YD001", "YD002"]);
});

// ── 9. The widening must not reach another family ────────────────────────────
// The membership test replaced an equality test. It must still be a test
// against THIS account's own children and nothing else.

test("another family's child is still refused, even with two of our own linked", async () => {
  const { req } = await auth(
    {
      users: [parentUserDoc],
      students: [
        ...SIBLINGS,
        // Same school, same centre, a different family.
        { studentId: "YD900", studentName: "Someone Else", fatherEmail: "other@example.com", schoolId: SCHOOL, centerId: "c1" },
      ],
    },
    parentToken,
  );

  assert.deepEqual(req.user.students.map(c => c.studentId), ["YD001", "YD002"],
    "a neighbour's child must not enter the set");

  const { passed, res } = askFor(req, "YD900");
  assert.equal(passed, false);
  assert.equal(res._status, 403);
  assert.equal(res.body.code, "CHILD_SCOPE_VIOLATION");
});

test("a child nobody is linked to is refused as well", async () => {
  const { req } = await auth({ users: [parentUserDoc], students: SIBLINGS }, parentToken);

  const { passed, res } = askFor(req, "YD404");
  assert.equal(passed, false);
  assert.equal(res.body.code, "CHILD_SCOPE_VIOLATION");
});

test("an id in the body or the path is checked the same way as one in the query", async () => {
  const { req } = await auth({ users: [parentUserDoc], students: SIBLINGS }, parentToken);

  for (const shape of [
    { params: { studentId: "YD900" }, query: {}, body: {} },
    { params: { id: "YD900" },        query: {}, body: {} },
    { params: {}, query: {}, body: { studentId: "YD900" } },
  ]) {
    const res = mockRes();
    let passed = false;
    requireOwnChild({ ...req, ...shape }, res, () => { passed = true; });
    assert.equal(passed, false, `${JSON.stringify(shape)} should be refused`);
    assert.equal(res.body.code, "CHILD_SCOPE_VIOLATION");
  }
});

// ── 10. The shapes that must keep working ────────────────────────────────────

test("a one-child family resolves exactly as it did: one link, one id of scope", async () => {
  const { req } = await auth({ users: [parentUserDoc], students: [studentByFather] }, parentToken);

  assert.deepEqual(req.user.student, { studentId: "YD001", studentName: "Aarav Sharma" });
  assert.deepEqual(req.user.students, [{ studentId: "YD001", studentName: "Aarav Sharma" }]);
  assert.deepEqual(scopeOf(req), { ownChildId: "YD001", ownChildIds: ["YD001"] });
});

test("a req.user carrying only `student` still resolves — no session is locked out", async () => {
  // A cached session, or any caller built before the middleware set both. The
  // guard falls back to the single link rather than reading an absent set and
  // denying a parent their own child.
  const req = {
    user: { role: "parent", userId: "u-parent", student: { studentId: "YD001" } },
    params: {}, query: {}, body: {},
  };
  assert.equal(ownChildPasses(req), true);
  assert.equal(req.ownChildId, "YD001");
  assert.deepEqual(req.ownChildIds, ["YD001"]);
});

test("a bypass role passes through with NO child resolved, as endpoints expect", async () => {
  // developer / super_admin see all, so requireOwnChild returns before
  // resolving anything. Several parent endpoints read an unset ownChildId as
  // "no child resolved" and ask the caller to name one; that must not change.
  for (const role of ["developer", "super_admin"]) {
    const req = { user: { role, userId: `u-${role}` }, params: {}, query: { studentId: "YD900" }, body: {} };
    assert.equal(ownChildPasses(req), true, `${role} must pass unrestricted`);
    assert.equal(req.ownChildId, undefined);
    assert.equal(req.ownChildIds, undefined);
  }
});

test("a parent with an empty students array still fails closed", async () => {
  const req = {
    user: { role: "parent", userId: "u-parent", students: [] },
    params: {}, query: {}, body: {},
  };
  const res = mockRes();
  let passed = false;
  requireOwnChild(req, res, () => { passed = true; });

  assert.equal(passed, false);
  assert.equal(res.body.code, "NO_LINKED_STUDENT");
});

test("a students array of malformed links fails closed rather than scoping to undefined", async () => {
  const req = {
    user: { role: "parent", userId: "u-parent", students: [{ studentName: "No id" }, null] },
    params: {}, query: {}, body: {},
  };
  const res = mockRes();
  let passed = false;
  requireOwnChild(req, res, () => { passed = true; });

  assert.equal(passed, false);
  assert.equal(res.body.code, "NO_LINKED_STUDENT");
});

test("siblings with no studentId field resolve by document id, both of them", async () => {
  const { req } = await auth(
    {
      users: [parentUserDoc],
      students: [
        { _id: "stu-001", studentName: "Anvi Patel", fatherEmail: PARENT_EMAIL, schoolId: SCHOOL, centerId: "c1" },
        { _id: "stu-002", studentName: "Ved Patel",  motherEmail: PARENT_EMAIL, schoolId: SCHOOL, centerId: "c1" },
      ],
    },
    parentToken,
  );

  assert.deepEqual(req.user.students, [
    { studentId: "stu-001", studentName: "Anvi Patel" },
    { studentId: "stu-002", studentName: "Ved Patel" },
  ]);
  assert.deepEqual(scopeOf(req).ownChildIds, ["stu-001", "stu-002"]);
});

test("staff still gain no child links at all, however many students share the address", async () => {
  const { req } = await auth(
    {
      users: [{
        userId: "uid-teacher", email: "tara@school.com", name: "Tara Teacher",
        role: "teacher", schoolId: SCHOOL, centerId: "c1", centers: ["c1"],
      }],
      students: [
        { ...studentByFather, fatherEmail: "tara@school.com" },
        { ...studentByMother, motherEmail: "tara@school.com" },
      ],
    },
    { uid: "uid-teacher", email: "tara@school.com", name: "Tara Teacher" },
  );

  assert.equal(req.user.role, "teacher");
  assert.equal(req.user.student, undefined);
  assert.equal(req.user.students, undefined);
  assert.equal(ownChildPasses(req), false);
});
