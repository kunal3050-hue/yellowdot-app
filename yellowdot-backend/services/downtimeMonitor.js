/**
 * downtimeMonitor.js — is the system up, and when was it not
 * ─────────────────────────────────────────────────────────────────────
 * Two halves:
 *
 *   health()  behind the public GET /api/health. It reads the database, so it
 *             fails when the server is running but useless. Google Cloud asks
 *             it every minute from outside and emails when it stops answering
 *             (scripts/setup-uptime-alerts.mjs). That has to be outside: a
 *             server that is down cannot send anything.
 *
 *   beats     the server writes the time to platformHealth/server every
 *             minute. A gap is time it was not working, so when it comes back
 *             it saves platformOutages/{id} and tells the operators how long
 *             it was. A normal release restarts in seconds and is not a gap.
 */

const { db } = require("../firebaseAdmin");

const BEAT_MS   = 60 * 1000;
const GAP_MS    = 3 * 60 * 1000;
const WAIT_MS   = 5 * 1000;
const KEEP_MS   = 15 * 1000;

const beatDoc = () => db.collection("platformHealth").doc("server");
const outages = () => db.collection("platformOutages");

const within = (promise, ms) => {
  let t;
  return Promise.race([
    promise,
    new Promise((_, no) => { t = setTimeout(() => no(new Error(`No answer in ${ms / 1000} seconds`)), ms); }),
  ]).finally(() => clearTimeout(t));
};

// One answer is shared for KEEP_MS: the address is public, and must not be a
// way to run up database reads.
let shared = null;

async function health({ now = Date.now() } = {}) {
  if (!shared || now - shared.at > KEEP_MS) {
    const answer = within(beatDoc().get(), WAIT_MS)
      .then(() => true, err => { console.error("[health] database check failed:", err.message); return false; });
    shared = { at: now, answer };
  }
  const database = await shared.answer;
  return { ok: database, status: database ? "ok" : "down", database: database ? "ok" : "not answering" };
}

const clock = ms => new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

/** "14 minutes", "2 h 5 min" */
function lasted(ms) {
  const mins = Math.max(1, Math.round(ms / 60000));
  return mins < 60 ? `${mins} minute${mins === 1 ? "" : "s"}` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

const notifyOperators = alert => require("./staffNotificationService").platformAlert(alert);

let timer = null;
let busy = false;
let lastBeat = null;    // this run's last saved beat; null until the first one

/** One beat. Returns the outage it found, or null. */
async function beat({ now = Date.now(), notify = notifyOperators } = {}) {
  if (busy) return null;
  busy = true;
  try {
    const restarted = lastBeat === null;
    let previous = lastBeat;
    if (restarted) {
      const snap = await within(beatDoc().get(), WAIT_MS);
      previous = Date.parse(snap.exists ? snap.data().beatAt : "") || null;
    }
    let outage = null;
    if (previous && now - previous >= GAP_MS) {
      outage = { from: new Date(previous).toISOString(), to: new Date(now).toISOString(), kind: restarted ? "server" : "database" };
      // Named by when it began, so a retry after a failed beat is not a second one.
      await within(outages().doc(String(previous)).set(outage), WAIT_MS);
    }
    await within(beatDoc().set({ beatAt: new Date(now).toISOString() }), WAIT_MS);
    lastBeat = now;
    if (outage) {
      await notify({
        title: `KUE BOXS is back after ${lasted(now - previous)}`,
        message: `${restarted ? "The server was down" : "The server could not reach the database"} from about ${clock(previous)} to ${clock(now)}.`,
        deepLink: "/platform/health",
      });
    }
    return outage;
  } finally { busy = false; }
}

const tick = () => beat().catch(err => console.error("[downtime] beat failed:", err.message));

async function listOutages() {
  const snap = await outages().orderBy("from", "desc").limit(20).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

function start() {
  if (timer) return;
  tick();
  timer = setInterval(tick, BEAT_MS);
  timer.unref();
  console.log("[downtime] armed — a beat every minute, a gap of 3 minutes is an outage");
}

function stop() { clearInterval(timer); timer = null; lastBeat = null; shared = null; busy = false; }

module.exports = { start, stop, health, beat, listOutages, lasted };
