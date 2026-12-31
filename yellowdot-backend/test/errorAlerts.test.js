/**
 * errorAlerts.test.js — errors and downtime reach the operators
 *
 * The whole server with the real authMiddleware; only the token check and
 * Firestore are replaced. What must hold: one problem is one row and one push
 * however often it happens, nothing personal is kept, a real gap is reported
 * once, and only operators can read any of it.
 */
const test   = require("node:test");
const assert = require("node:assert/strict");

const { db, auth } = require("../firebaseAdmin");
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
auth.verifyIdToken = async t => { if (!["u-dev", "u-admin"].includes(t)) throw new Error("bad token"); return { uid: t, email: `${t}@x.com` }; };
fake.seed("tenants", "S1", { tenantId: "S1", schoolName: "One", status: "active", createdAt: "2026-01-01" });
fake.seed("users", "u-dev",   { role: "developer", schoolId: "S1", email: "u-dev@x.com", name: "Dev", status: "active" });
fake.seed("users", "u-admin", { role: "admin", schoolId: "S1", email: "u-admin@x.com", name: "Ada", status: "active" });

const monitor  = require("../services/errorMonitor");
const downtime = require("../services/downtimeMonitor");
const staffNotif = require("../services/staffNotificationService");
const studentSvc = require("../services/studentService");
const app = require("../server");

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); setTimeout(() => process.exit(), 200).unref(); });

const rows = () => fake.all("platformErrors");
const MIN = 60_000, HOUR = 60 * MIN;
let told;
const notify = async a => { told.push(a); };
test.beforeEach(() => {
  monitor.stop(); downtime.stop(); told = [];
  for (const c of ["platformErrors", "platformHealth", "platformOutages"]) fake.collection(c).get().then(s => s.docs.forEach(d => d.ref.delete()));
  monitor.start({ tick: false });
});

const fault = (over = {}) => monitor.record({ source: "server", where: "GET /students", message: "boom", ...over });

test("one problem is one row and one push, however often it happens", async () => {
  const t0 = Date.now();
  for (let i = 0; i < 7; i++) fault({ message: `No student ${i}`, schoolId: "S1" });
  await monitor.flush({ now: t0, notify });
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].count, 7);
  assert.deepEqual(rows()[0].schools, ["S1"]);
  assert.equal(told.length, 1);
  assert.match(told[0].message, /GET \/students \(7 times\)/);
  assert.equal(told[0].deepLink, "/platform/health");

  fault({ message: "No student 9" });
  await monitor.flush({ now: t0 + 30 * MIN, notify });
  assert.equal(rows()[0].count, 8);
  assert.equal(told.length, 1, "already told about this one");
});

test("alerts wait for each other, then go out together", async () => {
  const t0 = Date.now();
  fault(); await monitor.flush({ now: t0, notify });
  fault({ where: "GET /a" }); await monitor.flush({ now: t0 + MIN, notify });
  fault({ where: "GET /b" }); await monitor.flush({ now: t0 + 2 * MIN, notify });
  assert.equal(told.length, 1);
  await monitor.flush({ now: t0 + 16 * MIN, notify });
  assert.equal(told.length, 2);
  assert.equal(told[1].title, "2 problems in KUE BOXS");
});

test("rings again when a fixed problem returns, when it surges, and a day later", async () => {
  const t0 = Date.now();
  const id = fault(); await monitor.flush({ now: t0, notify });
  await monitor.markFixed(id);
  fault(); await monitor.flush({ now: t0 + 20 * MIN, notify });
  assert.equal(told.at(-1).title, "A fixed problem is back");
  for (let i = 0; i < 30; i++) fault();
  await monitor.flush({ now: t0 + 3 * HOUR, notify });
  assert.equal(told.at(-1).title, "Happening a lot");
  fault(); await monitor.flush({ now: t0 + 28 * HOUR, notify });
  assert.equal(told.at(-1).title, "Still happening");
  assert.equal(told.length, 4);
});

test("a push that fails is tried again", async () => {
  const t0 = Date.now();
  fault();
  await monitor.flush({ now: t0, notify: async () => { throw new Error("no push"); } });
  await monitor.flush({ now: t0 + 16 * MIN, notify });
  assert.equal(told.length, 1);
});

test("a database that cannot be written loses nothing", async () => {
  const real = db.runTransaction;
  fault();
  db.runTransaction = async () => { throw new Error("unavailable"); };
  try { await monitor.flush({ notify }); } finally { db.runTransaction = real; }
  assert.equal(rows().length, 0);
  await monitor.flush({ notify });
  assert.equal(rows()[0].count, 1);
});

test("emails, phone numbers and ids are not kept", () => {
  const c = monitor.clean("asha@gmail.com +91 98765 43210 ref 8f3kdk29fkslw02kfls https://x.test/a?token=abc");
  assert.equal(c, "[email] [number] ref [id] https://x.test/a");
  assert.equal(monitor.cleanPath("/child/ST-0042/photos?name=Asha"), "/child/:id/photos");
});

