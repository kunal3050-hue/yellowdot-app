/**
 * settingsPerSchool.test.js — /api/settings belongs to one school
 *
 * The `settings` collection was served whole to anyone signed in, and an admin
 * could write any document in it. So a parent received billing details, and one
 * school's admin could overwrite another school's fee rules. These run the real
 * routes in server.js; only `authenticate` is replaced, so a header picks the
 * caller, and Firestore is the in-memory fake.
 */
process.env.SCHOOL_ID = "legacy-school";

const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection     = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch          = fake.batch;

const CALLERS = {
  legacyAdmin: { userId: "a0", role: "admin",        schoolId: "legacy-school", permissions: ["settings"] },
  adminA:      { userId: "a1", role: "admin",        schoolId: "A", permissions: ["settings"] },
  adminB:      { userId: "b1", role: "admin",        schoolId: "B", permissions: ["settings"] },
  centerAdmin: { userId: "c1", role: "center_admin", schoolId: "A", permissions: ["settings"] },
  teacherA:    { userId: "t1", role: "teacher",      schoolId: "A", permissions: ["attendance"] },
  parentA:     { userId: "p1", role: "parent",       schoolId: "A", permissions: [] },
  // Even a parent wrongly granted the page must not get the full settings.
  oddParent:   { userId: "p2", role: "parent",       schoolId: "A", permissions: ["settings", "*"] },
  unknown:     { userId: "u1", role: "unknown",      schoolId: "legacy-school", permissions: [] },
};
const authMiddleware = require("../middleware/authMiddleware");
authMiddleware.authenticate = (req, res, next) => {
  req.user = CALLERS[req.headers["x-as"]];
  return req.user ? next() : res.status(401).json({ error: "Authentication required." });
};

const app      = require("../server.js");
const settings = require("../services/settingsService");
const billing  = require("../services/billingService");
const reels    = require("../services/reelService");

const doc = id => db.collection("settings").doc(id);
const stored = async id => { const s = await doc(id).get(); return s.exists ? s.data() : null; };

let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;

  // As production holds them: unscoped sections plus other services' documents.
  await doc("school").set({ name: "Legacy School", phone: "111" });
  await doc("branding").set({ logoUrl: "https://cdn.example/legacy.png" });
  await doc("billing").set({ upiId: "legacy@bank" });
  await doc("feeRules_A").set({ lateFee: 5 });
  await doc("tallyExport_A").set({ ledger: "Cash" });
});
test.after(() => { server.closeAllConnections?.(); server.close(); });

