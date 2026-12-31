/**
 * parentMessageService.js — WhatsApp and SMS to parents (module 4 of the list)
 * ─────────────────────────────────────────────────────────────────────────────
 * notificationService hands every parent alert to fromAlert(). The few types in
 * parentMessageTemplates.ALERTS go out on WhatsApp to the mother's and father's
 * numbers on the student record, whether or not they ever signed in; the rest
 * stay in the app only, because each message costs money.
 *
 * WhatsApp first. An SMS follows only when WhatsApp fails: MSG91 refuses the
 * message, or later reports it failed. Urgent alerts do not wait for that
 * report: with no delivery after URGENT_WAIT_MS they go by SMS as well.
 *
 * parentMessages/{id}      one per phone and alert, with its delivery state
 * parentMessageUsage/{schoolId}_{YYYY-MM}   how many were sent, per school
 * parentMessageStops/{schoolId|all}_{phone} numbers not to message
 *                          ("all": the parent replied STOP to the shared number)
 * settings/parentMessages_{schoolId}        { enabled, groups }
 *
 * Off until a school switches it on. The KUE BOXS account pays for every
 * school, so PARENT_MESSAGES_MONTHLY_LIMIT caps each school's month.
 *
 * Nothing here ever fails the action that raised the alert.
 */

const { db } = require("../firebaseAdmin");
const store = require("./schoolSettingsStore");
const schoolNames = require("./schoolName");
const { moduleOpen } = require("./planGate");
const { schoolToday } = require("../utils/schoolDate");
const msg91 = require("./msg91Client");
const T = require("./parentMessageTemplates");
const { isDemoSchool, DEMO_REASON } = require("./demoSchool");
const { jobFailed } = require("./errorMonitor");

const SECTION        = "parentMessages";
const TICK_MS        = 60 * 1000;
const PARALLEL       = 5;
const MAX_TRIES      = 3;
const URGENT_WAIT_MS = 10 * 60 * 1000;
const STUCK_MS       = 5 * 60 * 1000;
const TOO_OLD_MS     = 2 * 60 * 60 * 1000;   // a pickup request hours late only confuses
const DEFAULT_MONTHLY_LIMIT = 5000;

const col      = () => db.collection("parentMessages");
const usageRef = (schoolId, month) => db.collection("parentMessageUsage").doc(`${schoolId}_${month}`);
const stopRef  = (scope, phone) => db.collection("parentMessageStops").doc(`${scope}_${phone}`);
const nowISO   = () => new Date().toISOString();

class ParentMessageError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message); this.name = "ParentMessageError"; this.status = status; this.code = code;
  }
}

function monthlyLimit() {
  const n = Number(process.env.PARENT_MESSAGES_MONTHLY_LIMIT);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MONTHLY_LIMIT;
}

// ── Phone numbers ────────────────────────────────────────────────────────────

/** Digits with country code, or "" when it cannot be a mobile number. */
function normalisePhone(raw) {
  const text = String(raw || "").trim();
  const digits = text.replace(/\D/g, "").replace(/^0+/, "");
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  // Another country only when it was typed as one (+971…); never guessed.
  if (/^(\+|00)/.test(text) && !digits.startsWith("91") && digits.length >= 8 && digits.length <= 15) return digits;
  return "";
}

/** "••••• 43210": enough to recognise a number without showing it whole. */
const maskPhone = p => `••••• ${String(p).slice(-5)}`;

const firstName = name => String(name || "").trim().split(/\s+/)[0] || "your child";

/** Each parent number of these children once, with the first child it belongs to. */
function recipientsOf(students) {
  const out = new Map();
  for (const s of students) {
    for (const [raw, name, relation] of [
      [s.motherWhatsApp, s.motherName, "Mother"],
      [s.fatherWhatsApp, s.fatherName, "Father"],
    ]) {
      const phone = normalisePhone(raw);
      if (phone && !out.has(phone)) {
        out.set(phone, { phone, name: name || "", relation, studentId: s.studentId, studentName: s.studentName || "" });
      }
    }
  }
  return [...out.values()];
}

