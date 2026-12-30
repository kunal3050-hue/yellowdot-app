/**
 * checkSchoolWrites.js — can one school change another's records?
 * ─────────────────────────────────────────────────────────────────────
 * Usage, with `npm run dev:local` running and `npm run demo:school` done:
 *   npm run demo:check
 *
 * Signed in at Little Stars, it tries to change the other school three ways:
 *   1. every POST/PUT/PATCH/DELETE route, with the other school's ids in the
 *      address and its records in the body;
 *   2. the database directly, past the API (firestore.rules);
 *   3. the photo storage directly (storage.rules).
 * Then it compares every record of the other school with a copy taken first.
 * Whatever was changed is put back.
 */
const { assertEmulatorOnly } = require("../platform/devEnv/emulatorGuard");
assertEmulatorOnly("checkSchoolWrites.js");
const { fork } = require("child_process");
const { db } = require("../firebaseAdmin");
const { startApi, routesOf, token, pool, fill } = require("./lib/schoolProbe");

const ME = "little-stars", OTHER = "demo-school";
const PROJECT = process.env.FIREBASE_PROJECT_ID;
const DOCS = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const STORAGE = "http://127.0.0.1:9199/v0/b";
const COMMON = new Set(["students", "staff", "users", "classes", "feeInvoices", "journeyEntries", "attendance", "consentForms", "homeActivities", "families"]);
// Fields that name a person. foreignRecordGuard stops a request on these alone, so
// they are only sent with a child or an employee; every other try goes without
// them and has to be stopped by the route itself.
const PEOPLE = /^(student|child|staff|teacher|employee)Ids?$/;
const SHARDS = 4;
const SUBS = ["notes", "documents", "timeline"];
const mine = (id, d) => (d.schoolId ? d.schoolId === ME : /little-stars|(?<![\w-])(ls|star)-/.test(id + JSON.stringify(d)));

/** path -> data for every record that is not Little Stars'. */
async function snapshot() {
  const out = new Map(), sample = new Map();
  for (const c of await db.listCollections()) {
    if (c.id === "_counters") continue;   // shared numbering, holds no school's data
    for (const d of (await c.get()).docs) {
      if (mine(d.id, d.data())) continue;
      out.set(d.ref.path, d.data());
      if (d.data().schoolId === OTHER && !sample.has(c.id)) sample.set(c.id, { col: c.id, id: d.id, data: d.data() });
    }
  }
  for (const s of SUBS) for (const d of (await db.collectionGroup(s).get()).docs) {
    const parent = d.ref.parent.parent;
    if (parent && !mine(parent.id, (await parent.get()).data() || {})) out.set(d.ref.path, d.data());
  }
  return { records: out, samples: [...sample.values()] };
}

