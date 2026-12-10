/**
 * "Which employee is this caller?" has to survive a Google sign-in.
 *
 * When someone with a password account signs in with Google, Firebase mints a
 * new uid and authMiddleware writes a mirror login, users/{googleUid}, with
 * aliasOf pointing at the original profile. Staff records stay linked to the
 * ORIGINAL uid (that is what invite and link-user write). Every self-service
 * lookup used to search staff by req.user.userId — the mirror's uid — so it
 * missed, and my payslips, my reviews, my leave and self check-in all answered
 * "no staff record linked to your login".
 *
 * req.user now carries accountId (the original), and staffService.getForUser
 * matches either id.
 */
const test   = require("node:test");
const assert = require("node:assert");

// ── Firestore stand-in with ==, in and limit ────────────────────────────────
const store = {};
const coll  = n => (store[n] = store[n] || new Map());
const snap  = (id, data) => ({ id, exists: !!data, data: () => data });
function query(name, filters, lim) {
  return {
    where: (f, op, v) => query(name, [...filters, [f, op, v]], lim),
    limit: n => query(name, filters, n),
    orderBy: () => query(name, filters, lim),
    async get() {
      let rows = [...coll(name).entries()].filter(([, d]) => filters.every(([f, op, v]) =>
        op === "in" ? v.includes(d[f]) : d[f] === v));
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
            coll(name).set(id, opts && opts.merge ? { ...(coll(name).get(id) || {}), ...data } : { ...data });
          },
        };
      },
      where: (f, op, v) => query(name, [[f, op, v]]),
    };
  },
};
function reset(seed = {}) {
  for (const k of Object.keys(store)) delete store[k];
  for (const [name, rows] of Object.entries(seed)) for (const [id, d] of Object.entries(rows)) coll(name).set(id, d);
}

const fakeAuth = { verifyIdToken: async () => ({}) };
const fbPath = require.resolve("../firebaseAdmin");
require.cache[fbPath] = { id: fbPath, filename: fbPath, loaded: true, exports: { db, auth: fakeAuth, admin: {} } };

const { authenticate } = require("../middleware/authMiddleware");
const staffSvc         = require("../services/staffService");

const ORIGINAL = "uid-password-original";
const GOOGLE   = "uid-google-mirror";
const EMAIL    = "teacher.one@example.test";

const profile = { userId: ORIGINAL, email: EMAIL, name: "Teacher One", role: "teacher", schoolId: "s1", centerId: "c1", status: "active" };
const staffLinkedToOriginal = { staffId: "st-1", schoolId: "s1", firstName: "Teacher", lastName: "One", linkedUserId: ORIGINAL, status: "active" };

async function signIn(uid) {
  fakeAuth.verifyIdToken = async () => ({ uid, email: EMAIL });
  const req = { headers: { authorization: "Bearer t" } };
  const res = { status() { return this; }, json(b) { this.body = b; return this; } };
  let nexted = false;
  await authenticate(req, res, () => { nexted = true; });
  await new Promise(r => setImmediate(r));   // mirror write is fire-and-forget
  return { req, nexted };
}

test("first Google sign-in (email fallback): accountId is the original profile", async () => {
  reset({ users: { [ORIGINAL]: profile } });
  const { req, nexted } = await signIn(GOOGLE);
  assert.ok(nexted);
  assert.equal(req.user.userId, GOOGLE);
  assert.equal(req.user.accountId, ORIGINAL);
});

test("later Google sign-ins (mirror doc): accountId still points at the original", async () => {
  reset({ users: { [ORIGINAL]: profile } });
  await signIn(GOOGLE);                       // writes the mirror
  assert.equal(coll("users").get(GOOGLE).aliasOf, ORIGINAL);
  const { req } = await signIn(GOOGLE);       // now resolves by uid, path 1
  assert.equal(req.user.userId, GOOGLE);
  assert.equal(req.user.accountId, ORIGINAL);
});

test("an ordinary sign-in: accountId equals userId", async () => {
  reset({ users: { [ORIGINAL]: profile } });
  const { req } = await signIn(ORIGINAL);
  assert.equal(req.user.userId, ORIGINAL);
  assert.equal(req.user.accountId, ORIGINAL);
});

test("getForUser finds the staff record for a mirrored login", async () => {
  reset({ staff: { "st-1": staffLinkedToOriginal } });
  const found = await staffSvc.getForUser({ userId: GOOGLE, accountId: ORIGINAL }, "s1");
  assert.ok(found, "a Google sign-in must find the employee linked to the original login");
  assert.equal(found.staffId, "st-1");
});

test("the old lookup by userId alone is what missed", async () => {
  reset({ staff: { "st-1": staffLinkedToOriginal } });
  assert.equal(await staffSvc.getByLinkedUserId(GOOGLE, "s1"), null);
});

test("getForUser finds a record linked to the mirror uid itself", async () => {
  reset({ staff: { "st-1": { ...staffLinkedToOriginal, linkedUserId: GOOGLE } } });
  const found = await staffSvc.getForUser({ userId: GOOGLE, accountId: ORIGINAL }, "s1");
  assert.equal(found && found.staffId, "st-1");
});

test("getForUser stays inside the caller's school", async () => {
  reset({ staff: { "st-1": { ...staffLinkedToOriginal, schoolId: "other" } } });
  assert.equal(await staffSvc.getForUser({ userId: GOOGLE, accountId: ORIGINAL }, "s1"), null);
});

test("getForUser works for requests built without accountId", async () => {
  // platform and dev paths in authMiddleware build req.user without it
  reset({ staff: { "st-1": staffLinkedToOriginal } });
  const found = await staffSvc.getForUser({ userId: ORIGINAL }, "s1");
  assert.equal(found && found.staffId, "st-1");
  assert.equal(await staffSvc.getForUser({ userId: "someone-else" }, "s1"), null);
  assert.equal(await staffSvc.getForUser(null, "s1"), null);
});

test("isLinkedTo accepts the original or the mirror, nobody else", () => {
  const s = staffLinkedToOriginal;
  assert.equal(staffSvc.isLinkedTo(s, { userId: GOOGLE, accountId: ORIGINAL }), true);
  assert.equal(staffSvc.isLinkedTo(s, { userId: ORIGINAL }), true);
  assert.equal(staffSvc.isLinkedTo(s, { userId: "x", accountId: "y" }), false);
  assert.equal(staffSvc.isLinkedTo({ ...s, linkedUserId: "" }, { userId: "", accountId: "" }), false);
});