// ── Settings ─────────────────────────────────────────────────────────────────

async function getSettings(schoolId) {
  const saved = (await store.readSection(schoolId, SECTION)) || {};
  return {
    enabled: saved.enabled === true,
    groups: Object.fromEntries(T.GROUPS.map(g => [g.id, saved.groups?.[g.id] !== false])),
  };
}

async function saveSettings(schoolId, data, actor) {
  const next = await getSettings(schoolId);
  if (data?.enabled !== undefined) {
    if (typeof data.enabled !== "boolean") throw new ParentMessageError("enabled must be true or false.");
    next.enabled = data.enabled;
  }
  for (const [id, on] of Object.entries(data?.groups || {})) {
    if (!(id in next.groups) || typeof on !== "boolean") throw new ParentMessageError("Unknown message group.");
    next.groups[id] = on;
  }
  await store.sectionRef(schoolId, SECTION).set({ ...next, schoolId, updatedAt: nowISO(), updatedBy: actor?.id || "" }, { merge: true });
  return next;
}

const schoolNameOf = async schoolId => (await schoolNames.schoolNameOf(schoolId)) || "your child's school";

// ── Counting and stops ───────────────────────────────────────────────────────

async function getUsage(schoolId, month) {
  const snap = await usageRef(schoolId, month).get();
  const { whatsapp = 0, sms = 0 } = snap.exists ? snap.data() : {};
  return { month, whatsapp, sms, limit: monthlyLimit() };
}

// One at a time: a school-wide notice finishes several sends together, and
// they would all fight over the same document.
let counting = Promise.resolve();
function count(schoolId, channel) {
  counting = counting.then(() => addOne(schoolId, channel));
  return counting;
}

async function addOne(schoolId, channel) {
  const month = schoolToday().slice(0, 7);
  const ref = usageRef(schoolId, month);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : {};
    tx.set(ref, { schoolId, month, whatsapp: d.whatsapp || 0, sms: d.sms || 0, [channel]: (d[channel] || 0) + 1 });
  }).catch(err => console.error(`[parent-messages] count failed: ${err.message}`));
}

async function isStopped(schoolId, phone) {
  const [own, all] = await Promise.all([stopRef(schoolId, phone).get(), stopRef("all", phone).get()]);
  return own.exists || all.exists;
}

