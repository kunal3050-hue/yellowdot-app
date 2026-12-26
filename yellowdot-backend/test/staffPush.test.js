/**
 * staffPush.test.js — urgent staff alerts reach phones, not only the bell
 *
 * Runs the real services against the Firestore emulator, in a school of its
 * own. FCM is replaced: nothing here ever leaves the machine.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const svc     = require("../services/staffNotificationService");
const devices = require("../services/staffDeviceService");
const router  = require("../routes/staffNotificationRoutes");
const roleSvc = require("../services/roleService");

// Built-in roles answer with the permissions a new school is given (see
// staffNotifications.test.js).
const realAccess = roleSvc.getLoginAccess;
roleSvc.getLoginAccess = async (role, roleId, schoolId) => {
  const builtIn = !roleId && roleSvc.SYSTEM_ROLES.find(r => r.roleId === role);
  return builtIn
    ? { roleId: role, permissions: roleSvc.deriveRouteKeys(builtIn.permissions), roleMatrix: builtIn.permissions }
    : realAccess(role, roleId, schoolId);
};

const S = `sp-${Date.now()}`;
const id = name => `${S}-${name}`;
const tok = name => `${S}-token-${name}`;

const USERS = {
  owner:   { role: "center_owner" },
  mirror:  { role: "center_owner", aliasOf: id("owner") },   // the owner's Google login
  adminA:  { role: "center_admin", centerId: "A" },
  teacher: { role: "teacher", centerId: "A" },
  desk:    { role: "reception", centerId: "A" },
};

// ── A pretend FCM ────────────────────────────────────────────────────
let sent = [];
let answer = () => ({});          // per token: {} delivered, or { code } refused
let broken = null;                // an Error FCM itself throws
devices.setMessagingForTests(() => ({
  async send(msg, dryRun) {
    assert.equal(dryRun, true, "a single send is only ever a check");
    const { code } = answer(msg.token);
    if (code) throw Object.assign(new Error("refused"), { code });
    return "ok";
  },
  async sendEachForMulticast(msg) {
    if (broken) throw broken;
    sent.push(msg);
    const responses = msg.tokens.map(t => {
      const { code } = answer(t);
      return code ? { success: false, error: { code } } : { success: true };
    });
    return { successCount: responses.filter(r => r.success).length, responses };
  },
}));
test.after(() => devices.setMessagingForTests(null));
test.beforeEach(() => { sent = []; answer = () => ({}); broken = null; });

const tokensOf = async name => ((await db.collection("staffDevices").doc(id(name)).get()).data()?.tokens) || [];
const pushedTo = () => sent.flatMap(m => m.tokens).sort();
const inbox    = name => svc.list({ schoolId: S, userId: id(name) });

test.before(async () => {
  for (const [name, u] of Object.entries(USERS)) {
    await db.collection("users").doc(id(name)).set({ schoolId: S, status: "active", name, ...u });
  }
  for (const name of ["owner", "adminA", "teacher", "desk"]) {
    await devices.storeToken({ userId: id(name), token: tok(name) });
  }
});

// ── The routes ───────────────────────────────────────────────────────

async function call(method, user, body) {
  const layer = router.stack.find(l => l.route?.path === "/api/staff-notifications/fcm-token" && l.route.methods[method]);
  assert.ok(layer, `no ${method} fcm-token`);
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await layer.route.stack[0].handle({ user, body, method, path: "/fcm-token" }, res);
  return res;
}

test("a Google sign-in stores the device on the original login, never the mirror", async () => {
  const google = { role: "center_owner", schoolId: S, userId: id("mirror"), accountId: id("owner") };
  const res = await call("post", google, { token: tok("owner-phone") });
  assert.equal(res.code, 200);
  assert.equal(res.body.stored, true);
  assert.deepEqual(await tokensOf("owner"), [tok("owner"), tok("owner-phone")]);
  assert.equal((await db.collection("staffDevices").doc(id("mirror")).get()).exists, false);

  await call("delete", google, { token: tok("owner-phone") });
  assert.deepEqual(await tokensOf("owner"), [tok("owner")]);
});

test("a device whose registration FCM has cancelled is told so and not kept", async () => {
  const user = { role: "teacher", schoolId: S, userId: id("expired"), accountId: id("expired") };
  await call("post", user, { token: tok("expired") });
  answer = () => ({ code: "messaging/registration-token-not-registered" });
  const res = await call("post", user, { token: tok("expired") });
  assert.deepEqual([res.body.stored, res.body.expired], [false, true]);
  assert.deepEqual(await tokensOf("expired"), []);
});

test("a save without a token is refused, and a platform operator stores nothing", async () => {
  const admin = { role: "center_admin", schoolId: S, userId: id("adminA"), accountId: id("adminA") };
  assert.equal((await call("post", admin, {})).code, 400);
  assert.equal((await call("post", admin, { token: 42 })).code, 400);
  const operator = { role: "platform_admin", userId: "op" };
  assert.equal((await call("post", operator, { token: tok("op") })).body.stored, false);
  assert.equal((await db.collection("staffDevices").doc("op").get()).exists, false);
});

test("a shared tablet belongs only to whoever signed in on it last", async () => {
  await devices.storeToken({ userId: id("desk"), token: tok("tablet") });
  await devices.storeToken({ userId: id("teacher"), token: tok("tablet") });
  assert.deepEqual(await tokensOf("desk"), [tok("desk")]);
  assert.deepEqual(await tokensOf("teacher"), [tok("teacher"), tok("tablet")]);
  await devices.removeToken({ userId: id("teacher"), token: tok("tablet") });
  assert.deepEqual(await tokensOf("teacher"), [tok("teacher")]);
});

test("one person keeps at most a handful of devices, newest kept", async () => {
  const many = Array.from({ length: devices.MAX_DEVICES + 2 }, (_, i) => `${S}-many-${i}`);
  for (const t of many) await devices.storeToken({ userId: id("many"), token: t });
  await devices.storeToken({ userId: id("many"), token: many[3] });   // seen again: newest
  const kept = await tokensOf("many");
  assert.equal(kept.length, devices.MAX_DEVICES);
  assert.equal(kept.at(-1), many[3]);
  assert.ok(!kept.includes(many[0]));
});

// ── What is pushed ───────────────────────────────────────────────────

const medicine = over => ({
  schoolId: S, centerId: "A", studentName: "Diya Patel", medicineName: "Calpol", dosage: "5 ml",
  times: ["13:00"], startDate: "2026-12-20", endDate: "2026-12-20", ...over,
});

test("a medicine request rings the bell and every dose-giver's phone, opening the log", async () => {
  const told = await svc.medicationRequested(medicine());
  assert.ok(told.length > 0);
  assert.equal(sent.length, 1);
  const [msg] = sent;
  // Data-only, or the SDK shows a second, dead copy beside the worker's.
  assert.equal(msg.notification, undefined);
  assert.equal(msg.data.title, "Medicine for Diya Patel");
  assert.equal(msg.data.body, (await inbox("teacher"))[0].message);
  assert.equal(msg.data.type, "medication_requested");
  assert.equal(msg.data.deepLink, "/medication");
  assert.ok(Object.values(msg.data).every(v => typeof v === "string"), "FCM data values must be strings");
  assert.equal(msg.webpush.headers.Urgency, "high");
  // Each recipient's stored devices, and only theirs.
  const expected = (await Promise.all(told.map(u => tokensOf(u.slice(S.length + 1))))).flat().sort();
  assert.deepEqual(pushedTo(), expected);
  assert.ok(pushedTo().includes(tok("teacher")));
});

test("stopping a medicine is pushed too", async () => {
  await svc.medicationStopped(medicine());
  assert.equal(sent[0].data.type, "medication_stopped");
});

test("dose reminders and incidents are pushed by type, whatever their priority", () => {
  for (const type of ["medication_due", "medication_overdue", "medication_requested", "medication_stopped", "incident_reported"]) {
    assert.equal(svc.shouldPush(type, "medium"), true, type);
  }
  assert.equal(svc.shouldPush("pickup_rejected", "high"), true);
  assert.equal(svc.shouldPush("leave_requested", "medium"), false);
  assert.equal(svc.shouldPush("incident_acknowledged", "low"), false);
});

test("every incident is pushed to the leaders, low severity included", async () => {
  await svc.incidentReported({
    id: "INC-9", schoolId: S, incidentType: "Minor Fall", severity: "low", location: "Playground",
    studentName: "Diya Patel",
  }, { centerId: "A" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].data.deepLink, "/incidents?open=INC-9");
  assert.ok(pushedTo().includes(tok("owner")));
  assert.ok(!pushedTo().includes(tok("teacher")));
});

test("routine alerts stay on the bell only", async () => {
  await svc.leaveRequested({
    requestId: "LR-1", schoolId: S, centerId: "A", staffId: "none", displayName: "Tara",
    leaveName: "Casual Leave", fromDate: "2026-12-20", toDate: "2026-12-21", status: "pending",
  });
  assert.ok((await inbox("owner")).some(n => n.type === "leave_requested"));
  assert.equal(sent.length, 0);
});

test("whoever caused the alert gets no push about it", async () => {
  await svc.medicationRequested(medicine(), { actor: { userId: id("teacher"), accountId: id("teacher") } });
  assert.ok(!pushedTo().includes(tok("teacher")));
  assert.ok(pushedTo().length > 0);
});

test("a device FCM calls dead is forgotten; the others still get it", async () => {
  await devices.storeToken({ userId: id("teacher"), token: tok("old-phone") });
  answer = t => (t === tok("old-phone") ? { code: "messaging/registration-token-not-registered" } : {});
  const delivered = await devices.push([id("teacher"), id("desk")], { type: "x", title: "t", message: "m", deepLink: "/" });
  assert.equal(delivered, 2);
  assert.deepEqual(await tokensOf("teacher"), [tok("teacher")]);
});

test("a failing push never fails the alert", async () => {
  broken = new Error("FCM is down");
  const before = (await inbox("teacher")).length;
  const told = await svc.medicationRequested(medicine({ medicineName: "Zyrtec" }));
  assert.ok(told.includes(id("teacher")));
  const after = await inbox("teacher");
  assert.equal(after.length, before + 1);
  assert.equal(after[0].title, "Medicine for Diya Patel");
});

test("nobody with no device is a problem", async () => {
  const delivered = await devices.push([id("nobody")], { type: "x", title: "t", message: "m", deepLink: "/" });
  assert.equal(delivered, 0);
  assert.equal(sent.length, 0);
});
