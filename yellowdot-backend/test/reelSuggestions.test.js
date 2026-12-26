/**
 * reelSuggestions.test.js — reel ideas from Child Journey, guarded by consent
 *
 * Photo consent comes from the admission form, so a photo is offered unless a
 * child tagged in it has a parent who said no in the app (declined the photo
 * form, or answered no to its social media question). Staff-only entries
 * never. The media route applies the same rule and is school-scoped.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch = fake.batch;

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const PAGE = ["reel-maker"];
const CALLERS = {
  owner:  { userId: "o1", name: "Omar", role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: { reels: { view: true, create: true, edit: true, delete: true } } },
  viewer: { userId: "v1", name: "Vee",  role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: { reels: { view: true } } },
  other:  { userId: "x1", name: "Xav",  role: "center_owner", schoolId: "S2", permissions: PAGE, roleMatrix: { reels: { view: true, create: true } } },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
const files = new Map();
stub("services/privateFileStore.js", {
  save: async (p, b) => { files.set(p, b); }, read: async p => files.get(p), remove: async p => { files.delete(p); },
});

const app = express();
app.use(express.json());
app.use(require("../routes/reelRoutes"));
const ideas = require("../services/reelSuggestionService");

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());
const get = async (who, url) => {
  const res = await fetch(base + url, { headers: { "x-test-user": who } });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, body: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};

const url = name => `https://firebasestorage.googleapis.com/v0/b/b/o/journey%2Fmedia%2F${name}?alt=media&token=t`;
const today = require("../utils/schoolDate").schoolToday();
const daysAgo = n => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

async function put(col, id, doc) { await db.collection(col).doc(id).set(doc); }

async function seed() {
  // children: a, b cleared; c agreed to the form but said no to social media; d declined; e never answered
  await put("consentForms", "f-old", { schoolId: "S1", category: "photo", status: "closed", publishedAt: "2026-01-01",
    questions: [{ id: "q1", type: "yes_no", label: "Photos of my child may appear on the school's social media and website" }] });
  await put("consentForms", "f-new", { schoolId: "S1", category: "photo", status: "published", publishedAt: "2026-06-01",
    questions: [{ id: "q9", type: "text", label: "Anything else" }, { id: "q2", type: "yes_no", label: "Photos on our website and social media" }] });
  await put("consentForms", "f-trip", { schoolId: "S1", category: "trip", status: "published", publishedAt: "2026-07-01",
    questions: [{ id: "q1", type: "yes_no", label: "Social media photos of the trip" }] });
  await put("consentResponses", "f-new__a", { formId: "f-new", schoolId: "S1", studentId: "a", decision: "agreed", answers: { q2: "yes" } });
  await put("consentResponses", "f-new__b", { formId: "f-new", schoolId: "S1", studentId: "b", decision: "agreed", answers: { q2: "yes" } });
  await put("consentResponses", "f-new__c", { formId: "f-new", schoolId: "S1", studentId: "c", decision: "agreed", answers: { q2: "no" } });
  // c said yes on the OLD form, but the newer form decides
  await put("consentResponses", "f-old__c", { formId: "f-old", schoolId: "S1", studentId: "c", decision: "agreed", answers: { q1: "yes" } });
  await put("consentResponses", "f-new__d", { formId: "f-new", schoolId: "S1", studentId: "d", decision: "declined", answers: {} });
  // a trip form saying yes does not count
  await put("consentResponses", "f-trip__e", { formId: "f-trip", schoolId: "S1", studentId: "e", decision: "agreed", answers: { q1: "yes" } });

  const entry = (id, studentId, media, date, extra = {}) => put("journeyEntries", id, { schoolId: "S1", studentId, kind: "photo", mediaUrl: url(media), date, visibility: "all_parents", ...extra });
  await entry("j1", "a", "p1.jpg", daysAgo(1));
  await entry("j2", "b", "p1.jpg", daysAgo(1));           // p1: a + b → usable
  await entry("j3", "a", "p2.jpg", daysAgo(2));
  await entry("j4", "c", "p2.jpg", daysAgo(2));           // p2: a + c → held (c said no)
  await entry("j5", "b", "p3.jpg", daysAgo(3));           // usable
  await entry("j6", "a", "p4.jpg", daysAgo(4), { visibility: "staff_only" });   // held
  await entry("j7", "e", "p5.jpg", daysAgo(1));           // usable (no answer: admission consent stands)
  await entry("j8", "a", "v1.mp4", daysAgo(2), { kind: "video", durationSec: 12 });   // usable
  await entry("j9", "b", "p6.jpg", daysAgo(5));           // usable
  await entry("j11", "b", "p7.jpg", daysAgo(3));          // usable (Sports Day)
  await entry("j10", "a", "obs", daysAgo(1), { kind: "observation", mediaUrl: "" });
  await put("journeyEntries", "x1", { schoolId: "S2", studentId: "a", kind: "photo", mediaUrl: url("other.jpg"), date: daysAgo(1), visibility: "all_parents" });

  await put("events", "EVT-1", { id: "EVT-1", schoolId: "S1", title: "Sports Day", eventDate: daysAgo(3) });
  await put("events", "EVT-2", { id: "EVT-2", schoolId: "S1", title: "Annual Day", eventDate: daysAgo(-10) });
  for (const n of ["p1", "p2", "p3", "p5", "p6", "other"]) files.set(`journey/media/${n}.jpg`, JPG);
}

test.before(seed);

test("refusals: a decline or a 'no' to social media on the newest photo form", async () => {
  const c = await ideas.publicConsent("S1");
  assert.equal(c.formFound, true);
  assert.deepEqual([...c.declined].sort(), ["c", "d"]);
  assert.ok(c.declined.has("c"), "the newer form's 'no' wins over an older 'yes'");
  assert.ok(!c.declined.has("e"), "no answer in the app is not a refusal");
});

test("suggestions hold back only files with a refusing child or staff-only", async () => {
  ideas._clearCache();
  const r = await get("owner", "/api/reels/suggestions");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const week = r.body.suggestions.find(s => s.kind === "week");
  assert.ok(week, "a week suggestion with 3+ usable files");
  const names = week.items.map(i => i.mediaUrl.match(/media%2F([^?]+)/)[1]).sort();
  assert.deepEqual(names, ["p1.jpg", "p3.jpg", "p5.jpg", "p6.jpg", "p7.jpg", "v1.mp4"]);
  assert.equal(week.held, 2, "p2 (a parent said no), p4 (staff only)");
  assert.equal(r.body.consent.usableFiles, 6);
  assert.equal(r.body.consent.declinedChildren, 2);
  assert.equal(r.body.consent.source, "admission");

  const ev = r.body.suggestions.find(s => s.kind === "event");
  assert.equal(ev.title, "Sports Day");
  assert.equal(ev.template, "festive");
  assert.deepEqual(ev.items.map(i => i.mediaUrl.match(/media%2F([^?]+)/)[1]).sort(), ["p3.jpg", "p7.jpg"]);
  assert.ok(r.body.upcoming.find(u => u.title === "Annual Day"), "upcoming events are named");
});

test("with no consent form in the app, the admission consent stands", async () => {
  ideas._clearCache();
  const r = await get("other", "/api/reels/suggestions");
  assert.equal(r.status, 200);
  assert.equal(r.body.consent.formFound, false);
  assert.equal(r.body.consent.usableFiles, 1);
  assert.equal((await get("other", `/api/reels/media?url=${encodeURIComponent(url("other.jpg"))}`)).status, 200);
});

test("a viewer cannot use suggestions or media", async () => {
  assert.equal((await get("viewer", "/api/reels/suggestions")).status, 403);
  assert.equal((await get("viewer", `/api/reels/media?url=${encodeURIComponent(url("p1.jpg"))}`)).status, 403);
});

test("media: cleared files stream; others are refused; other schools see nothing", async () => {
  ideas._clearCache();
  const ok = await get("owner", `/api/reels/media?url=${encodeURIComponent(url("p1.jpg"))}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.type, "image/jpeg");
  assert.ok(JPG.equals(ok.body));

  assert.equal((await get("owner", `/api/reels/media?url=${encodeURIComponent(url("p2.jpg"))}`)).status, 403, "a child said no");
  assert.equal((await get("owner", `/api/reels/media?url=${encodeURIComponent(url("p5.jpg"))}`)).status, 200, "no answer in the app");
  assert.equal((await get("other", `/api/reels/media?url=${encodeURIComponent(url("p1.jpg"))}`)).status, 404, "another school's photo");
  assert.equal((await get("owner", `/api/reels/media?url=${encodeURIComponent("https://evil.example/x.jpg")}`)).status, 404);
  assert.equal((await get("owner", `/api/reels/media?url=${encodeURIComponent(url("..%2F..%2Fsecrets"))}`)).status, 404);
});

test("storage path: only journey/media files", () => {
  assert.equal(ideas._storagePath(url("abc.jpg")), "journey/media/abc.jpg");
  assert.equal(ideas._storagePath("https://x/o/expense-receipts%2FS1%2Fa.pdf?alt=media"), "");
  assert.equal(ideas._storagePath("https://x/o/journey%2Fmedia%2F..%2Fx?alt=media"), "");
});