async function listStops(schoolId) {
  const snap = await db.collection("parentMessageStops").where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => d.data()).map(d => ({ phone: d.phone, at: d.at, by: d.byName || "" }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

async function addStop(schoolId, rawPhone, actor) {
  const phone = normalisePhone(rawPhone);
  if (!phone) throw new ParentMessageError("Enter a full mobile number.");
  await stopRef(schoolId, phone).set({ schoolId, phone, at: nowISO(), by: actor?.id || "", byName: actor?.name || "" });
  return { phone };
}

async function removeStop(schoolId, rawPhone) {
  const phone = normalisePhone(rawPhone) || normalisePhone(`+${rawPhone}`);
  if (!phone) throw new ParentMessageError("Enter a full mobile number.");
  await stopRef(schoolId, phone).delete();
}

/** A parent wrote to the shared number: STOP and START are the only words acted on. */
async function inbound({ phone: raw, text }) {
  const phone = normalisePhone(raw) || normalisePhone(`+${raw}`);
  const word = String(text || "").trim().toUpperCase().replace(/[.!]+$/, "");
  if (!phone) return null;
  if (["STOP", "UNSUBSCRIBE", "STOP MESSAGES"].includes(word)) {
    await stopRef("all", phone).set({ schoolId: "", phone, at: nowISO(), by: "parent" });
    return "stopped";
  }
  if (word === "START") {
    await stopRef("all", phone).delete();
    return "started";
  }
  return null;
}

// ── From an alert to queued messages ─────────────────────────────────────────

async function childrenOf({ schoolId, studentId }) {
  if (studentId) {
    const snap = await db.collection("students").doc(studentId).get();
    const s = snap.exists ? { ...snap.data(), studentId } : null;
    return s && s.schoolId === schoolId ? [s] : [];
  }
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs.map(d => ({ ...d.data(), studentId: d.data().studentId || d.id }))
    .filter(s => String(s.status || "Active").toLowerCase() === "active");
}

/** Creates the message unless one with this id exists. */
async function createOnce(id, doc) {
  try {
    await col().doc(id).create(doc);
    return true;
  } catch (err) {
    if (err.code === 6 || /already exists/i.test(err.message)) return false;
    throw err;
  }
}

/**
 * One parent alert. studentId is null for a school-wide alert, where a family
 * with several children is messaged once. `payload.onceKey` makes a repeat of
 * the same alert to the same number a no-op. Resolves once all are sent.
 */
async function fromAlert({ schoolId, studentId = null, payload }) {
  const alert = T.ALERTS[payload?.type];
  if (!alert || !schoolId) return [];
  const settings = await getSettings(schoolId);
  if (!settings.enabled || !settings.groups[alert.group]) return [];
  if (!(await moduleOpen(schoolId, "WHATSAPP_SMS"))) return [];

  const recipients = recipientsOf(await childrenOf({ schoolId, studentId }));
  if (!recipients.length) return [];
  const school = await schoolNameOf(schoolId);
  const day = schoolToday();
  const usage = await getUsage(schoolId, day.slice(0, 7));
  let room = alert.urgent ? Infinity : usage.limit - usage.whatsapp - usage.sms;

  const ids = [];
  for (const r of recipients) {
    const vals = T.values(alert.template, { ...(payload.template?.params || {}), school, child: firstName(r.studentName) });
    let blocked = "";
    if (await isStopped(schoolId, r.phone)) blocked = "This number asked for no messages.";
    else if (room <= 0) blocked = "This month's message limit is used up.";
    const id = payload.onceKey ? `${schoolId}_${payload.onceKey}_${r.phone}` : col().doc().id;
    const created = await createOnce(id, {
      id, schoolId, schoolDay: `${schoolId}_${day}`,
      type: payload.type, group: alert.group, template: alert.template, urgent: Boolean(alert.urgent),
      phone: r.phone, parentName: r.name, relation: r.relation,
      studentId: r.studentId, studentName: studentId ? r.studentName : "",
      values: vals, text: T.fillBody(alert.template, vals),
      status: blocked ? "not_sent" : "queued", reason: blocked, tries: 0,
      createdAt: nowISO(), updatedAt: nowISO(),
    });
    if (created && !blocked) { ids.push(id); room--; }
  }
  await sendAll(ids);
  return ids;
}

/** For notificationService: never throws, never waited for. */
function fromAlertAsync(args) {
  fromAlert(args).catch(err => console.error(`[parent-messages] ${args.payload?.type}: ${err.message}`));
}

/** One real message to a number the person types in, to prove the setup works. */
async function sendTest(schoolId, rawPhone, actor) {
  const phone = normalisePhone(rawPhone);
  if (!phone) throw new ParentMessageError("Enter a full mobile number.");
  const usage = await getUsage(schoolId, schoolToday().slice(0, 7));
  if (usage.whatsapp + usage.sms >= usage.limit) throw new ParentMessageError("This month's message limit is used up.", 409, "LIMIT");
  const vals = T.values("notice", { school: await schoolNameOf(schoolId), title: "Test message" });
  const ref = col().doc();
  await ref.create({
    id: ref.id, schoolId, schoolDay: `${schoolId}_${schoolToday()}`,
    type: "test", group: "", template: "notice", urgent: false,
    phone, parentName: actor?.name || "", relation: "Test", studentId: "", studentName: "",
    values: vals, text: T.fillBody("notice", vals), status: "queued", reason: "", tries: 0,
    createdAt: nowISO(), updatedAt: nowISO(),
  });
  await sendOne(ref.id);
  return view((await ref.get()).data());
}

// ── Sending ──────────────────────────────────────────────────────────────────

async function sendAll(ids) {
  const queue = [...ids];
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    while (queue.length) {
      const id = queue.shift();
      await sendOne(id).catch(err => console.error(`[parent-messages] ${id}: ${err.message}`));
    }
  }));
}