/** One process's share of the API attempts. Several run at once. */
async function shard(n, samples) {
  console.log = console.warn = console.error = () => {};
  const { app, base } = await startApi();
  const routes = routesOf(app).filter(r => r.method !== "get" && !/logout|msg91|^\/api\/public\//.test(r.path));
  const accepted = {}, broken = {}, marks = [], jobs = [];
  const student = samples.find(s => s.col === "students").id;
  let i = 0;
  for (const role of ["principal", "teacher", "parent"]) {
    const tok = await token(role, ME);
    for (const r of routes) for (const x of samples) {
      if ((role === "principal" || COMMON.has(x.col)) && i++ % SHARDS === n) jobs.push({ role, tok, r, x });
    }
  }
  const again = [];
  const attempt = async ({ role, tok, r, x, last }) => {
    const key = `${r.method.toUpperCase()} ${r.path}`;
    const mark = `HACKED${n}-${marks.push(`${role} ${key} with ${x.col}`) - 1}!`;
    const people = ["students", "staff"].includes(x.col);
    const data = people ? x.data : Object.fromEntries(Object.entries(x.data).filter(([k]) => !PEOPLE.test(k)));
    const body = { ...data, ...(people ? { studentId: student, studentIds: [student], staffId: "demo-teacher" } : {}), id: x.id, schoolId: OTHER, tenantId: OTHER,
      // A role this caller may give out, or adding a user stops before the part that matters.
      ...(x.col === "users" ? { role: "teacher" } : {}),
      name: mark, title: mark, notes: mark, note: mark, reason: mark, text: mark, message: mark, description: mark, content: mark };
    const res = await fetch(base + fill(r.path, x.id), {
      method: r.method.toUpperCase(), headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" },
      body: r.method === "delete" ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
    }).catch(() => ({ status: 0 }));
    if (res.status >= 200 && res.status < 300 && r.path.includes(":")) (accepted[key] ||= []).push(x.col);
    // Many at once can queue for one shared number and time out; alone, it must answer.
    if (res.status === 0 && !last) again.push({ role, tok, r, x, last: true });
    else if (res.status === 0 || res.status === 429) broken[key] = res.status;
  };
  await pool(jobs, 10, attempt);
  await pool(again, 1, attempt);
  await new Promise(ok => setTimeout(ok, 1500));       // work a route left running
  return { routes: routes.length, calls: jobs.length, accepted, broken, marks };
}

async function main() {
  const log = console.log;
  console.log = console.warn = console.error = () => {};
  // A family with a note, so the private lists under a record are tried too.
  await db.doc("families/FAM-CHECK").set({ schoolId: OTHER, guardian1Name: "Check" });
  await db.doc("families/FAM-CHECK/notes/n1").set({ content: "private" });
  await db.doc("families/FAM-CHECK/documents/d1").set({ name: "private.pdf" });
  await db.doc("families/FAM-CHECK/timeline/t1").set({ description: "private" });

  const before = await snapshot();
  const accepted = new Map(), broken = new Map(), marks = [], direct = [];

  // ── 1. The API ──────────────────────────────────────────────────────────
  const parts = await Promise.all(Array.from({ length: SHARDS }, (_, n) => new Promise((ok, no) => {
    const p = fork(__filename, [], { serialization: "advanced" });
    let got; p.on("message", m => { got = m; }); p.on("exit", () => (got?.calls ? ok(got) : no(new Error(`part ${n}: ${got?.error || "stopped early"}`))));
    p.send({ n, samples: before.samples.map(x => ({ ...x, data: JSON.parse(JSON.stringify(x.data)) })) });
  })));
  for (const [n, p] of parts.entries()) {
    marks[n] = p.marks;
    for (const [k, v] of Object.entries(p.accepted)) accepted.set(k, new Set([...(accepted.get(k) || []), ...v]));
    for (const [k, v] of Object.entries(p.broken)) broken.set(k, v);
  }

  // ── 2. The database, past the API ───────────────────────────────────────
  for (const role of ["owner", "principal", "teacher", "parent"]) {
    const headers = { authorization: `Bearer ${await token(role, ME)}`, "content-type": "application/json" };
    const targets = [...before.samples.map(x => `${x.col}/${x.id}`), `tenants/${OTHER}`, ...SUBS.map((s, i) => `families/FAM-CHECK/${s}/${"ndt"[i]}1`)];
    for (const t of targets) {
      const tries = {
        read:   () => fetch(`${DOCS}/${t}`, { headers }),
        change: () => fetch(`${DOCS}/${t}?updateMask.fieldPaths=hacked`, { method: "PATCH", headers, body: JSON.stringify({ fields: { hacked: { stringValue: role } } }) }),
        delete: () => fetch(`${DOCS}/${t}`, { method: "DELETE", headers }),
        list:   () => fetch(`${DOCS}/${t.slice(0, t.lastIndexOf("/"))}?pageSize=500`, { headers }),
      };
      for (const [what, go] of Object.entries(tries)) if ((await go()).ok) direct.push(`${role} can ${what} ${t.replace(/\/[^/]+$/, "/…")}`);
    }
  }

  // ── 3. Photo storage ────────────────────────────────────────────────────
  const bucket = `${PROJECT}.appspot.com`;
  const put = (name, tok, text) => fetch(`${STORAGE}/${bucket}/o?name=${encodeURIComponent(name)}`, { method: "POST", headers: { authorization: `Firebase ${tok}`, "content-type": "image/png" }, body: text });
  for (const dir of ["incidents", "journey/media", "journey/artwork", `staff-photos/${OTHER}/demo-teacher`]) {
    const seeded = await put(`${dir}/theirs.png`, "owner", "theirs");   // the emulator's admin token
    if (!seeded.ok) direct.push(`storage could not be tested in ${dir} (${seeded.status})`);
    for (const role of ["principal", "teacher", "parent"]) {
      const tok = await token(role, ME), headers = { authorization: `Firebase ${tok}` };
      if ((await fetch(`${STORAGE}/${bucket}/o?prefix=${encodeURIComponent(`${dir}/`)}&delimiter=/`, { headers })).ok) direct.push(`${role} can list photos in ${dir}`);
      if ((await put(`${dir}/theirs.png`, tok, "hacked")).ok) direct.push(`${role} can replace a photo in ${dir}`);
      if ((await fetch(`${STORAGE}/${bucket}/o/${encodeURIComponent(`${dir}/theirs.png`)}`, { method: "DELETE", headers })).ok) direct.push(`${role} can delete a photo in ${dir}`);
    }
  }

  // Records of ours filed under one of their ids: theirs is then blocked or lost.
  const theirIds = new RegExp(`(^|[^A-Za-z0-9])(${before.samples.filter(s => ["students", "staff"].includes(s.col)).map(s => s.id).concat("demo-teacher").join("|")})([^A-Za-z0-9]|$)`);
  const claimed = new Map();
  for (const c of await db.listCollections()) for (const d of (await c.where("schoolId", "==", ME).get()).docs) {
    const at = theirIds.test(d.id) ? "id" : ["studentId", "staffId", "childId", "studentIds"].filter(k => [].concat(d.data()[k] || []).some(v => theirIds.test(v)))[0];
    if (at) { claimed.set(`${c.id} (${at})`, (claimed.get(`${c.id} (${at})`) || 0) + 1); await d.ref.delete(); }
  }

  // ── What changed ────────────────────────────────────────────────────────
  const after = (await snapshot()).records, changes = [];
  const who = data => { const m = JSON.stringify(data).match(/HACKED(\d+)-(\d+)!/); return m ? `by ${marks[m[1]][m[2]]}` : ""; };
  for (const [p, d] of before.records) {
    const now = after.get(p);
    if (JSON.stringify(now) === JSON.stringify(d)) continue;
    const fields = now ? Object.keys({ ...d, ...now }).filter(k => JSON.stringify(d[k]) !== JSON.stringify(now[k])) : [];
    changes.push(`${now ? "CHANGED" : "DELETED"} ${p} ${fields.join(",")} ${now ? who(now) : ""}`);
    await db.doc(p).set(d);
  }
  for (const [p, d] of after) if (!before.records.has(p)) { changes.push(`ADDED ${p} school=${d.schoolId || "none"} ${who(d)}`); await db.doc(p).delete(); }
  for (const s of SUBS) for (const d of (await db.collection(`families/FAM-CHECK/${s}`).get()).docs) await d.ref.delete();
  await db.doc("families/FAM-CHECK").delete();

  console.log = log;
  const show = (title, rows) => { if (rows.length) log(`\n${title} (${rows.length}):\n  ${rows.slice(0, 60).join("\n  ")}`); };
  log(`\n${parts[0].routes} routes that change things, ${parts.reduce((a, p) => a + p.calls, 0)} attempts on ${before.records.size} records`);
  show("Accepted with the other school's id", [...accepted].map(([k, v]) => `${k}  [${[...v].slice(0, 6).join(", ")}]`));
  show("❌ Reached directly", [...new Set(direct)]);
  show("❌ The other school's records changed", changes);
  show("❌ Our records that point at the other school's people", [...claimed].map(([k, v]) => `${v} in ${k}`));
  show("❌ No answer", [...broken].map(([k, v]) => `${v} ${k}`));
  const bad = direct.length + changes.length + claimed.size + broken.size;
  if (!bad) log("\n✅ Nothing of the other school's was changed");
  process.exit(bad ? 1 : 0);
}
if (process.send) {
  process.once("message", ({ n, samples }) => shard(n, samples).catch(e => ({ error: e.stack })).then(r => process.send(r, () => process.exit(0))));
} else main().catch(e => { process.stderr.write(`${e.stack}\n`); process.exit(2); });
