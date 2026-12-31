/** A sample school sends nothing out and takes no real addresses. Runs against the emulator. */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const { isDemoSchool, realEmailIn, demoSchoolGuard } = require("../services/demoSchool");

const RUN = `demo-t-${Date.now()}`, REAL = `${RUN}-real`, DEMO = `${RUN}-demo`;
test.before(() => Promise.all([
  db.doc(`tenants/${REAL}`).set({ tenantId: REAL, status: "active" }),
  db.doc(`tenants/${DEMO}`).set({ tenantId: DEMO, status: "active", isDemo: true }),
]));

test("only a school marked as a demo is one; Little Stars always is", async () => {
  assert.equal(await isDemoSchool("little-stars"), true);
  assert.equal(await isDemoSchool(DEMO), true);
  assert.equal(await isDemoSchool(REAL), false);
  assert.equal(await isDemoSchool(""), false);
});

test("a real email address is refused in a sample school only", async () => {
  const ask = async (schoolId, body) => {
    let out = "passed";
    await demoSchoolGuard({ method: "POST", body, user: { schoolId } }, { status(c) { out = c; return this; }, json() {} }, () => {});
    return out;
  };
  assert.equal(await ask(DEMO, { child: { motherEmail: "someone@example.com" } }), 400);
  assert.equal(await ask(DEMO, { motherEmail: "asha@littlestars.demo" }), "passed");
  assert.equal(await ask(REAL, { motherEmail: "someone@example.com" }), "passed");
  assert.equal(realEmailIn({ a: ["x@y.demo", { b: "Write to p@q.com" }] }), "p@q.com");
});

test("WhatsApp and SMS: a sample school's message is never handed to MSG91", async () => {
  const keep = { ...process.env };
  const msg91 = require("../services/msg91Client");
  let calls = 0;
  msg91.setHttpForTests(async () => { calls++; return { ok: true, status: 200, json: async () => ({ status: "success", type: "success", request_id: "r", message: "r" }) }; });
  Object.assign(process.env, { MSG91_AUTHKEY: "k", MSG91_WHATSAPP_NUMBER: "911", PARENT_MESSAGES_SEND: "on" });
  const svc = require("../services/parentMessageService");
  for (const status of ["queued", "sending"]) {
    const id = `${DEMO}-${status}`;
    await db.doc(`parentMessages/${id}`).set({ id, schoolId: DEMO, status, phone: "919800000000", template: "notice", values: ["a", "b"], tries: 0,
      createdAt: new Date().toISOString(), updatedAt: new Date(Date.now() - 6 * 60000).toISOString() });
  }
  await svc.runOnce({});
  for (const status of ["queued", "sending"]) {
    const d = (await db.doc(`parentMessages/${DEMO}-${status}`).get()).data();
    assert.equal(d.status, "not_sent", status);
    assert.match(d.reason, /sample school/);
  }
  assert.equal(calls, 0);
  msg91.setHttpForTests(null);
  for (const k of ["MSG91_AUTHKEY", "MSG91_WHATSAPP_NUMBER", "PARENT_MESSAGES_SEND"]) if (keep[k] === undefined) delete process.env[k];
});

test("phone alerts: parents and staff of a sample school get none", async () => {
  const notif = require("../services/notificationService"), devices = require("../services/staffDeviceService");
  let pushed = 0;
  const fake = () => ({ send: async () => { pushed++; }, sendEachForMulticast: async m => { pushed++; return { successCount: m.tokens.length, responses: m.tokens.map(() => ({ success: true })) }; } });
  notif.setMessagingForTests(fake); devices.setMessagingForTests(fake);
  const staffNotif = require("../services/staffNotificationService");
  for (const [schoolId, want] of [[DEMO, 0], [REAL, 2]]) {
    pushed = 0;
    await db.doc(`parents/${schoolId}-p`).set({ schoolId, studentIds: [`${schoolId}-kid`], fcmToken: "t", fcmTokens: ["t"] });
    await db.doc(`staffDevices/${schoolId}-s`).set({ tokens: ["s"] });
    await notif.fireForStudent(`${schoolId}-kid`, schoolId, { type: "notice", title: "T", message: "M" });
    await staffNotif._send({ schoolId, to: [`${schoolId}-s`], type: "incident", title: "T", message: "M", priority: "high" });
    await new Promise(ok => setTimeout(ok, 300));
    assert.equal(pushed, want, schoolId);
  }
  notif.setMessagingForTests(null); devices.setMessagingForTests(null);
});

test("email: made-up addresses are dropped and bills are not mailed", async () => {
  const mail = require("../services/mailService");
  assert.match((await mail.sendMail({ to: "asha@littlestars.demo", subject: "x" })).reason, /No recipient/);
  const bills = require("../services/billingMailService");
  assert.match((await bills.sendFor("invoice", "any", { schoolId: DEMO })).reason, /sample school/);
});

test("adding someone by email cannot take over a login of another school, or a platform one", async () => {
  const users = require("../services/userService");
  const uid = `${RUN}-u`, email = `${RUN}@example.com`;
  await db.doc(`users/${uid}`).set({ userId: uid, email, role: "teacher", schoolId: REAL });
  await assert.rejects(users.create({ uid, name: "X", email, role: "teacher", schoolId: DEMO }), { code: "DUPLICATE" });
  assert.equal((await db.doc(`users/${uid}`).get()).data().schoolId, REAL);
  await users.create({ uid, name: "X", email, role: "teacher", schoolId: REAL });           // their own school may
  await db.doc(`users/${uid}`).set({ role: "developer" }, { merge: true });
  await assert.rejects(users.create({ uid, name: "X", email, role: "teacher", schoolId: REAL }), { code: "DUPLICATE" });
  await db.doc(`platformUsers/${uid}-p`).set({ email: `op-${email}` });
  await assert.rejects(users.create({ uid: `${uid}-new`, name: "X", email: `op-${email}`, role: "teacher", schoolId: REAL }), { code: "DUPLICATE" });
  await db.doc(`franchiseOrgs/${uid}-f`).set({ memberEmails: [`hq-${email}`] });
  await assert.rejects(users.create({ uid: `${uid}-hq`, name: "X", email: `hq-${email}`, role: "teacher", schoolId: REAL }), { code: "DUPLICATE" });
});
