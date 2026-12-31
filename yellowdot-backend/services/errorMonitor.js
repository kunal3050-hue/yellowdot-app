/**
 * errorMonitor.js — notices when something breaks, and tells the operators
 * ─────────────────────────────────────────────────────────────────────
 * What is caught:
 *   server  a request answered with a 500 (watchResponses, below)
 *   crash   an error nothing caught, which stops the server (recordCrash)
 *   job     a timed job that failed (jobFailed, from the schedulers)
 *   app     a screen that broke on someone's device (clientErrorRoutes.js)
 *
 * Storage: platformErrors/{fingerprint}, one per PROBLEM rather than one per
 * time it happened, so a fault that hits 400 parents is one row saying 400.
 * platformHealth/alerts holds when the last push went out. firestore.rules
 * has no rule for either, so browsers are refused: API only.
 *
 * When the operators' phones ring (developer and super_admin logins):
 *   - a problem not seen before, or one marked fixed that came back
 *   - a known one that suddenly happens a lot (SPIKE times in an hour)
 *   - a known one still happening a day after the last alert about it
 * Everything due goes in ONE push, and pushes are ALERT_GAP_MS apart, so a bad
 * release is one alert and a list to read, not a hundred.
 *
 * Nothing personal is meant to be kept: messages are cleaned of emails, phone
 * numbers and ids (clean), and the push itself never quotes the message.
 *
 * Does nothing until start(), which only the live server calls: tests and
 * local work never record or ring. ERROR_ALERTS=on switches it on locally.
 */

const crypto = require("crypto");
const { db } = require("../firebaseAdmin");

const FLUSH_MS      = 20 * 1000;
const ALERT_GAP_MS  = 15 * 60 * 1000;
const REMIND_MS     = 24 * 60 * 60 * 1000;
const HOUR_MS       = 60 * 60 * 1000;
const SPIKE         = 25;
const MAX_WAITING   = 200;   // different problems held between two flushes
const MAX_APP_NEW   = 40;    // different app problems an hour: that route has no login
const KEEP_MS       = 60 * 24 * HOUR_MS;
const SOURCES       = new Set(["server", "crash", "job", "app"]);

const errors   = () => db.collection("platformErrors");
const alertDoc = () => db.collection("platformHealth").doc("alerts");

let timer = null;
let on = false;
let flushing = null;
let waiting = new Map();   // fingerprint → what happened since the last flush
let due = [];              // alerts held back by ALERT_GAP_MS
let appSeen = { since: 0, ids: new Set() };
let lastPrune = 0;

/** Live only. Against the emulator, or with neither variable set, stay silent. */
function shouldRun(env = process.env) {
  if (env.ERROR_ALERTS) return env.ERROR_ALERTS === "on";
  return !env.FIRESTORE_EMULATOR_HOST && (env.APP_ENV || env.NODE_ENV) === "production";
}

// ── What is kept ─────────────────────────────────────────────────────

