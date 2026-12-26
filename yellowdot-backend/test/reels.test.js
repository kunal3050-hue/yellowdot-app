/**
 * reels.test.js — Reel Maker (owners/admins)
 *
 * The browser renders the reel; the API keeps it. A reel is listed only once
 * its video has arrived, only real MP4/WebM files are kept, files are served
 * back only to the same school, and each write checks its action.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller. Files go to a map instead of Storage.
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
const FULL = { reels: { view: true, create: true, edit: true, delete: true } };
const CADMIN = { reels: { view: true, create: true, edit: true, delete: false } };

const CALLERS = {
  owner:   { userId: "o1", name: "Omar",    role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: FULL },
  cadmin:  { userId: "c1", name: "Chandra", role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: CADMIN },
  viewer:  { userId: "v1", name: "Vee",     role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: { reels: { view: true } } },
  teacher: { userId: "t1", name: "Tara",    role: "teacher",      schoolId: "S1", permissions: ["attendance"], roleMatrix: {} },
  other:   { userId: "x1", name: "Xavier",  role: "center_owner", schoolId: "S2", permissions: PAGE, roleMatrix: FULL },
  parent:  { userId: "p1", name: "Pam",     role: "parent",       schoolId: "S1" },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

const files = new Map();
stub("services/privateFileStore.js", {
  save: async (p, buf) => { files.set(p, buf); },
  read: async p => files.get(p),
  remove: async p => { files.delete(p); },
});

const app = express();
app.use(express.json());
app.use(require("../routes/reelRoutes"));
const svc = require("../services/reelService");

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const res = await fetch(base + url, {
    method,
    headers: { "x-test-user": who, ...(body && !isBuf ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? (isBuf ? body : JSON.stringify(body)) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, headers: res.headers, body: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}

const MP4  = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom"), Buffer.alloc(64, 1)]);
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 2)]);
const JPG  = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 3)]);
const details = (over = {}) => ({ title: "Annual Day 2026", description: "Our little stars\non stage", template: "festive", musicName: "Sunny Steps", durationSec: 24.5, itemCount: 8, ...over });

async function makeReel(who = "owner", video = MP4) {
  const c = await call(who, "POST", "/api/reels", details());
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const v = await call(who, "PUT", `/api/reels/${c.body.reel.id}/video`, video, { "content-type": "video/mp4" });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  return v.body.reel;
}

test("teachers and parents are refused; a viewer cannot make reels", async () => {
  assert.equal((await call("teacher", "GET", "/api/reels")).status, 403);
  assert.equal((await call("parent", "GET", "/api/reels")).status, 403);
  const v = await call("viewer", "POST", "/api/reels", details());
  assert.equal(v.status, 403);
  assert.equal(v.body.code, "FORBIDDEN");
  const list = await call("viewer", "GET", "/api/reels");
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.can, { create: false, edit: false, delete: false });
});

test("details are checked: title, look, item count, length", async () => {
  assert.equal((await call("owner", "POST", "/api/reels", details({ title: "  " }))).status, 400);
  assert.equal((await call("owner", "POST", "/api/reels", details({ template: "neon" }))).status, 400);
  assert.equal((await call("owner", "POST", "/api/reels", details({ itemCount: 0 }))).status, 400);
  assert.equal((await call("owner", "POST", "/api/reels", details({ itemCount: 31 }))).status, 400);
  assert.equal((await call("owner", "POST", "/api/reels", details({ durationSec: 200 }))).status, 400);
  const ok = await call("owner", "POST", "/api/reels", details({ description: "line one\r\n\r\n\r\n\r\nline two" }));
  assert.equal(ok.status, 201);
  assert.equal(ok.body.reel.description, "line one\n\nline two", "line breaks are kept, runs of blank lines are not");
  assert.equal(ok.body.reel.status, "uploading");
});

test("a reel is listed only once its video arrives", async () => {
  const c = await call("owner", "POST", "/api/reels", details({ title: "Half saved" }));
  let list = await call("owner", "GET", "/api/reels");
  assert.ok(!list.body.reels.find(r => r.id === c.body.reel.id), "an upload in progress is not in the library");

  await call("owner", "PUT", `/api/reels/${c.body.reel.id}/video`, WEBM, { "content-type": "video/webm" });
  list = await call("owner", "GET", "/api/reels");
  const r = list.body.reels.find(x => x.id === c.body.reel.id);
  assert.equal(r.status, "ready");
  assert.deepEqual(r.video, { contentType: "video/webm", size: WEBM.length });
  assert.equal(r.createdByName, "Omar");
});

test("only real video files are kept; the browser's content type is ignored", async () => {
  const c = await call("owner", "POST", "/api/reels", details());
  const fakeVid = await call("owner", "PUT", `/api/reels/${c.body.reel.id}/video`, Buffer.from("<html>not a video</html>"), { "content-type": "video/mp4" });
  assert.equal(fakeVid.status, 400);
  const fakePoster = await call("owner", "PUT", `/api/reels/${c.body.reel.id}/poster`, MP4, { "content-type": "image/jpeg" });
  assert.equal(fakePoster.status, 400);
  assert.equal((await call("viewer", "PUT", `/api/reels/${c.body.reel.id}/video`, MP4)).status, 403);
});

test("files are served back to the school, with a download name", async () => {
  const reel = await makeReel();
  const p = await call("owner", "PUT", `/api/reels/${reel.id}/poster`, JPG, { "content-type": "image/jpeg" });
  assert.equal(p.status, 200);
  assert.equal(p.body.reel.hasPoster, true);

  const v = await call("viewer", "GET", `/api/reels/${reel.id}/video?download=1`);
  assert.equal(v.status, 200);
  assert.equal(v.type, "video/mp4");
  assert.ok(MP4.equals(v.body));
  assert.match(v.headers.get("content-disposition"), /^attachment; filename="Annual Day 2026\.mp4"/);
  assert.equal(v.headers.get("cache-control"), "private, no-store");

  const poster = await call("owner", "GET", `/api/reels/${reel.id}/poster`);
  assert.equal(poster.type, "image/jpeg");

  assert.equal((await call("other", "GET", `/api/reels/${reel.id}/video`)).status, 404, "another school cannot read it");
  assert.equal((await call("other", "DELETE", `/api/reels/${reel.id}`)).status, 404);
  assert.ok(!(await call("other", "GET", "/api/reels")).body.reels.length);
});

test("edit needs edit; delete needs delete and removes the files", async () => {
  const reel = await makeReel();
  await call("owner", "PUT", `/api/reels/${reel.id}/poster`, JPG);

  assert.equal((await call("viewer", "PATCH", `/api/reels/${reel.id}`, { title: "x" })).status, 403);
  const e = await call("cadmin", "PATCH", `/api/reels/${reel.id}`, { title: "Sports Day", description: "Run!" });
  assert.equal(e.status, 200);
  assert.equal(e.body.reel.title, "Sports Day");
  assert.equal((await call("cadmin", "PATCH", `/api/reels/${reel.id}`, { title: "" })).status, 400);

  assert.equal((await call("cadmin", "DELETE", `/api/reels/${reel.id}`)).status, 403, "a center admin cannot delete");
  const before = [...files.keys()].filter(k => k.includes(reel.id)).length;
  assert.equal(before, 2);
  assert.equal((await call("owner", "DELETE", `/api/reels/${reel.id}`)).status, 200);
  assert.equal([...files.keys()].filter(k => k.includes(reel.id)).length, 0);
  assert.equal((await call("owner", "GET", `/api/reels/${reel.id}/video`)).status, 404);
});

test("files are stored under the school's own path", async () => {
  const reel = await makeReel("other", WEBM);
  assert.ok(files.has(`reels/S2/${reel.id}.webm`));
});

test("logo: only an https image is passed on", async () => {
  const settings = require("../services/settingsService");
  const real = settings.getAllSettings;
  try {
    settings.getAllSettings = async () => ({ branding: { logoUrl: "https://cdn.example/logo.png" } });
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(20)]);
    const ok = await svc.logo("S1", { fetchImpl: async () => ({ ok: true, arrayBuffer: async () => png }) });
    assert.equal(ok.contentType, "image/png");
    const html = await svc.logo("S1", { fetchImpl: async () => ({ ok: true, arrayBuffer: async () => Buffer.from("<html>") }) });
    assert.equal(html, null, "a page is not an image");

    settings.getAllSettings = async () => ({ branding: { logoUrl: "http://cdn.example/logo.png" } });
    let fetched = false;
    assert.equal(await svc.logo("S1", { fetchImpl: async () => { fetched = true; } }), null);
    settings.getAllSettings = async () => ({ branding: { logoUrl: "https://localhost/logo.png" } });
    assert.equal(await svc.logo("S1", { fetchImpl: async () => { fetched = true; } }), null);
    assert.equal(fetched, false, "no request is made for an unsafe address");

    settings.getAllSettings = async () => ({});
    assert.equal(await svc.logo("S1"), null);
  } finally {
    settings.getAllSettings = real;
  }
});
