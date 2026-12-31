/**
 * visitors.test.js — Visitor Management · the front desk's gate log
 *
 * Holders of the "visitors" page sign visitors in and out and book expected
 * ones; nobody else reaches it. A visit moves expected → on_site → signed_out
 * (or expected → cancelled) and a finished one is never changed. Two people on
 * site cannot hold the same badge, every lookup is school-scoped, and the host
 * is told when their visitor is signed in.
 *
 * The real guards run; only `authenticate` is replaced, so a test header picks
 * the caller, and the staff notification service is replaced to record calls.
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

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const CALLERS = {
  reception: { userId: "r1", role: "reception",    schoolId: "S1", name: "Rhea", permissions: ["visitors"] },
  admin:     { userId: "a1", role: "center_admin", schoolId: "S1", name: "Asha", permissions: ["visitors"] },
  dev:       { userId: "d1", role: "developer",    schoolId: "S1", name: "Dev",  permissions: [] },
  teacher:   { userId: "t1", role: "teacher",      schoolId: "S1", name: "Tara", permissions: ["attendance"] },
  parent:    { userId: "p1", role: "parent",       schoolId: "S1", name: "Meera", permissions: ["visitors"] },
  otherSchl: { userId: "x1", role: "reception",    schoolId: "S2", name: "Xavi", permissions: ["visitors"] },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

const told = [];
const asked = [];   // visits whose host was asked for remarks
const realNotif = require("../services/staffNotificationService");
stub("services/staffNotificationService.js", {
  ...realNotif,
  visitorArrived: async (visit, opts) => { told.push({ visit, opts }); return []; },
  visitorRemarksNeeded: async (visit) => { asked.push(visit.id); return []; },
});

fake.seed("users", "a1", { schoolId: "S1", name: "Asha Admin", role: "center_admin", status: "active" });
fake.seed("users", "t1", { schoolId: "S1", name: "Tara Teacher", role: "teacher", status: "active" });
fake.seed("users", "t1-google", { schoolId: "S1", name: "Tara Teacher", role: "teacher", status: "active", aliasOf: "t1" });
fake.seed("users", "gone", { schoolId: "S1", name: "Old Staff", role: "teacher", status: "inactive" });
fake.seed("users", "p1", { schoolId: "S1", name: "Meera Parent", role: "parent", status: "active" });
fake.seed("users", "x1", { schoolId: "S2", name: "Xavi Other", role: "reception", status: "active" });

const app = express();
app.use(express.json());
app.use(require("../routes/visitorRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method, headers: { "content-type": "application/json", "x-test-user": who },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const { schoolToday } = require("../utils/schoolDate");
const TODAY = schoolToday();
const dayAfter = n => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const walkIn = {
  mode: "walk_in", name: "  Ravi   Kumar ", phone: "98765 43210", company: "Sunrise Stationers",
  visitorType: "vendor", purpose: "Art supplies", hostUserId: "t1", badgeNumber: "v1",
};
const booking = {
  mode: "book", name: "Anita Desai", visitorType: "prospective_parent", purpose: "School tour",
  hostUserId: "a1", expectedDate: TODAY, expectedTime: "15:30",
};
let raviId, anitaId;

test("only holders of the visitors page reach it; parents never do", async () => {
  assert.equal((await call("teacher", "GET", "/api/visitors")).status, 403);
  assert.equal((await call("parent", "GET", "/api/visitors")).status, 403, "staffOnly runs before the page check");
  assert.equal((await call("teacher", "POST", "/api/visitors", walkIn)).status, 403);
  const r = await call("reception", "GET", "/api/visitors");
  assert.equal(r.status, 200);
  assert.equal(r.body.today, TODAY);
  assert.ok(r.body.types.includes("inspector"));
  assert.equal((await call("dev", "GET", "/api/visitors")).status, 200, "bypass roles pass");
});

test("hosts are this school's active staff logins, without Google mirrors or parents", async () => {
  const r = await call("reception", "GET", "/api/visitors/hosts");
  assert.deepEqual(r.body.hosts.map(h => h.userId), ["a1", "t1"]);
});

test("a walk-in is signed in at once, cleaned up, and the host is told", async () => {
  told.length = 0;
  const r = await call("reception", "POST", "/api/visitors", walkIn);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const v = r.body.visit;
  raviId = v.id;
  assert.equal(v.status, "on_site");
  assert.equal(v.name, "Ravi Kumar");
  assert.equal(v.phone, "9876543210");
  assert.equal(v.badgeNumber, "V1");
  assert.equal(v.hostName, "Tara Teacher");
  assert.equal(v.day, TODAY);
  assert.equal(v.signedInByName, "Rhea");
  assert.equal(r.body.hostTold, true);
  assert.equal(told.length, 1);
  assert.equal(told[0].visit.id, raviId);
  assert.equal(told[0].opts.schoolId, "S1");
});

test("bad input is refused with a reason", async () => {
  const bad = async over => (await call("reception", "POST", "/api/visitors", { ...walkIn, badgeNumber: "", ...over })).body.code;
  assert.equal(await bad({ name: " " }), "NO_NAME");
  assert.equal(await bad({ visitorType: "spy" }), "BAD_TYPE");
  assert.equal(await bad({ purpose: "" }), "NO_PURPOSE");
  assert.equal(await bad({ phone: "12ab" }), "BAD_PHONE");
  assert.equal(await bad({ phone: "" }), "NO_PHONE", "a walk-in needs a phone number");
  assert.equal(await bad({ partySize: 0 }), "BAD_PARTY");
  assert.equal(await bad({ partySize: 21 }), "BAD_PARTY");
  assert.equal(await bad({ hostUserId: "x1" }), "BAD_HOST", "another school's staff");
  assert.equal(await bad({ hostUserId: "gone" }), "BAD_HOST", "inactive staff");
  assert.equal(await bad({ hostUserId: "p1" }), "BAD_HOST", "a parent");
  assert.equal(await bad({ hostUserId: "t1-google" }), "BAD_HOST", "a Google mirror, not the login itself");
  assert.equal(await bad({ mode: "book", expectedDate: dayAfter(-1) }), "PAST_DATE");
  assert.equal(await bad({ mode: "book", expectedDate: "2026-02-30" }), "BAD_DATE");
  assert.equal(await bad({ mode: "book", expectedDate: TODAY, expectedTime: "25:00" }), "BAD_TIME");
});

test("two people on site cannot hold the same badge", async () => {
  const r = await call("reception", "POST", "/api/visitors", { ...walkIn, name: "Someone Else", badgeNumber: " V1 " });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "BADGE_IN_USE");
  assert.match(r.body.error, /Ravi Kumar/);
});

test("a booking waits as expected, needs no phone, and tells nobody yet", async () => {
  told.length = 0;
  const r = await call("admin", "POST", "/api/visitors", booking);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  anitaId = r.body.visit.id;
  assert.equal(r.body.visit.status, "expected");
  assert.equal(r.body.visit.day, TODAY);
  assert.equal(r.body.visit.signedInAt, "");
  assert.equal(told.length, 0);
  assert.equal(r.body.hostTold, false);
  const later = await call("admin", "POST", "/api/visitors", { ...booking, name: "Inspector Rao", visitorType: "inspector", expectedDate: dayAfter(3) });
  assert.equal(later.status, 201);
  assert.equal(later.body.visit.day, dayAfter(3));
});

test("today's list holds today's visits; a range finds a later booking", async () => {
  const today = await call("reception", "GET", "/api/visitors");
  assert.deepEqual(today.body.visits.map(v => v.name).sort(), ["Anita Desai", "Ravi Kumar"]);
  const ahead = await call("reception", "GET", `/api/visitors?from=${dayAfter(1)}&to=${dayAfter(5)}`);
  assert.deepEqual(ahead.body.visits.map(v => v.name), ["Inspector Rao"]);
  const tooLong = await call("reception", "GET", `/api/visitors?from=${TODAY}&to=${dayAfter(40)}`);
  assert.equal(tooLong.body.code, "RANGE_TOO_LONG");
  const backwards = await call("reception", "GET", `/api/visitors?from=${dayAfter(2)}&to=${TODAY}`);
  assert.equal(backwards.body.code, "BAD_DATE");
});

test("someone signed in on an earlier day and never signed out still shows as on site today", async () => {
  fake.seed("visitorLog", "stale", {
    schoolId: "S1", status: "on_site", name: "Left Without Signing Out", day: dayAfter(-2),
    visitorType: "service", purpose: "Plumbing", signedInAt: `${dayAfter(-2)}T10:00:00.000Z`,
  });
  const today = await call("reception", "GET", "/api/visitors");
  assert.ok(today.body.visits.some(v => v.id === "stale"));
  const past = await call("reception", "GET", `/api/visitors?from=${dayAfter(-1)}&to=${dayAfter(-1)}`);
  assert.equal(past.body.visits.length, 0, "a range that does not reach today does not add them");
});

test("signing in a booking needs a phone, moves it on site and tells the host", async () => {
  const noPhone = await call("reception", "POST", `/api/visitors/${anitaId}/sign-in`, {});
  assert.equal(noPhone.body.code, "NO_PHONE");
  const clash = await call("reception", "POST", `/api/visitors/${anitaId}/sign-in`, { phone: "9123456780", badgeNumber: "V1" });
  assert.equal(clash.body.code, "BADGE_IN_USE");

  told.length = 0;
  const r = await call("reception", "POST", `/api/visitors/${anitaId}/sign-in`, { phone: "9123456780", badgeNumber: "V2", partySize: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.visit.status, "on_site");
  assert.equal(r.body.visit.partySize, 2);
  assert.equal(r.body.visit.signedInByName, "Rhea");
  assert.equal(told.length, 1);
  assert.equal(told[0].visit.hostUserId, "a1");

  const again = await call("reception", "POST", `/api/visitors/${anitaId}/sign-in`, { phone: "9123456780" });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, "BAD_STATE");
});

test("an open visit can be edited; a finished one cannot", async () => {
  const e = await call("reception", "PUT", `/api/visitors/${raviId}`, { purpose: "Art supplies and invoice", badgeNumber: "V2" });
  assert.equal(e.body.code, "BADGE_IN_USE", "the edit is checked against other badges too");
  const ok = await call("reception", "PUT", `/api/visitors/${raviId}`, { purpose: "Art supplies and invoice" });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.visit.purpose, "Art supplies and invoice");
  assert.equal(ok.body.visit.badgeNumber, "V1", "untouched fields stay");
  assert.equal(ok.body.visit.status, "on_site", "an edit never changes the status");

  fake.seed("users", "t1", { schoolId: "S1", name: "Tara Teacher", role: "teacher", status: "inactive" });
  const hostGone = await call("reception", "PUT", `/api/visitors/${raviId}`, { notes: "Waiting in the lobby" });
  assert.equal(hostGone.status, 200, "a host who has since left does not block other edits");
  assert.equal(hostGone.body.visit.hostName, "Tara Teacher");
  assert.equal((await call("reception", "PUT", `/api/visitors/${raviId}`, { hostUserId: "gone" })).body.code, "BAD_HOST",
    "a newly chosen host is still checked");
  fake.seed("users", "t1", { schoolId: "S1", name: "Tara Teacher", role: "teacher", status: "active" });

  const out = await call("reception", "POST", `/api/visitors/${raviId}/sign-out`);
  assert.equal(out.status, 200);
  assert.equal(out.body.visit.status, "signed_out");
  assert.ok(out.body.visit.signedOutAt);
  assert.equal((await call("reception", "POST", `/api/visitors/${raviId}/sign-out`)).body.code, "BAD_STATE");
  const closed = await call("reception", "PUT", `/api/visitors/${raviId}`, { purpose: "Rewritten" });
  assert.equal(closed.status, 409);
  assert.equal(closed.body.code, "CLOSED");

  const freed = await call("reception", "POST", "/api/visitors", { ...walkIn, name: "Next Vendor", badgeNumber: "V1" });
  assert.equal(freed.status, 201, "a badge handed back at sign-out is free again");
});

test("nobody is told about a visitor they signed in themselves", async () => {
  told.length = 0;
  const r = await call("admin", "POST", "/api/visitors", { ...walkIn, name: "For Asha", badgeNumber: "", hostUserId: "a1" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.hostTold, false);
  assert.equal(told.length, 0);
});

test("only an expected visit can be cancelled, and then it is closed", async () => {
  const b = await call("reception", "POST", "/api/visitors", { ...booking, name: "Cancelled Caller" });
  const id = b.body.visit.id;
  assert.equal((await call("reception", "POST", `/api/visitors/${anitaId}/cancel`)).body.code, "BAD_STATE", "on site already");
  const c = await call("reception", "POST", `/api/visitors/${id}/cancel`);
  assert.equal(c.status, 200);
  assert.equal(c.body.visit.status, "cancelled");
  assert.equal(c.body.visit.cancelledAt !== "", true);
  assert.equal((await call("reception", "POST", `/api/visitors/${id}/sign-in`, { phone: "9123456780" })).body.code, "BAD_STATE");
});

test("another school's visit answers 404 to every action, and never appears in its list", async () => {
  for (const [method, suffix] of [["PUT", ""], ["POST", "/sign-in"], ["POST", "/sign-out"], ["POST", "/cancel"]]) {
    const r = await call("otherSchl", method, `/api/visitors/${anitaId}${suffix}`, { phone: "9123456780" });
    assert.equal(r.status, 404, `${method} ${suffix}`);
  }
  const list = await call("otherSchl", "GET", "/api/visitors");
  assert.equal(list.body.visits.length, 0);
  const hosts = await call("otherSchl", "GET", "/api/visitors/hosts");
  assert.deepEqual(hosts.body.hosts.map(h => h.userId), ["x1"]);
});

test("the desk's list has far bookings and recent no-shows; a no-show can be moved or signed in", async () => {
  const far = await call("reception", "POST", "/api/visitors", { ...booking, name: "Far Ahead", expectedDate: dayAfter(45) });
  const missed = (id, n) => fake.seed("visitorLog", id, {
    schoolId: "S1", status: "expected", name: id, day: dayAfter(n), expectedDate: dayAfter(n),
    visitorType: "guest", purpose: "Tour", phone: "9123456780",
  });
  missed("missed-yesterday", -1); missed("missed-week", -7); missed("missed-long-ago", -8);
  const board = async who => (await call(who, "GET", "/api/visitors/board")).body;
  const b = await board("reception");
  assert.equal(b.today, TODAY);
  const ids = b.visits.map(v => v.id);
  for (const id of [far.body.visit.id, "missed-yesterday", "missed-week", "stale"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("missed-long-ago"));
  assert.ok(b.visits.every(v => ["expected", "on_site"].includes(v.status)));
  assert.equal((await board("otherSchl")).visits.length, 0);
  assert.equal((await call("teacher", "GET", "/api/visitors/board")).status, 403);

  assert.equal((await call("reception", "PUT", "/api/visitors/missed-week", { notes: "x" })).body.code, "PAST_DATE");
  const moved = await call("reception", "PUT", "/api/visitors/missed-week", { expectedDate: dayAfter(2), expectedTime: "" });
  assert.equal(moved.body.visit.day, dayAfter(2));
  const late = await call("reception", "POST", "/api/visitors/missed-yesterday/sign-in", {});
  assert.equal(late.body.visit.status, "on_site");
  assert.equal(late.body.visit.day, TODAY, "the day they really came");
  await call("reception", "POST", "/api/visitors/missed-yesterday/sign-out");
});

test("a phone number finds the people who came with it, however it was written", async () => {
  const seed = (id, over) => fake.seed("visitorLog", id, {
    schoolId: "S1", status: "signed_out", name: "Kiran Joshi", phone: "9000000001", visitorType: "service",
    day: dayAfter(-20), signedInAt: `${dayAfter(-20)}T05:00:00.000Z`, createdAt: `${dayAfter(-20)}T05:00:00.000Z`, ...over,
  });
  seed("k1", { company: "CoolAir", vehicleNumber: "MH43A1" });
  seed("k2", { name: "KIRAN joshi", phone: "+919000000001", visitorType: "vendor", day: dayAfter(-3), createdAt: `${dayAfter(-3)}T05:00:00.000Z` });
  seed("k3", { name: "Leela Joshi", phone: "09000000001", status: "on_site" });
  seed("k4", { name: "Called Off", status: "cancelled", signedInAt: "" });
  seed("k5", { name: "Other School", schoolId: "S2" });
  const find = async (who, phone) => call(who, "POST", "/api/visitors/find", { phone });

  const r = await find("reception", "+91 90000 00001");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.people, [
    { name: "KIRAN joshi", visitorType: "vendor", company: "CoolAir", vehicleNumber: "MH43A1", lastDay: dayAfter(-3), here: false },
    { name: "Leela Joshi", visitorType: "service", company: "", vehicleNumber: "", lastDay: dayAfter(-20), here: true },
  ]);
  assert.deepEqual((await find("otherSchl", "9000000001")).body.people.map(p => p.name), ["Other School"]);
  assert.deepEqual((await find("reception", "900000000")).body.people, [], "not a full number yet");
  assert.deepEqual((await find("reception", undefined)).body.people, []);
  assert.equal((await find("teacher", "9000000001")).status, 403);
  assert.equal((await find("parent", "9000000001")).status, 403);
});

// ── Remarks ──────────────────────────────────────────────────────────

const visitFor = async over => {
  const r = await call("reception", "POST", "/api/visitors", { ...walkIn, badgeNumber: "", visitorType: "prospective_parent", ...over });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.visit.id;
};
const signOut = id => call("reception", "POST", `/api/visitors/${id}/sign-out`);
const remark = (who, id, remarks) => call(who, "POST", `/api/my-visitors/${id}/remarks`, { remarks });
const pendingIds = async who => (await call(who, "GET", "/api/visitors/pending")).body.visits.map(v => v.id);

test("signing out frees the desk at once and leaves the visit waiting for the host's remarks", async () => {
  asked.length = 0;
  const id = await visitFor({ name: "Tour Family" });
  const out = await signOut(id);
  assert.equal(out.body.visit.status, "signed_out", "never held on site by missing remarks");
  assert.equal(out.body.visit.remarksState, "pending");
  assert.equal(out.body.visit.canRemark, false, "the desk does not write them");
  assert.equal(out.body.isHost, false);
  assert.deepEqual(asked, [id]);
  assert.ok((await pendingIds("reception")).includes(id));

  const mine = await call("teacher", "GET", "/api/my-visitors");
  assert.equal(mine.status, 200, "a host needs no Visitors page");
  assert.equal(mine.body.visits.find(v => v.id === id).canRemark, true);

  assert.equal((await remark("reception", id, "Fine")).body.code, "NOT_HOST");
  assert.equal((await remark("parent", id, "Fine")).status, 403);
  assert.equal((await remark("otherSchl", id, "Fine")).status, 404);
  assert.equal((await remark("teacher", id, "   ")).body.code, "NO_REMARKS");
  assert.equal((await remark("teacher", id, "x".repeat(501))).body.code, "REMARKS_TOO_LONG");
  const done = await remark("teacher", id, " Wants a January start. ");
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.visit.remarks, "Wants a January start.");
  assert.equal(done.body.visit.remarksState, "closed");
  assert.equal(done.body.visit.remarksByName, "Tara");
  assert.ok(!(await pendingIds("reception")).includes(id));
  assert.equal((await remark("teacher", id, "Changed my mind")).body.code, "HAS_REMARKS");
  assert.equal((await remark("admin", id, "Over the top")).body.code, "HAS_REMARKS");
});

test("a leader can close a pending visit for the host, but not before the visitor leaves", async () => {
  const id = await visitFor({ name: "Host Away", visitorType: "inspector" });
  assert.equal((await remark("admin", id, "Too soon")).body.code, "NOT_HOST");
  await signOut(id);
  const r = await remark("admin", id, "Tara is on leave; report due Friday.");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.visit.remarksByName, "Asha");
});

test("deliveries, and visits with no host, close at sign-out and ask nobody", async () => {
  asked.length = 0;
  for (const over of [{ name: "Courier", visitorType: "delivery" }, { name: "Nobody's", hostUserId: "" }]) {
    const out = await signOut(await visitFor(over));
    assert.equal(out.body.visit.remarksState, "", over.name);
  }
  assert.equal(asked.length, 0);
});

test("remarks written while the visitor is still here are kept, and sign-out asks for nothing", async () => {
  asked.length = 0;
  const id = await visitFor({ name: "Early Remarks" });
  assert.equal((await remark("teacher", id, "Agreed a trial day.")).body.visit.status, "on_site");
  const out = await signOut(id);
  assert.equal(out.body.visit.remarksState, "closed");
  assert.equal(out.body.visit.remarks, "Agreed a trial day.");
  assert.equal(asked.length, 0);
});

test("one reminder on a later day, one alert per host, never on a Sunday or twice", async () => {
  const { runOnce } = require("../services/visitorRemarksReminders");
  const ids = [await visitFor({ name: "Owed One" }), await visitFor({ name: "Owed Two" })];
  for (const id of ids) await signOut(id);
  const at = (n, hhmm) => new Date(`${dayAfter(n)}T${hhmm}:00+05:30`);
  const first = new Date(`${dayAfter(1)}T00:00:00Z`).getUTCDay() === 0 ? 2 : 1;
  const sent = [];
  const notify = async g => { sent.push(g); };
  assert.deepEqual(await runOnce({ now: new Date(`${TODAY}T18:00:00+05:30`), notify }), [], "not on the same day");
  assert.deepEqual(await runOnce({ now: at(first, "07:00"), notify }), [], "not before nine");
  let sunday = 1;
  while (new Date(`${dayAfter(sunday)}T00:00:00Z`).getUTCDay() !== 0) sunday++;
  assert.deepEqual(await runOnce({ now: at(sunday, "10:00"), notify }), [], "not on a Sunday");
  await runOnce({ now: at(first, "10:00"), notify });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].hostUserId, "t1");
  assert.ok(ids.every(id => sent[0].visits.some(v => v.id === id)), "all they owe, in one alert");
  await runOnce({ now: at(first, "11:00"), notify });
  assert.equal(sent.length, 1, "asked once only");
});
