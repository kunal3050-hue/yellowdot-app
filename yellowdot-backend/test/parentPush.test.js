/**
 * parentPush.test.js — a child's alert reaches every phone the parent uses
 *
 * Runs the real service against the Firestore emulator, in a school of its own.
 * FCM is replaced: nothing here ever leaves the machine.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const notif  = require("../services/notificationService");

const S = `pp-${Date.now()}`;
const DEAD = "messaging/registration-token-not-registered";
const parents = () => db.collection("parents");
let seq = 0;

let sent = [];
let refuse = {};     // token -> FCM error code
notif.setMessagingForTests(() => ({
  async send(msg, dryRun) {
    if (!dryRun) sent.push(msg);
    if (refuse[msg.token]) throw Object.assign(new Error("refused"), { code: refuse[msg.token] });
    return "ok";
  },
}));
test.after(() => notif.setMessagingForTests(null));
test.beforeEach(() => { sent = []; refuse = {}; });

async function family(extra = {}) {
  const n = ++seq;
  const f = { uid: `${S}-parent-${n}`, child: `${S}-child-${n}`, tok: x => `${S}-${n}-${x}` };
  await parents().doc(f.uid).set({ schoolId: S, studentIds: [f.child], ...extra });
  f.doc = async () => (await parents().doc(f.uid).get()).data();
  return f;
}

async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise(r => setTimeout(r, 20));
  }
  assert.fail("timed out");
}

const checkIn = f => notif.fireForStudent(f.child, S, {
  type: notif.TYPES.CHILD_CHECKED_IN, title: "Arrived", message: "At school",
  deepLink: "/parent-attendance", childId: f.child,
});
const pushedTo = () => sent.map(m => m.token).sort();

test("a check-in reaches every device, not only the last one signed in", async () => {
  const f = await family();
  await notif.storeFcmToken(f.uid, f.tok("phone"));
  await notif.storeFcmToken(f.uid, f.tok("tablet"));
  await checkIn(f);
  await until(() => sent.length >= 2);
  assert.deepEqual(pushedTo(), [f.tok("phone"), f.tok("tablet")]);
  assert.equal(sent[0].data.title, "Arrived");
});

test("a dead device is forgotten and does not stop the working one", async () => {
  const f = await family();
  await notif.storeFcmToken(f.uid, f.tok("old"));
  await notif.storeFcmToken(f.uid, f.tok("new"));
  refuse[f.tok("old")] = DEAD;
  await checkIn(f);
  await until(async () => (await f.doc()).fcmTokens.length === 1);
  assert.deepEqual(pushedTo(), [f.tok("new"), f.tok("old")]);
  assert.deepEqual((await f.doc()).fcmTokens, [f.tok("new")]);
});

test("a passing FCM failure does not cost the parent their device", async () => {
  const f = await family();
  await notif.storeFcmToken(f.uid, f.tok("phone"));
  refuse[f.tok("phone")] = "messaging/internal-error";
  await checkIn(f);
  await until(() => sent.length === 1);
  await new Promise(r => setTimeout(r, 100));
  assert.deepEqual((await f.doc()).fcmTokens, [f.tok("phone")]);
});

test("a phone saved before the list existed still gets alerts, and joins the list", async () => {
  const f = await family({ fcmToken: `${S}-legacy` });
  await checkIn(f);
  await until(() => sent.length === 1);
  assert.deepEqual(pushedTo(), [`${S}-legacy`]);

  await notif.storeFcmToken(f.uid, f.tok("second"));
  const doc = await f.doc();
  assert.deepEqual(doc.fcmTokens, [`${S}-legacy`, f.tok("second")]);
  assert.equal("fcmToken" in doc, false);
});

test("a dead phone saved the old way is forgotten too", async () => {
  const f = await family({ fcmToken: `${S}-legacy-dead` });
  refuse[`${S}-legacy-dead`] = DEAD;
  await checkIn(f);
  await until(async () => !("fcmToken" in await f.doc()));
});

test("a phone handed to another parent leaves the first one, however it was saved", async () => {
  const shared = `${S}-shared`;
  const a = await family({ fcmToken: shared });
  const b = await family();
  const c = await family();
  await notif.storeFcmToken(b.uid, shared);
  assert.equal("fcmToken" in await a.doc(), false);
  await notif.storeFcmToken(c.uid, shared);
  assert.deepEqual((await b.doc()).fcmTokens, []);
  assert.deepEqual((await c.doc()).fcmTokens, [shared]);
});

test("reopening the app does not add the device twice; the newest few are kept", async () => {
  const f = await family();
  for (let i = 0; i < notif.MAX_DEVICES + 1; i++) await notif.storeFcmToken(f.uid, f.tok(i));
  await notif.storeFcmToken(f.uid, f.tok(notif.MAX_DEVICES));
  assert.deepEqual((await f.doc()).fcmTokens, [1, 2, 3, 4, 5].map(f.tok));
});

test("a phone that comes back with a cancelled registration is told so, and nothing is sent", async () => {
  const f = await family();
  assert.equal(await notif.storeFcmToken(f.uid, f.tok("phone")), true);
  refuse[f.tok("phone")] = DEAD;
  assert.equal(await notif.storeFcmToken(f.uid, f.tok("phone")), false);
  assert.deepEqual((await f.doc()).fcmTokens, []);
  assert.equal(await notif.storeFcmToken(f.uid, f.tok("renewed")), true);
  assert.deepEqual((await f.doc()).fcmTokens, [f.tok("renewed")]);
  assert.deepEqual(sent, []);
});

test("FCM being unreachable does not turn a phone away", async () => {
  const f = await family();
  refuse[f.tok("phone")] = "messaging/server-unavailable";
  assert.equal(await notif.storeFcmToken(f.uid, f.tok("phone")), true);
});

test("signing out removes only that device", async () => {
  const f = await family();
  await notif.storeFcmToken(f.uid, f.tok("phone"));
  await notif.storeFcmToken(f.uid, f.tok("tablet"));
  await notif.removeFcmToken(f.uid, f.tok("tablet"));
  assert.deepEqual((await f.doc()).fcmTokens, [f.tok("phone")]);
});