/** Applies `change(doc)` in a transaction; null leaves it. Returns the new doc or null. */
async function change(id, fn) {
  return db.runTransaction(async tx => {
    const ref = col().doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const patch = fn(snap.data());
    if (!patch) return null;
    tx.update(ref, { ...patch, updatedAt: nowISO() });
    return { ...snap.data(), ...patch };
  });
}

/** WhatsApp for one queued message, then SMS if it is refused. */
async function sendOne(id) {
  // Claimed first, so a restart or a second pass never sends it twice.
  const m = await change(id, d => (d.status === "queued" ? { status: "sending", tries: (d.tries || 0) + 1 } : null));
  if (!m) return;
  if (await isDemoSchool(m.schoolId)) { await change(id, () => ({ status: "not_sent", reason: DEMO_REASON })); return; }
  const r = await msg91.sendWhatsApp({
    to: m.phone, template: `${T.WA_PREFIX}${m.template}`, language: T.WA_LANGUAGE, values: m.values,
  });
  if (r.ok) {
    await change(id, () => ({ status: "sent", waRequestId: r.requestId, sentAt: nowISO(), waiting: m.urgent }));
    await count(m.schoolId, "whatsapp");
    return;
  }
  if (r.off) { await change(id, () => ({ status: "not_sent", reason: r.error })); return; }
  if (r.retry && !m.urgent && m.tries < MAX_TRIES) {
    await change(id, () => ({ status: "queued", reason: r.error }));   // the next tick tries again
    return;
  }
  await sendSmsFor(id, r.error);
}

/** The SMS that follows a failed (or, when urgent, undelivered) WhatsApp. Once per message. */
async function sendSmsFor(id, why) {
  const m = await change(id, d => (d.smsAt || ["delivered", "read"].includes(d.status)
    ? null : { smsAt: nowISO(), waError: why, waiting: false }));
  if (!m) return;
  if (await isDemoSchool(m.schoolId)) { await change(id, () => ({ status: "not_sent", reason: DEMO_REASON })); return; }
  const r = await msg91.sendSms({ to: m.phone, key: m.template, values: T.smsValues(m.values), ref: id });
  if (r.ok) {
    await change(id, d => ({ smsRequestId: r.requestId, ...(["delivered", "read"].includes(d.status) ? {} : { status: "sms_sent", reason: why }) }));
    await count(m.schoolId, "sms");
  } else {
    await change(id, d => (["delivered", "read"].includes(d.status) ? null
      // WhatsApp may still arrive when the SMS was only a precaution.
      : d.waRequestId && !d.waFailed ? { status: "sent", reason: `${why} SMS: ${r.error}` }
        : { status: "failed", reason: `WhatsApp: ${why} SMS: ${r.error}` }));
  }
}

// ── Delivery reports from MSG91 ──────────────────────────────────────────────

async function byRequest(field, requestId) {
  const snap = await col().where(field, "==", String(requestId)).limit(1).get();
  return snap.docs[0]?.id || null;
}

/** Returns false when the message is not known (yet). */
async function whatsappReport({ requestId, event, reason }) {
  const id = requestId && await byRequest("waRequestId", requestId);
  if (!id) return false;
  const name = String(event || "").toLowerCase();
  if (name === "read") await change(id, () => ({ status: "read", readAt: nowISO(), waiting: false }));
  else if (name === "delivered") await change(id, d => (d.status === "read" ? null : { status: "delivered", deliveredAt: nowISO(), waiting: false }));
  else if (name === "failed") {
    const why = String(reason || "WhatsApp could not deliver it.").slice(0, 200);
    const d = await change(id, x => (["delivered", "read"].includes(x.status) ? null : { waFailed: true, waiting: false }));
    if (d) await sendSmsFor(id, why);
  }
  return true;
}

