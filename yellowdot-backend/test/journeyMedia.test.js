/**
 * journeyMedia.test.js — Child Journey photo & video uploads
 *
 * One upload is up to 10 files tagged to several children. Each child gets one
 * entry per file; each child's parents get one notification for the upload.
 * Files must be Child Journey Storage uploads; videos are one minute at most.
 */
const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection     = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch          = fake.batch;

const notif = require("../services/notificationService");
const sent = [];
notif.notifyAsync    = (fn) => fn();
notif.fireForStudent = async (studentId, schoolId, payload) => { sent.push({ studentId, schoolId, ...payload }); };

const journeySvc    = require("../services/journeyService");
const journeyRoutes = require("../routes/journeyRoutes");

const url = (name) =>
  `https://firebasestorage.googleapis.com/v0/b/yd.appspot.com/o/journey%2Fmedia%2F${name}?alt=media&token=t`;
const emuUrl = (name) =>
  `http://127.0.0.1:9199/v0/b/yd.appspot.com/o/journey%2Fmedia%2F${name}?alt=media`;

function mockRes() {
  return { _status: 200, status(c) { this._status = c; return this; }, json(b) { this.body = b; return this; } };
}
async function post(body, user = { role: "teacher", schoolId: "S1", userId: "T1" }) {
  const layer = journeyRoutes.stack.find(l => l.route && l.route.path === "/api/journey/media" && l.route.methods.post);
  assert.ok(layer, "POST /api/journey/media must be registered");
  const handles = layer.route.stack.map(l => l.handle).slice(1); // skip authenticate
  const req = { user, body, params: {}, query: {} };
  const res = mockRes();
  for (const h of handles) {
    let next = false;
    await h(req, res, () => { next = true; });
    if (!next) break;
  }
  return res;
}

test("isJourneyMediaUrl accepts production and emulator Storage URLs under journey/media only", () => {
  assert.equal(journeySvc.isJourneyMediaUrl(url("a.jpg")), true);
  assert.equal(journeySvc.isJourneyMediaUrl(emuUrl("a.mp4")), true);
  assert.equal(journeySvc.isJourneyMediaUrl("https://evil.example/o/incidents%2Fa.jpg"), false);
  assert.equal(journeySvc.isJourneyMediaUrl("https://x/o/journey%2Fartwork%2Fa.jpg"), false);
  assert.equal(journeySvc.isJourneyMediaUrl("javascript:alert(1)"), false);
  assert.equal(journeySvc.isJourneyMediaUrl(""), false);
});

test("two children × three files makes six entries, one notification per child", async () => {
  sent.length = 0;
  const res = await post({
    students: [
      { studentId: "C1", studentName: "Aarav", classId: "K1" },
      { studentId: "C2", studentName: "Diya",  classId: "K1" },
      { studentId: "C1", studentName: "Aarav", classId: "K1" }, // duplicate tick ignored
    ],
    items: [
      { kind: "photo", mediaUrl: url("p1.jpg") },
      { kind: "photo", mediaUrl: url("p2.jpg") },
      { kind: "video", mediaUrl: url("v1.mp4"), thumbnailUrl: url("v1.jpg"), durationSec: 42 },
    ],
    caption: "Sand play",
    date: "2026-12-23",
  });
  assert.equal(res._status, 201, JSON.stringify(res.body));
  assert.equal(res.body.count, 6);

  const c1 = res.body.entries.filter(e => e.studentId === "C1");
  assert.equal(c1.length, 3);
  assert.ok(c1.every(e => e.schoolId === "S1" && e.caption === "Sand play" && e.date === "2026-12-23"));
  assert.ok(c1.every(e => e.mediaBatchId === res.body.batchId));
  const video = c1.find(e => e.kind === "video");
  assert.equal(video.thumbnailUrl, url("v1.jpg"));
  assert.equal(video.durationSec, 42);
  const photo = c1.find(e => e.kind === "photo");
  assert.equal(photo.thumbnailUrl, photo.mediaUrl);

  assert.deepEqual(sent.map(s => s.studentId).sort(), ["C1", "C2"]);
  assert.ok(sent.every(s => s.deepLink === "/parent-journey" && s.schoolId === "S1"));
});

test("a video with no poster frame gets an empty thumbnail, not its own video URL", async () => {
  const res = await post({
    students: [{ studentId: "C3" }],
    items: [{ kind: "video", mediaUrl: url("v2.mp4"), durationSec: 10 }],
  });
  assert.equal(res._status, 201);
  assert.equal(res.body.entries[0].thumbnailUrl, "");
});