/** Text safe to keep: no emails, long numbers, tokens or record ids. */
function clean(value, max = 300) {
  return String(value ?? "")
    .replace(/[^\s@<>"']+@[^\s@<>"']+/g, "[email]")
    .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, "$1")
    .replace(/\+?\d[\d -]{7,}\d/g, "[number]")
    .replace(/\b(?=[\w-]*\d)[\w-]{16,}(?:\.[\w-]+)*/g, "[id]")
    .trim().slice(0, max);
}

/** "/parent/child/ST-0042/photos" → "/parent/child/:id/photos", without the query. */
function cleanPath(path) {
  return String(path || "/").split(/[?#]/)[0].split("/")
    .map(part => (/\d/.test(part) || part.length > 32 || part.includes("@") || part.includes("%") ? ":id" : part))
    .join("/").slice(0, 160);
}

/** The same problem gives the same id whatever numbers or names it carries. */
function fingerprintOf({ source, where, message }) {
  const shape = message.toLowerCase().replace(/"[^"]*"|'[^']*'/g, "*").replace(/\d+/g, "#");
  return crypto.createHash("sha1").update(`${source}|${where}|${shape}`).digest("hex").slice(0, 20);
}

/** Note one error. Never throws and never waits: it runs inside other work. */
function record({ source, where, message, stack = "", schoolId = "", device = "" } = {}, now = Date.now()) {
  if (!on || !SOURCES.has(source)) return null;
  const item = { source, where: String(where || "unknown").slice(0, 200), message: clean(message) || "No message" };
  const id = fingerprintOf(item);

  if (source === "app") {
    if (now - appSeen.since > HOUR_MS) appSeen = { since: now, ids: new Set() };
    if (!appSeen.ids.has(id) && appSeen.ids.size >= MAX_APP_NEW) return null;
    appSeen.ids.add(id);
  }

  const held = waiting.get(id);
  if (!held && waiting.size >= MAX_WAITING) return null;
  const entry = held || { ...item, count: 0, firstAt: now, schools: new Set() };
  entry.count += 1;
  entry.lastAt = now;
  if (stack) entry.stack = String(stack).split("\n").slice(0, 8).map(l => clean(l, 200)).join("\n");
  if (device) entry.device = clean(device, 160);
  if (schoolId) entry.schools.add(String(schoolId).slice(0, 80));
  waiting.set(id, entry);
  return id;
}

/** A timed job failed: the log line it always had, and a record of it. */
function jobFailed(job, err) {
  record({ source: "job", where: job, message: err?.message, stack: err?.stack });
}

/**
 * Express middleware: every request answered with a 500. Nearly all routes
 * catch their own errors and answer 500 themselves, so the error handler at
 * the end of server.js sees few of them; the answer is the one place that sees
 * all. 503 is left out: routes use it on purpose, for "not set up yet".
 */
function watchResponses(req, res, next) {
  if (!on) return next();
  const json = res.json;
  let body;
  res.json = function (data) { body = data; return json.call(this, data); };
  res.on("finish", () => {
    if (res.statusCode < 500 || res.statusCode === 503 || res.locals.notAFault) return;
    const err = res.locals.error;
    const text = v => (typeof v === "string" ? v : "");
    record({
      source: "server",
      where: `${req.method} ${typeof req.route?.path === "string" ? req.baseUrl + req.route.path : cleanPath(req.originalUrl)}`,
      message: err?.message || text(body?.details) || text(body?.error) || text(body?.message) || `Answered ${res.statusCode}`,
      stack: err?.stack,
      schoolId: req.user?.schoolId,
    });
  });
  next();
}

// ── Saving and alerting ──────────────────────────────────────────────

const iso = ms => new Date(ms).toISOString();

/** Adds one flush's worth to the problem's row. Says why to alert, or "". */
async function save(id, e, now) {
  const ref = errors().doc(id);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const old = snap.exists ? snap.data() : null;
    const sameHour = old?.hourFrom && now - Date.parse(old.hourFrom) < HOUR_MS;
    const before = sameHour ? old.hourCount || 0 : 0;
    const hourCount = before + e.count;

    let why = "";
    if (!old) why = "new";
    else if (old.status === "fixed") why = "back";
    else if (before < SPIKE && hourCount >= SPIKE && now - Date.parse(old.alertedAt || 0) > HOUR_MS) why = "often";
    else if (now - Date.parse(old.alertedAt || 0) > REMIND_MS) why = "still";

    tx.set(ref, {
      source: e.source, where: e.where, message: e.message,
      stack: e.stack || old?.stack || "", device: e.device || old?.device || "",
      schools: [...new Set([...(old?.schools || []), ...e.schools])].slice(0, 20),
      count: (old?.count || 0) + e.count,
      hourFrom: sameHour ? old.hourFrom : iso(now), hourCount,
      firstAt: old?.firstAt || iso(e.firstAt), lastAt: iso(e.lastAt),
      status: "open", fixedAt: null,
      alertedAt: why ? iso(now) : old.alertedAt || null,
    });
    return why;
  });
}

const PLACE = { server: "Server", crash: "Server crash", job: "Timed job", app: "App screen" };
const WHY = { new: "New problem", back: "A fixed problem is back", often: "Happening a lot", still: "Still happening" };

/** One push for everything due. Names the place, never the error's own words. */
function alertText(list) {
  const crash = list.find(p => p.source === "crash");
  const [first] = crash ? [crash] : list;
  if (list.length === 1) {
    return {
      title: crash ? "The server crashed and restarted" : WHY[first.why],
      message: `${PLACE[first.source]}: ${first.where}${first.count > 1 ? ` (${first.count} times)` : ""}`,
    };
  }
  return {
    title: crash ? `The server crashed, and ${list.length - 1} more` : `${list.length} problems in KUE BOXS`,
    message: `${PLACE[first.source]}: ${first.where}, and ${list.length - 1} more`,
  };
}

const notifyOperators = alert => require("./staffNotificationService").platformAlert(alert);

async function sendDue(now, notify) {
  if (!due.length) return;
  const last = (await alertDoc().get()).data?.()?.sentAt;
  if (last && now - Date.parse(last) < ALERT_GAP_MS) return;
  const list = due;
  due = [];
  try {
    await alertDoc().set({ sentAt: iso(now) });
    await notify({ ...alertText(list), deepLink: "/platform/health" });
  } catch (err) {
    due = [...list, ...due].slice(0, MAX_WAITING);
    throw err;
  }
}

/** Saves what is waiting and sends what is due. `now` and `notify` are for tests. */
async function flush({ now = Date.now(), notify = notifyOperators } = {}) {
  while (flushing) await flushing;
  flushing = (async () => {
    const batch = waiting;
    waiting = new Map();
    for (const [id, e] of batch) {
      try {
        const why = await save(id, e, now);
        if (why && !due.some(d => d.id === id)) due.push({ id, why, source: e.source, where: e.where, count: e.count });
      } catch (err) {
        // The database is what is broken. Keep it for the next pass; the
        // outside check (/api/health) is what alerts about that.
        if (!waiting.has(id) && waiting.size < MAX_WAITING) waiting.set(id, e);
        console.error("[error-monitor] could not save:", err.message);
      }
    }
    try { await sendDue(now, notify); }
    catch (err) { console.error("[error-monitor] could not alert:", err.message); }
  })();
  try { await flushing; } finally { flushing = null; }
}

/** Problems nobody has seen for two months. */
async function prune(now = Date.now()) {
  const snap = await errors().where("lastAt", "<", iso(now - KEEP_MS)).limit(200).get();
  await Promise.all(snap.docs.map(d => errors().doc(d.id).delete()));
}

/**
 * An error nothing caught. Node is about to stop; Docker starts it again. Say
 * so first, but never hold the restart up for more than five seconds.
 */
async function recordCrash(err) {
  record({ source: "crash", where: "The whole server", message: err?.message || String(err), stack: err?.stack });
  await Promise.race([flush(), new Promise(r => setTimeout(r, 5000))]);
}

// ── The Health page ──────────────────────────────────────────────────

async function list() {
  const snap = await errors().orderBy("lastAt", "desc").limit(100).get();
  return snap.docs.map(d => {
    const { hourFrom, hourCount, ...rest } = d.data();
    return { id: d.id, ...rest };
  });
}

/** Marked fixed. If it happens again the phones ring again. */
async function markFixed(id) {
  const ref = errors().doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.update({ status: "fixed", fixedAt: iso(Date.now()) });
  return true;
}

// ── On and off ───────────────────────────────────────────────────────

function start({ tick = true } = {}) {
  if (on) return;
  on = true;
  if (!tick) return;
  timer = setInterval(async () => {
    await flush();
    if (Date.now() - lastPrune > REMIND_MS) {
      lastPrune = Date.now();
      await prune().catch(err => console.error("[error-monitor] could not tidy:", err.message));
    }
  }, FLUSH_MS);
  timer.unref();
  console.log("[error-monitor] armed — errors are saved to platformErrors, operators are pushed");
}

function stop() {
  clearInterval(timer);
  timer = null; on = false; waiting = new Map(); due = []; appSeen = { since: 0, ids: new Set() };
}

module.exports = { start, stop, shouldRun, record, jobFailed, recordCrash, watchResponses, flush, list, markFixed, clean, cleanPath, alertText };