async function smsReport({ requestId, status, event, reason }) {
  const id = requestId && await byRequest("smsRequestId", requestId);
  if (!id) return false;
  const code = String(status ?? "").trim();
  const name = String(event || "").toLowerCase();
  const onWhatsApp = d => ["delivered", "read"].includes(d.status);
  if (code === "1" || name === "delivered") {
    await change(id, d => (onWhatsApp(d) ? null : { status: "sms_delivered", deliveredAt: nowISO() }));
  } else if (["2", "9", "16", "17", "20", "25"].includes(code) || ["failed", "rejected"].includes(name)) {
    const why = String(reason || "The phone network could not deliver it.").slice(0, 200);
    await change(id, d => (onWhatsApp(d) ? null : { status: "failed", reason: `SMS: ${why}` }));
  }
  return true;
}

// ── The minute pass: retries, leftovers of a restart, urgent and undelivered ─

async function runOnce({ now = Date.now() } = {}) {
  const age = iso => now - Date.parse(iso || 0);
  const [open, waiting] = await Promise.all([
    col().where("status", "in", ["queued", "sending"]).get(),
    col().where("waiting", "==", true).get(),
  ]);
  const send = [];
  for (const d of open.docs.map(x => x.data())) {
    if (d.status === "queued" && age(d.createdAt) > TOO_OLD_MS) {
      await change(d.id, x => (x.status === "queued" ? { status: "not_sent", reason: "Too late to be useful." } : null));
    } else if (d.status === "queued" && age(d.updatedAt) > TICK_MS / 2) {
      send.push(d.id);
    } else if (d.status === "sending" && age(d.updatedAt) > STUCK_MS) {
      // The server stopped mid-send, so WhatsApp may or may not have gone.
      await sendSmsFor(d.id, "The server restarted while sending.");
    }
  }
  await sendAll(send);
  for (const d of waiting.docs.map(x => x.data())) {
    if (d.status === "sent" && age(d.sentAt) > URGENT_WAIT_MS) await sendSmsFor(d.id, "Not delivered on WhatsApp in 10 minutes.");
  }
}

let timer = null;
let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try { await runOnce(); }
  catch (err) { console.error("[parent-messages] pass failed:", err.message); jobFailed("parent-messages", err); }
  finally { busy = false; }
}
function start() {
  if (timer) return timer;
  timer = setInterval(tick, TICK_MS);
  timer.unref?.();
  const s = msg91.status();
  console.log(`[parent-messages] armed — ${s.ready ? `WhatsApp ${s.whatsapp ? "on" : "not set"}, ${s.smsTemplates.length} SMS templates` : s.reason}`);
  return timer;
}
function stop() { if (timer) { clearInterval(timer); timer = null; } }

// ── Reading, for the staff page ──────────────────────────────────────────────

const view = m => ({
  id: m.id, type: m.type, group: m.group, urgent: m.urgent,
  phone: maskPhone(m.phone), parentName: m.parentName, relation: m.relation,
  studentName: m.studentName, text: m.text, status: m.status, reason: m.reason || "",
  createdAt: m.createdAt, updatedAt: m.updatedAt,
});

/** The seven days ending on `to` (YYYY-MM-DD), newest first. */
async function list(schoolId, { to } = {}) {
  const end = /^\d{4}-\d{2}-\d{2}$/.test(to || "") && !Number.isNaN(Date.parse(to)) ? to : schoolToday();
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${end}T00:00:00Z`) - i * 86400000).toISOString().slice(0, 10));
  const snap = await col().where("schoolDay", "in", days.map(d => `${schoolId}_${d}`)).get();
  return {
    from: days[6], to: end,
    messages: snap.docs.map(d => view(d.data())).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

/** Active children with no usable number for either parent: nobody can be messaged. */
async function missingNumbers(schoolId) {
  const kids = await childrenOf({ schoolId });
  return {
    children: kids.length,
    missing: kids.filter(s => !recipientsOf([s]).length)
      .map(s => ({ studentId: s.studentId, studentName: s.studentName || "", className: s.class || "" }))
      .sort((a, b) => a.studentName.localeCompare(b.studentName)),
  };
}

module.exports = {
  ParentMessageError, normalisePhone, recipientsOf, getSettings, saveSettings, getUsage,
  fromAlert, fromAlertAsync, sendTest, whatsappReport, smsReport, inbound,
  listStops, addStop, removeStop, list, missingNumbers, runOnce, start, stop,
};