test("staff-only uploads notify no parent", async () => {
  sent.length = 0;
  const res = await post({
    students: [{ studentId: "C4" }],
    items: [{ kind: "photo", mediaUrl: url("p3.jpg") }],
    visibility: "staff_only",
  });
  assert.equal(res._status, 201);
  assert.equal(res.body.entries[0].visibility, "staff_only");
  assert.equal(sent.length, 0);
});

test("rejects bad uploads with 400", async () => {
  const one = [{ studentId: "C1" }];
  const photo = [{ kind: "photo", mediaUrl: url("p.jpg") }];
  const cases = [
    { students: [], items: photo },
    { students: one, items: [] },
    { students: one, items: Array.from({ length: 11 }, (_, i) => ({ kind: "photo", mediaUrl: url(`p${i}.jpg`) })) },
    { students: one, items: [{ kind: "artwork", mediaUrl: url("p.jpg") }] },
    { students: one, items: [{ kind: "photo", mediaUrl: "https://elsewhere.example/p.jpg" }] },
    { students: one, items: [{ kind: "video", mediaUrl: url("v.mp4"), durationSec: 95 }] },
    { students: [{ studentName: "no id" }], items: photo },
  ];
  for (const body of cases) {
    const res = await post(body);
    assert.equal(res._status, 400, `expected 400 for ${JSON.stringify(body).slice(0, 120)} got ${res._status} ${JSON.stringify(res.body)}`);
  }
});

test("parents cannot post media", async () => {
  const res = await post(
    { students: [{ studentId: "C1" }], items: [{ kind: "photo", mediaUrl: url("p.jpg") }] },
    { role: "parent", schoolId: "S1", student: { studentId: "C1" } },
  );
  assert.equal(res._status, 403);
});

// ── Group upload edits (staff page shows one card per upload) ───────────────
async function call(path, method, params, body, user = { role: "teacher", schoolId: "S1", userId: "T1" }) {
  const layer = journeyRoutes.stack.find(l => l.route && l.route.path === path && l.route.methods[method]);
  assert.ok(layer, `${method} ${path} must be registered`);
  const handles = layer.route.stack.map(l => l.handle).slice(1);
  const req = { user, body, params, query: {} };
  const res = mockRes();
  for (const h of handles) { let next = false; await h(req, res, () => { next = true; }); if (!next) break; }
  return res;
}
async function makeBatch() {
  const res = await post({
    students: [{ studentId: "G1" }, { studentId: "G2" }, { studentId: "G3" }],
    items: [{ kind: "photo", mediaUrl: url("g1.jpg") }, { kind: "photo", mediaUrl: url("g2.jpg") }],
    caption: "Old",
  });
  return res.body.batchId;
}
const inBatch = async (batchId) => (await journeySvc.getForStaff({ schoolId: "S1", limit: 5000 })).filter(e => e.mediaBatchId === batchId);

test("caption edit reaches every child's copy of the upload", async () => {
  const b = await makeBatch();
  const res = await call("/api/journey/batch/:batchId", "put", { batchId: b }, { caption: "New caption" });
  assert.equal(res._status, 200, JSON.stringify(res.body));
  assert.equal(res.body.updated, 6);
  assert.ok((await inBatch(b)).every(e => e.caption === "New caption"));
});

test("delete one file, then one child, then the rest", async () => {
  const b = await makeBatch();
  const d = (body) => call("/api/journey/batch/:batchId/delete", "post", { batchId: b }, body);

  let res = await d({ mediaUrl: url("g1.jpg") });
  assert.equal(res.body.deleted, 3);
  assert.deepEqual([...new Set((await inBatch(b)).map(e => e.mediaUrl))], [url("g2.jpg")]);

  res = await d({ studentId: "G2" });
  assert.equal(res.body.deleted, 1);
  assert.deepEqual((await inBatch(b)).map(e => e.studentId).sort(), ["G1", "G3"]);

  res = await d({});
  assert.equal(res.body.deleted, 2);
  assert.equal((await inBatch(b)).length, 0);

  res = await d({});
  assert.equal(res._status, 404);
});

test("another school cannot touch the upload; parents are refused", async () => {
  const b = await makeBatch();
  let res = await call("/api/journey/batch/:batchId/delete", "post", { batchId: b }, {}, { role: "teacher", schoolId: "OTHER", userId: "X" });
  assert.equal(res._status, 404);
  res = await call("/api/journey/batch/:batchId", "put", { batchId: b }, { caption: "x" }, { role: "parent", schoolId: "S1", student: { studentId: "G1" } });
  assert.equal(res._status, 403);
  assert.equal((await inBatch(b)).length, 6);
});
