/**
 * checkSchoolSeparation.js — can one school read another's records?
 * ─────────────────────────────────────────────────────────────────────
 * Usage, with `npm run dev:local` running and `npm run demo:school` done:
 *   npm run demo:check
 *
 * Signs in to the local API as each role of both demo schools and calls every
 * GET route: plain ones as they are, and ones with an id using the OTHER
 * school's ids. Any answer that contains the other school's records is a leak.
 * Local only. checkSchoolWrites.js is the same question about changing records.
 */
const { assertEmulatorOnly } = require("../platform/devEnv/emulatorGuard");
assertEmulatorOnly("checkSchoolSeparation.js");
const { db } = require("../firebaseAdmin");

const { startApi, routesOf, token, pool, fill } = require("./lib/schoolProbe");
const ROLES = ["owner", "principal", "centeradmin", "teacher", "reception", "accountant", "parent"];
// Everything that only ever appears in one school's records.
const MARKS = {
  "demo-school":  /demo-school|demo-centre-north|(?<![\w-])stu-\d|(?<![\w-])cls-|@demo\.local|demo-(owner|principal|teacher|parent|exp|home|obs)/,
  "little-stars": /little-stars|(?<![\w-])star-\d|(?<![\w-])room-(butterfly|sunflower|rainbow)|littlestars\.demo|(?<![\w-])ls-/,
};
const OTHER = { "demo-school": "little-stars", "little-stars": "demo-school" };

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
  const { app, base } = await startApi();

  const all = routesOf(app).filter(r => r.method === "get" && !/\/(stream|events-stream|logout)$/.test(r.path)).map(r => r.path), plain = all.filter(r => !r.includes(":")), byId = all.filter(r => r.includes(":"));
  const leaks = [], refused = {}, broken = new Set();
  let calls = 0, answered = 0;

  const call = async (url, tok) => {
    calls++;
    const r = await fetch(base + url, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(20000) });
    return { status: r.status, body: (r.headers.get("content-type") || "").match(/json|text/) ? await r.text() : "" };
  };

  for (const school of Object.keys(MARKS)) {
    const foreign = MARKS[OTHER[school]], ids = await idsOf(OTHER[school]);
    const jobs = [];
    for (const role of ROLES) {
      const tok = await token(role, school);
      for (const r of plain) jobs.push([role, tok, r, r, null]);
      if (["owner", "teacher", "parent"].includes(role)) {
        for (const r of byId) for (const x of ids) if (role === "owner" || COMMON.has(x.col)) jobs.push([role, tok, r, fill(r, x.id), x]);
      }
    }
    await pool(jobs, 12, async ([role, tok, route, url, x]) => {
        const { status, body } = await call(url, tok).catch(e => ({ status: 0, body: "", err: e }));
        if (status >= 500 || status === 0 || status === 429) broken.add(`${status} ${route}${x ? ` (${x.col})` : ""}`);
        if (status === 200) answered++;
        if (status === 403 && !x) (refused[`${school}/${role}`] ||= new Set()).add(route);
        // The id asked for may be echoed back; that alone tells them nothing new.
        const seen = x ? body.split(x.id).join("") : body;
        if (status < 400 && foreign.test(seen)) leaks.push({ school, role, route, via: x?.col || "", sample: seen.match(new RegExp(`.{0,40}(?:${foreign.source}).{0,30}`))?.[0] });
    });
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
