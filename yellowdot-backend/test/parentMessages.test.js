/**
 * parentMessages.test.js — WhatsApp and SMS to parents
 *
 * The real service and routes against the in-memory fakeFirestore. MSG91 is
 * replaced by a recorder at the HTTP call, so the requests checked here are
 * exactly what would be sent.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const fs      = require("node:fs");
const path    = require("node:path");
const express = require("express");

const { db } = require("../firebaseAdmin");
const { createFakeFirestore } = require("./helpers/fakeFirestore");

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
const CALLERS = {
  owner:   { userId: "o1", name: "Omar", role: "center_owner", schoolId: "S1", permissions: ["whatsapp-sms"], roleMatrix: { whatsapp_sms: { view: true, edit: true } } },
  viewer:  { userId: "c1", name: "Chandra", role: "center_admin", schoolId: "S1", permissions: ["whatsapp-sms"], roleMatrix: { whatsapp_sms: { view: true, edit: false } } },
  teacher: { userId: "t1", name: "Tara", role: "teacher", schoolId: "S1", permissions: [], roleMatrix: {} },
  other:   { userId: "o2", name: "Zed", role: "center_owner", schoolId: "S2", permissions: ["whatsapp-sms"], roleMatrix: { whatsapp_sms: { view: true, edit: true } } },
};
const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, res, next) => { req.user = CALLERS[req.get("x-test-user")]; return req.user ? next() : res.status(401).end(); },
});

const msg91 = require("../services/msg91Client");
const T     = require("../services/parentMessageTemplates");
const svc   = require("../services/parentMessageService");
const notif = require("../services/notificationService");
const { text } = require("../services/notificationText");
const dayBefore = require("../services/dayBeforeReminders");

// firebaseAdmin has read it; msg91Client refuses to send while it is set.
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const SMS_IDS = Object.keys(T.TEMPLATES).map(k => `${k}:sms-${k}`).join(",");

let fake, calls, answer;
test.beforeEach(() => {
  fake = createFakeFirestore();
  db.collection = fake.collection; db.runTransaction = fake.runTransaction; db.batch = fake.batch;
  delete process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.PARENT_MESSAGES_MONTHLY_LIMIT;
  Object.assign(process.env, { MSG91_AUTHKEY: "test-key", MSG91_WHATSAPP_NUMBER: "910000000000", MSG91_SMS_TEMPLATE_IDS: SMS_IDS, MSG91_WEBHOOK_SECRET: "test-secret" });
  calls = [];
  answer = {};
  msg91.setHttpForTests(async (url, opts) => {
    const channel = url.includes("whatsapp") ? "whatsapp" : "sms";
    const body = JSON.parse(opts.body);
    calls.push({ channel, body, headers: opts.headers });
    const custom = answer[channel]?.();
    if (custom instanceof Error) throw custom;
    if (custom) return new Response(JSON.stringify(custom.body), { status: custom.status });
    return new Response(JSON.stringify(channel === "whatsapp"
      ? { status: "success", hasError: false, request_id: `wa-${calls.length}` }
      : { type: "success", message: `sms-${calls.length}` }), { status: 200 });
  });
  fake.seed("settings", "parentMessages_S1", { enabled: true, groups: {} });
  fake.seed("settings", "school_S1", { name: "Sunrise Preschool" });
  fake.seed("students", "K1", { studentId: "K1", schoolId: "S1", studentName: "Aarav Shah", status: "Active", classId: "c1", motherWhatsApp: "+91 98765 43210", fatherWhatsApp: "09876500001", motherName: "Lata", fatherName: "Raj" });
  fake.seed("students", "K2", { studentId: "K2", schoolId: "S1", studentName: "Mira Shah", status: "Active", classId: "c2", motherWhatsApp: "9876543210", fatherWhatsApp: "" });
  fake.seed("students", "K3", { studentId: "K3", schoolId: "S1", studentName: "Left Early", status: "Inactive", motherWhatsApp: "9000000003" });
  fake.seed("students", "K9", { studentId: "K9", schoolId: "S2", studentName: "Far Away", status: "Active", motherWhatsApp: "9000000009" });
});
test.after(() => { process.env.FIRESTORE_EMULATOR_HOST = EMULATOR; msg91.setHttpForTests(null); });

const messages = () => fake.all("parentMessages");
const BILL = { type: "fee_invoice", ...text("feeInvoice", { name: "Aarav", amount: "₹5,000", dueDate: "2026-12-31", _variant: "due" }) };
const PICKUP = { type: "pickup_request", ...text("pickupRequest", { name: "Aarav Shah", person: "Ramesh", relation: "Uncle", staff: "Tara" }) };
const bill = (over = {}) => svc.fromAlert({ schoolId: "S1", studentId: "K1", payload: BILL, ...over });

// ── Numbers ──────────────────────────────────────────────────────────────────

test("phone numbers: Indian mobiles in any form, foreign ones only when typed with +", () => {
  for (const v of ["9876543210", "09876543210", "+91 98765 43210", "91-9876543210", "0091 9876543210"]) assert.equal(svc.normalisePhone(v), "919876543210", v);
  assert.equal(svc.normalisePhone("+971 50 123 4567"), "971501234567");
  for (const v of ["", null, "12345", "0221234567", "971501234567", "+91 12345"]) assert.equal(svc.normalisePhone(v), "", String(v));
});

// ── What goes out ────────────────────────────────────────────────────────────

test("a bill goes to both parents on WhatsApp, in the format MSG91 documents, and no SMS", async () => {
  await bill();
  assert.deepEqual(calls.map(c => c.channel), ["whatsapp", "whatsapp"]);
  const { body, headers } = calls[0];
  assert.equal(headers.authkey, "test-key");
  assert.equal(body.integrated_number, "910000000000");
  assert.equal(body.content_type, "template");
  assert.equal(body.payload.template.name, "kueboxs_fee_bill");
  const [entry] = body.payload.template.to_and_components;
  assert.deepEqual(entry.to, ["919876543210"]);
  assert.deepEqual(Object.values(entry.components).map(c => c.value), ["Sunrise Preschool", "Aarav", "Rs 5,000", "31 Dec"]);
  assert.ok(messages().every(m => m.status === "sent"));
  assert.equal((await svc.getUsage("S1", messages()[0].schoolDay.slice(3, 10))).whatsapp, 2);
});

test("notificationService hands alerts over even when no parent has ever signed in", async () => {
  await notif.fireForStudent("K1", "S1", BILL);
  for (let i = 0; i < 100 && messages().filter(m => m.status === "sent").length < 2; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(messages().length, 2);
});

test("a school-wide notice reaches each phone once, and only this school's active children", async () => {
  await svc.fromAlert({ schoolId: "S1", payload: { type: "announcement", ...text("announcement", { title: "Sports\nday" }) } });
  assert.deepEqual(messages().map(m => m.phone).sort(), ["919876500001", "919876543210"]);
  assert.equal(messages()[0].values[1], "Sports day", "WhatsApp refuses line breaks");
});

test("nothing goes out when off, when the group is off, or for everyday alerts", async () => {
  fake.seed("settings", "parentMessages_S1", { enabled: true, groups: { fees: false } });
  await bill();
  fake.seed("settings", "parentMessages_S1", { enabled: false });
  await bill();
  await svc.fromAlert({ schoolId: "S2", studentId: "K9", payload: BILL });
  fake.seed("settings", "parentMessages_S1", { enabled: true });
  await svc.fromAlert({ schoolId: "S1", studentId: "K1", payload: { type: "nap_started", ...text("napStarted", { name: "A", time: "1:00" }) } });
  await svc.fromAlert({ schoolId: "S1", studentId: "K9", payload: BILL });   // another school's child
  assert.equal(calls.length, 0);
  assert.equal(messages().length, 0);
});

test("never sends from the emulator or without an account", async () => {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
  await bill();
  delete process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.MSG91_AUTHKEY;
  await bill();
  assert.equal(calls.length, 0);
  assert.equal(messages().length, 4);
  assert.ok(messages().every(m => m.status === "not_sent" && m.reason));
});

// ── SMS when WhatsApp fails ──────────────────────────────────────────────────

test("WhatsApp refused at once: SMS follows, values cut to what DLT allows", async () => {
  answer.whatsapp = () => ({ status: 400, body: { errors: "Template not approved" } });
  fake.seed("settings", "school_S1", { name: "The Very Long Named Sunrise International Preschool" });
  await bill();
  const sms = calls.filter(c => c.channel === "sms");
  assert.equal(sms.length, 2);
  assert.equal(sms[0].body.template_id, "sms-fee_bill");
  const r = sms[0].body.recipients[0];
  assert.equal(r.var3, "Rs 5,000");
  assert.ok(r.var1.length <= 30, r.var1);
  assert.match(r.CRQID, /^[\w.-]{1,80}$/);
  assert.ok(messages().every(m => m.status === "sms_sent" && /not approved/.test(m.reason)));
});

test("WhatsApp reported failed later: one SMS, however often the report repeats", async () => {
  await bill();
  const m = messages()[0];
  await svc.whatsappReport({ requestId: m.waRequestId, event: "failed", reason: "131026: not on WhatsApp" });
  await svc.whatsappReport({ requestId: m.waRequestId, event: "failed" });
  const sms = calls.filter(c => c.channel === "sms");
  assert.equal(sms.length, 1);
  assert.equal(sms[0].body.recipients[0].mobiles, m.phone);
  const after = fake.peek("parentMessages", m.id);
  assert.equal(after.status, "sms_sent");
  await svc.smsReport({ requestId: after.smsRequestId, status: "1" });
  assert.equal(fake.peek("parentMessages", m.id).status, "sms_delivered");
});

test("delivered then read; a late 'failed' or an out-of-order 'delivered' changes nothing", async () => {
  await bill();
  const { id, waRequestId: requestId } = messages()[0];
  await svc.whatsappReport({ requestId, event: "read" });
  await svc.whatsappReport({ requestId, event: "delivered" });
  await svc.whatsappReport({ requestId, event: "failed" });
  assert.equal(fake.peek("parentMessages", id).status, "read");
  assert.equal(calls.filter(c => c.channel === "sms").length, 0);
  assert.equal(await svc.whatsappReport({ requestId: "unknown", event: "read" }), false);
});

test("both fail: the message says why", async () => {
  answer.whatsapp = () => ({ status: 400, body: {} });
  answer.sms = () => ({ status: 200, body: { type: "error", message: "Low balance" } });
  await bill();
  assert.ok(messages().every(m => m.status === "failed" && /Low balance/.test(m.reason)));
});

test("MSG91 unreachable: tried again by the minute pass, SMS after three tries", async () => {
  answer.whatsapp = () => new TypeError("network");
  await bill();
  assert.ok(messages().every(m => m.status === "queued"));
  assert.equal(calls.filter(c => c.channel === "sms").length, 0);
  await svc.runOnce({ now: Date.now() + 60000 });
  await svc.runOnce({ now: Date.now() + 60000 });
  assert.equal(calls.filter(c => c.channel === "whatsapp").length, 6);
  assert.equal(calls.filter(c => c.channel === "sms").length, 2);
});

test("urgent: SMS when WhatsApp is not delivered in 10 minutes; ordinary messages just wait", async () => {
  await svc.fromAlert({ schoolId: "S1", studentId: "K1", payload: PICKUP });
  await bill();
  const [mother] = messages().filter(m => m.urgent);
  await svc.whatsappReport({ requestId: mother.waRequestId, event: "delivered" });
  await svc.runOnce({ now: Date.now() + 5 * 60000 });
  assert.equal(calls.filter(c => c.channel === "sms").length, 0);
  await svc.runOnce({ now: Date.now() + 11 * 60000 });
  await svc.runOnce({ now: Date.now() + 12 * 60000 });
  const sms = calls.filter(c => c.channel === "sms");
  assert.equal(sms.length, 1);
  assert.equal(sms[0].body.template_id, "sms-pickup");
  assert.notEqual(sms[0].body.recipients[0].mobiles, mother.phone);
});

test("after a restart: a message stuck mid-send goes by SMS, one hours old is dropped", async () => {
  const at = new Date().toISOString();
  const base = { schoolId: "S1", template: "notice", values: ["S", "T"], phone: "919876543210", tries: 1, createdAt: at, updatedAt: at };
  fake.seed("parentMessages", "a", { ...base, id: "a", status: "sending" });
  fake.seed("parentMessages", "b", { ...base, id: "b", status: "queued", createdAt: new Date(Date.now() - 3 * 3600e3).toISOString() });
  await svc.runOnce({ now: Date.now() + 6 * 60000 });
  assert.equal(fake.peek("parentMessages", "a").status, "sms_sent");
  assert.equal(fake.peek("parentMessages", "b").status, "not_sent");
  assert.deepEqual(calls.map(c => c.channel), ["sms"]);
});

// ── Limits and stops ─────────────────────────────────────────────────────────

test("the monthly limit stops ordinary messages, never urgent ones", async () => {
  process.env.PARENT_MESSAGES_MONTHLY_LIMIT = "1";
  await bill();
  assert.deepEqual(messages().map(m => m.status).sort(), ["not_sent", "sent"]);
  await svc.fromAlert({ schoolId: "S1", studentId: "K1", payload: PICKUP });
  assert.equal(messages().filter(m => m.urgent && m.status === "sent").length, 2);
});

test("STOP from a parent holds for every school until START; a school can also stop a number", async () => {
  assert.equal(await svc.inbound({ phone: "919876543210", text: " stop. " }), "stopped");
  assert.equal(await svc.inbound({ phone: "919876500001", text: "please stop by the office" }), null);
  await bill();
  assert.deepEqual(calls.map(c => c.body.payload.template.to_and_components[0].to[0]), ["919876500001"]);
  await svc.inbound({ phone: "919876543210", text: "START" });
  await svc.addStop("S1", "98765 00001", { id: "o1", name: "Omar" });
  calls.length = 0;
  await bill();
  assert.deepEqual(calls.map(c => c.body.payload.template.to_and_components[0].to[0]), ["919876543210"]);
  assert.deepEqual(await svc.listStops("S2"), []);
});

// ── Wording ──────────────────────────────────────────────────────────────────

test("every alert that goes out has wording, a group and a real alert type", () => {
  const types = new Set(Object.values(notif.TYPES));
  for (const [type, a] of Object.entries(T.ALERTS)) {
    assert.ok(types.has(type), `${type} is not a notification type`);
    assert.ok(T.TEMPLATES[a.template], `${type}: template`);
    assert.ok(T.GROUPS.some(g => g.id === a.group), `${type}: group`);
  }
  const guide = fs.readFileSync(path.join(__dirname, "../../docs/whatsapp-sms/SETUP.md"), "utf8");
  for (const [key, t] of Object.entries(T.TEMPLATES)) {
    const n = (t.body.match(/\{\{\d+\}\}/g) || []).length;
    assert.equal(t.sample.length, n, `${key}: samples`);
    assert.equal(T.values(key, {}).length, n, `${key}: values`);
    assert.ok(T.values(key, {}).every(Boolean), `${key}: a blank value would be refused`);
    // Meta refuses wording that starts or ends with a variable.
    assert.doesNotMatch(t.body, /^\{\{|\}\}[.!]?$/, key);
    for (const wording of [`${T.WA_PREFIX}${key}`, t.body, T.smsBody(key)]) assert.ok(guide.includes(wording), `SETUP.md is missing: ${wording}`);
  }
});

// ── Tomorrow's events and meetings ───────────────────────────────────────────

test("the day before: events by class, booked meetings only, once each", async () => {
  const now = new Date("2026-12-28T06:00:00Z");   // 11:30 school time
  fake.seed("events", "E1", { schoolId: "S1", title: "Annual Day", eventDate: "2026-12-29", startTime: "10:00", appliesTo: "selected", classIds: ["c1"], pushToParentApp: true });
  fake.seed("events", "E2", { schoolId: "S1", title: "Hidden", eventDate: "2026-12-29", appliesTo: "all", pushToParentApp: false });
  fake.seed("events", "E3", { schoolId: "S1", title: "Later", eventDate: "2026-12-30", appliesTo: "all", pushToParentApp: true });
  fake.seed("ptms", "P1", { schoolId: "S1", title: "Term 2", meetingDate: "2026-12-29" });
  fake.seed("ptmBookings", "B1", { ptmId: "P1", slotId: "SL1", studentId: "K2", status: "confirmed" });
  fake.seed("ptmBookings", "B2", { ptmId: "P1", slotId: "SL2", studentId: "K1", status: "cancelled" });
  fake.seed("ptmSlots", "SL1", { startTime: "10:30" });
  const told = [];
  const notify = async (studentId, schoolId, p) => { told.push([studentId, p.type, p.message]); };
  assert.deepEqual(await dayBefore.runOnce({ now: new Date("2026-12-28T02:00:00Z"), notify }), [], "not before 10:00");
  await dayBefore.runOnce({ now, notify });
  await dayBefore.runOnce({ now, notify });
  assert.deepEqual(told, [
    ["K1", "event_reminder", "Annual Day is on 29 Dec at 10:00."],
    ["K2", "ptm_reminder", "Your meeting for Mira is on 29 Dec at 10:30."],
  ]);
});

test("one event, two children, one phone: one WhatsApp", async () => {
  const payload = { type: "event_reminder", onceKey: "event_E1_2026-12-29", ...text("eventReminder", { title: "Annual Day", date: "2026-12-29" }) };
  await svc.fromAlert({ schoolId: "S1", studentId: "K1", payload });
  await svc.fromAlert({ schoolId: "S1", studentId: "K2", payload });
  assert.equal(messages().filter(m => m.phone === "919876543210").length, 1);
});

// ── API ──────────────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());
app.use(require("../routes/parentMessageRoutes"));
let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());
const call = async (who, method, url, body, headers = {}) => {
  const res = await fetch(base + url, { method, headers: { "x-test-user": who, "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test("staff API: viewers cannot change or spend, teachers cannot open, schools are apart", async () => {
  assert.equal((await call("teacher", "GET", "/api/parent-messages")).status, 403);
  assert.equal((await call("viewer", "GET", "/api/parent-messages/meta")).body.canEdit, false);
  for (const [method, url, body] of [["PUT", "/settings", { enabled: false }], ["POST", "/test", { phone: "9876543210" }], ["POST", "/stops", { phone: "9876543210" }], ["DELETE", "/stops/919876543210"]]) {
    assert.equal((await call("viewer", method, `/api/parent-messages${url}`, body)).status, 403, url);
  }
  assert.equal(calls.length, 0);
  await bill();
  const mine = await call("owner", "GET", "/api/parent-messages");
  assert.equal(mine.body.messages.length, 2);
  assert.ok(!JSON.stringify(mine.body).includes("9876543210"), "full numbers are not sent to the screen");
  assert.equal((await call("other", "GET", "/api/parent-messages")).body.messages.length, 0);
  assert.equal((await call("other", "GET", "/api/parent-messages/meta")).body.settings.enabled, false, "off until switched on");
  assert.ok(!JSON.stringify((await call("owner", "GET", "/api/parent-messages/meta")).body).includes("test-key"));
});

test("staff API: settings, a test message and missing numbers", async () => {
  assert.equal((await call("owner", "PUT", "/api/parent-messages/settings", { groups: { nope: true } })).status, 400);
  const saved = await call("owner", "PUT", "/api/parent-messages/settings", { groups: { events: false } });
  assert.deepEqual(saved.body.settings, { enabled: true, groups: { fees: true, notices: true, safety: true, events: false } });
  assert.equal((await call("owner", "POST", "/api/parent-messages/test", { phone: "123" })).status, 400);
  assert.equal((await call("owner", "POST", "/api/parent-messages/test", { phone: "9876543210" })).body.message.status, "sent");
  fake.seed("students", "K4", { studentId: "K4", schoolId: "S1", studentName: "No Phone", status: "Active" });
  const missing = await call("owner", "GET", "/api/parent-messages/missing");
  assert.deepEqual(missing.body.missing.map(s => s.studentId), ["K4"]);
  assert.equal(missing.body.children, 3);
});

test("MSG91 reports need the shared secret, and are refused when none is set", async () => {
  await bill();
  const { id, waRequestId } = messages()[0];
  const report = { requestId: waRequestId, eventName: "delivered" };
  assert.equal((await call("x", "POST", "/api/msg91/whatsapp", report)).status, 401);
  assert.equal((await call("x", "POST", "/api/msg91/whatsapp", report, { "x-webhook-secret": "wrong" })).status, 401);
  assert.equal(fake.peek("parentMessages", id).status, "sent");
  assert.equal((await call("x", "POST", "/api/msg91/whatsapp", report, { "x-webhook-secret": "test-secret" })).status, 200);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(fake.peek("parentMessages", id).status, "delivered");
  await call("x", "POST", "/api/msg91/inbound", { customerNumber: "919876543210", button: "{\"payload\":\"Stop\",\"text\":\"Stop\"}" }, { "x-webhook-secret": "test-secret" });
  await new Promise(r => setTimeout(r, 30));
  assert.ok(fake.peek("parentMessageStops", "all_919876543210"));
  process.env.MSG91_WEBHOOK_SECRET = "";
  assert.equal((await call("x", "POST", "/api/msg91/whatsapp", report, { "x-webhook-secret": "" })).status, 401);
});
