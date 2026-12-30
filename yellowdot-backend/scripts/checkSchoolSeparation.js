/**
 * checkSchoolSeparation.js — can one school read another's records?
 * ─────────────────────────────────────────────────────────────────────
 * Usage, with `npm run dev:local` running and `npm run demo:school` done:
 *   npm run demo:check
 *
 * Signs in to the local API as each role of both demo schools and calls every
 * GET route: plain ones as they are, and ones with an id using the OTHER
 * school's ids. Any answer that contains the other school's records is a leak.
 * Local only. It runs its own copy of the API, without the request limits:
 * with them, most calls came back "too many requests" and the check passed
 * while testing almost nothing. A 429 now counts as a failure.
 */
const fs = require("fs"), path = require("path");
const { assertEmulatorOnly } = require("../platform/devEnv/emulatorGuard");
assertEmulatorOnly("checkSchoolSeparation.js");
const { db } = require("../firebaseAdmin");

let API = "";
const limits = require.resolve("../middleware/rateLimits");
const real = require(limits);
require.cache[limits].exports = Object.fromEntries(Object.entries(real).map(([k, v]) =>
  [k, k.endsWith("Limiter") ? (req, res, next) => next() : v]));
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`;
const ROOT = path.join(__dirname, "..");
const ROLES = ["owner", "principal", "centeradmin", "teacher", "reception", "accountant", "parent"];
// Everything that only ever appears in one school's records.
const MARKS = {
  "demo-school":  /demo-school|demo-centre-north|(?<![\w-])stu-\d|(?<![\w-])cls-|@demo\.local|demo-(owner|principal|teacher|parent|exp|home|obs)/,
  "little-stars": /little-stars|(?<![\w-])star-\d|(?<![\w-])room-(butterfly|sunflower|rainbow)|littlestars\.demo|(?<![\w-])ls-/,
};
const OTHER = { "demo-school": "little-stars", "little-stars": "demo-school" };

function routes() {
  const files = ["server.js", ...fs.readdirSync(path.join(ROOT, "routes")).map(f => `routes/${f}`)].filter(f => f.endsWith(".js"));
  const found = new Set();
  for (const f of files) {
    for (const m of fs.readFileSync(path.join(ROOT, f), "utf8").matchAll(/\b(?:app|router)\.get\(\s*["'`](\/api\/[^"'`]+)["'`]/g)) found.add(m[1]);
  }
  return [...found].filter(r => !/\/(stream|events-stream|logout)$/.test(r)).sort();
}

async function token(email) {
  const r = await fetch(AUTH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "demo1234", returnSecureToken: true }) });
  const { idToken, error } = await r.json();
  if (!idToken) throw new Error(`${email}: ${error?.message}`);
  return idToken;
}

/** One or two ids from every collection of a school, to try where a route takes an id. */
async function idsOf(schoolId) {
  const out = [];
  for (const c of await db.listCollections()) {
    if (/^(roles|settings|tenants)$/.test(c.id)) continue;
    const snap = await c.where("schoolId", "==", schoolId).limit(1).get();
    for (const d of snap.docs) out.push({ col: c.id, id: d.id });
  }
  return out;
}

// Ids most routes take; owners also try every other kind.
const COMMON = new Set(["students", "staff", "users", "classes", "invoices", "feeInvoices", "journeyEntries", "chatThreads"]);

async function main() {
  const log = console.log;
  console.log = console.warn = () => {};             // the API logs every sign-in
  const app = require("../server");
  const server = (app.app || app).listen(0, "127.0.0.1");
  await new Promise(ok => server.once("listening", ok));
  API = `http://127.0.0.1:${server.address().port}`;

  const all = routes(), plain = all.filter(r => !r.includes(":")), byId = all.filter(r => r.includes(":"));
  const leaks = [], refused = {}, broken = new Set();
  let calls = 0, answered = 0;

  const call = async (url, tok) => {
    calls++;
    const r = await fetch(API + url, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(20000) });
    return { status: r.status, body: (r.headers.get("content-type") || "").match(/json|text/) ? await r.text() : "" };
  };

  for (const school of Object.keys(MARKS)) {
    const foreign = MARKS[OTHER[school]], ids = await idsOf(OTHER[school]);
    const domain = school === "demo-school" ? "demo.local" : "littlestars.demo";
    const jobs = [];
    for (const role of ROLES) {
      const tok = await token(`${role}@${domain}`);
      for (const r of plain) jobs.push([role, tok, r, r, null]);
      if (["owner", "teacher", "parent"].includes(role)) {
        for (const r of byId) for (const x of ids) if (role === "owner" || COMMON.has(x.col)) jobs.push([role, tok, r, r.replace(/:\w+\??/g, encodeURIComponent(x.id)), x]);
      }
    }
    const work = jobs[Symbol.iterator]();
    await Promise.all(Array.from({ length: 12 }, async () => {
      for (const [role, tok, route, url, x] of work) {
        const { status, body } = await call(url, tok).catch(e => ({ status: 0, body: "", err: e }));
        if (status >= 500 || status === 0 || status === 429) broken.add(`${status} ${route}${x ? ` (${x.col})` : ""}`);
        if (status === 200) answered++;
        if (status === 403 && !x) (refused[`${school}/${role}`] ||= new Set()).add(route);
        // The id asked for may be echoed back; that alone tells them nothing new.
        const seen = x ? body.split(x.id).join("") : body;
        if (status < 400 && foreign.test(seen)) leaks.push({ school, role, route, via: x?.col || "", sample: seen.match(new RegExp(`.{0,40}(?:${foreign.source}).{0,30}`))?.[0] });
      }
    }));
  }

  console.log = log;
  console.log(`\n${all.length} routes, ${calls} calls, ${answered} answered with data`);
  // The two schools hold the same modules, so each role should be refused the same pages.
  for (const role of ROLES) {
    const [a, b] = ["demo-school", "little-stars"].map(s => refused[`${s}/${role}`] || new Set());
    const diff = [...new Set([...a, ...b])].filter(r => a.has(r) !== b.has(r));
    if (diff.length) console.log(`  ${role}: allowed in one school only: ${diff.join(", ")}`);
  }
  if (broken.size) console.log(`\n${broken.size} errors:\n  ${[...broken].slice(0, 25).join("\n  ")}`);
  const grouped = new Map();
  for (const l of leaks) { const k = `${l.route}${l.via ? ` with a ${l.via} id` : ""}`; grouped.set(k, { ...l, roles: [...new Set([...(grouped.get(k)?.roles || []), `${l.school}/${l.role}`])] }); }
  console.log(grouped.size ? `\n❌ ${grouped.size} leaks:` : "\n✅ No school saw another school's records");
  for (const [k, l] of grouped) console.log(`  ${k}\n     seen by ${l.roles.join(", ")}\n     …${l.sample}…`);
  process.exit(grouped.size || [...broken].some(b => /^(0|429)/.test(b)) ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