test("a route that answers 500 is recorded by its pattern, with the real error", async () => {
  const real = studentSvc.getOne, realAll = studentSvc.getAll;
  studentSvc.getOne = studentSvc.getAll = async () => { throw new Error("index missing"); };
  try {
    const res = await fetch(`${base}/students/ST-1`, { headers: { authorization: "Bearer u-admin" } });
    assert.equal(res.status, 500);
  } finally { studentSvc.getOne = real; studentSvc.getAll = realAll; }
  await new Promise(r => setTimeout(r, 20));
  await monitor.flush({ notify });
  assert.equal(rows()[0].where, "GET /students/:id");
  assert.equal(rows()[0].message, "index missing");
});

test("a caller's mistakes are not problems", async () => {
  await fetch(`${base}/api/nowhere`);
  await fetch(`${base}/api/chat/x`, { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
  await fetch(base, { headers: { origin: "https://evil.test" } });
  await monitor.flush({ notify });
  assert.deepEqual(rows(), []);
});

const report = body => fetch(`${base}/api/client-errors`, { method: "POST", headers: { "content-type": "text/plain" }, body });

test("a broken screen is reported without a login, cleaned", async () => {
  assert.equal((await report(JSON.stringify({ message: "x is undefined for asha@gmail.com", page: "/student-profile/ST-1?x=1", stack: "at a\nat b" }))).status, 204);
  assert.equal((await report("{bad")).status, 400);
  assert.equal((await report(JSON.stringify({ message: { a: 1 } }))).status, 400);
  await monitor.flush({ notify });
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].where, "/student-profile/:id");
  assert.equal(rows()[0].message, "x is undefined for [email]");
});

test("a flood of made-up screen errors is capped", async () => {
  for (let i = 0; i < 100; i++) monitor.record({ source: "app", where: `/p${"x".repeat(i)}`, message: "m" });
  await monitor.flush({ notify });
  assert.equal(rows().length, 40);
  assert.equal(told.length, 1);
});

test("health says 503 when the database does not answer, and shares one check", async () => {
  assert.deepEqual(await downtime.health(), { ok: true, status: "ok", database: "ok" });
  downtime.stop();
  const real = db.collection; let reads = 0;
  db.collection = name => (name === "platformHealth" ? { doc: () => ({ get: async () => { reads++; throw new Error("gone"); } }) } : real(name));
  try {
    const all = await Promise.all([1, 2, 3].map(() => fetch(`${base}/api/health`)));
    assert.deepEqual(all.map(r => r.status), [503, 503, 503]);
    assert.equal(reads, 1);
  } finally { db.collection = real; }
});

test("a gap between beats is one outage; a quick restart is none", async () => {
  const t0 = Date.parse("2027-01-01T04:30:00Z");   // 10:00 am in India
  assert.equal(await downtime.beat({ now: t0, notify }), null);
  downtime.stop();
  assert.equal(await downtime.beat({ now: t0 + MIN, notify }), null);
  downtime.stop();
  assert.equal((await downtime.beat({ now: t0 + 15 * MIN, notify })).kind, "server");
  assert.equal(await downtime.beat({ now: t0 + 16 * MIN, notify }), null);
  assert.equal((await downtime.beat({ now: t0 + 21 * MIN, notify })).kind, "database");
  assert.equal(fake.all("platformOutages").length, 2);
  assert.equal(told.length, 2);
  assert.equal(told[0].title, "KUE BOXS is back after 14 minutes");
  assert.match(told[0].message, /10:01 am to 10:15 am/i);
});

test("operators only: the list, marking fixed, and the test alert", async () => {
  const id = fault(); await monitor.flush({ notify });
  const call = (who, method, path = "") => fetch(`${base}/api/platform/health${path}`, { method, headers: who ? { authorization: `Bearer ${who}` } : {} });
  for (const [m, p] of [["GET", ""], ["POST", "/test-alert"], ["POST", `/${id}/fixed`]]) {
    assert.equal((await call("", m, p)).status, 401, p);
    assert.equal((await call("u-admin", m, p)).status, 403, p);
  }
  const body = await (await call("u-dev", "GET")).json();
  assert.equal(body.problems[0].message, "boom");
  assert.equal(body.recording, false);
  assert.equal((await call("u-dev", "POST", `/${id}/fixed`)).status, 200);
  assert.equal(rows()[0].status, "fixed");
  assert.equal((await call("u-dev", "POST", "/nope/fixed")).status, 404);
});

test("platformAlert goes to operators, not to a school's admins", async () => {
  const inbox = [];
  const real = db.collection;
  db.collection = name => (name === "staffInbox"
    ? { doc: k => ({ collection: () => ({ add: async d => { inbox.push([k, d]); } }) }) } : real(name));
  try { await staffNotif.platformAlert({ title: "T", message: "M", deepLink: "/platform/health" }); }
  finally { db.collection = real; }
  assert.deepEqual(inbox.map(([k]) => k), ["S1__u-dev"]);
  assert.equal(inbox[0][1].type, "platform_alert");
});

test("runs on the live server only", () => {
  assert.equal(monitor.shouldRun({ NODE_ENV: "production" }), true);
  assert.equal(monitor.shouldRun({ APP_ENV: "staging", NODE_ENV: "production" }), false);
  assert.equal(monitor.shouldRun({ NODE_ENV: "production", FIRESTORE_EMULATOR_HOST: "x" }), false);
  assert.equal(monitor.shouldRun({}), false);
  assert.equal(monitor.shouldRun({ ERROR_ALERTS: "on" }), true);
});