async function call(as, method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { "x-as": as, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const get = as => call(as, "GET", "/api/settings");
const put = (as, section, data) => call(as, "PUT", `/api/settings/${section}`, { data });

test("two schools do not see or change each other's settings", async () => {
  assert.equal((await put("adminA", "school", { name: "School A", phone: "123" })).status, 200);
  assert.equal((await put("adminB", "school", { name: "School B" })).status, 200);

  const a = (await get("adminA")).body;
  const b = (await get("adminB")).body;
  assert.equal(a.school.name, "School A");
  assert.equal(a.school.phone, "123");
  assert.equal(b.school.name, "School B");
  assert.equal(b.school.phone, undefined);
  assert.doesNotMatch(JSON.stringify([a, b]), /Legacy|legacy/, "the old shared documents reach only their own school");
});

test("a schoolId in the request does not choose the school", async () => {
  await put("adminB", "school", { motto: "x", schoolId: "A" });
  assert.equal((await stored("school_B")).schoolId, "B");
  assert.equal((await stored("school_A")).motto, undefined);
  const res = await call("adminB", "GET", "/api/settings?schoolId=A");
  assert.equal(res.body.school.name, "School B");
});

test("nobody receives billing, fee rules or Tally documents here", async () => {
  for (const as of ["legacyAdmin", "adminA", "adminB", "centerAdmin", "teacherA", "parentA"]) {
    const res = await get(as);
    assert.equal(res.status, 200, as);
    for (const key of Object.keys(res.body)) assert.ok(settings.SECTIONS.includes(key), `${as} received ${key}`);
  }
});

test("parents and teachers get only the school's name and logo", async () => {
  await put("adminA", "branding", { logoUrl: "https://cdn.example/a.png", reportHeader: "A Header", accentColor: "#111111" });
  await put("adminA", "notifications", { feeReminderEmail: "true" });
  for (const as of ["parentA", "teacherA", "oddParent"]) {
    assert.deepEqual((await get(as)).body, {
      school:   { name: "School A" },
      branding: { reportHeader: "A Header", logoUrl: "https://cdn.example/a.png" },
    }, as);
  }
  const full = (await get("centerAdmin")).body;
  assert.equal(full.school.phone, "123");
  assert.equal(full.notifications.feeReminderEmail, "true");
});

test("an account that is not registered gets nothing", async () => {
  assert.equal((await get("unknown")).status, 403);
});

test("an unknown section is refused and nothing is written", async () => {
  for (const section of ["billing", "billingAutoRun", "cctv_parent", "feeRules_A", "tallyExport_A", "school_A", "users", "fees", "constructor"]) {
    const before = await stored(section);
    const res = await put("adminB", section, { upiId: "evil@bank", lateFee: 0 });
    assert.equal(res.status, 400, section);
    assert.equal(res.body.code, "UNKNOWN_SECTION", section);
    assert.deepEqual(await stored(section), before, section);
  }
  await assert.rejects(() => settings.saveSection("B", "billing", {}), { code: "UNKNOWN_SECTION" });
});

test("only admins save, and only an object", async () => {
  for (const as of ["parentA", "teacherA", "centerAdmin"]) {
    assert.equal((await put(as, "school", { name: "No" })).status, 403, as);
  }
  assert.equal((await put("adminA", "school", ["x"])).status, 400);
  assert.equal((await put("adminA", "school", "x")).status, 400);
});

test("the original school keeps its settings, including after a partial save", async () => {
  assert.equal((await get("legacyAdmin")).body.school.name, "Legacy School");
  await put("legacyAdmin", "school", { phone: "222" });
  const s = (await get("legacyAdmin")).body;
  assert.equal(s.school.name, "Legacy School", "an unsaved field still comes from the old document");
  assert.equal(s.school.phone, "222");
  assert.equal(s.branding.logoUrl, "https://cdn.example/legacy.png");
  await put("legacyAdmin", "school", { name: "" });
  assert.equal((await get("legacyAdmin")).body.school.name, "", "a cleared field stays cleared");
  await put("legacyAdmin", "school", { name: "Legacy School" });
  assert.equal((await stored("school")).phone, "111", "the old document is left as it was");
});

test("letterheads and reels use the school they are for", async () => {
  const a = await billing.getLetterhead({ schoolId: "A" });
  assert.equal(a.name, "A Header");
  assert.equal(a.logo, "https://cdn.example/a.png");
  const b = await billing.getLetterhead({ schoolId: "B" });
  assert.equal(b.name, "School B");
  assert.equal(b.logo, "");
  assert.equal((await billing.getLetterhead({ schoolId: "legacy-school" })).name, "Legacy School");

  assert.equal(await reels.schoolName("A"), "School A");
  assert.equal(await reels.schoolName("B"), "School B");
  let fetched = "";
  const fetchImpl = async url => { fetched = url; return { ok: false }; };
  await reels.logo("B", { fetchImpl });
  assert.equal(fetched, "", "a school with no logo does not borrow another's");
  await reels.logo("A", { fetchImpl });
  assert.equal(fetched, "https://cdn.example/a.png");
});

test("reading without a school is an error, not everyone's settings", async () => {
  await assert.rejects(() => settings.getAllSettings(), /schoolId is required/);
});
