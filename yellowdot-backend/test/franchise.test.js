/**
 * franchise.test.js — Franchise Management, phase 1
 *
 * The whole server is loaded with the REAL authMiddleware; only the token check
 * and Firestore are replaced. That matters most for the first group: a head
 * office login has no school, and much of the server falls back to the main
 * school for a caller without one, so it must be stopped before any route runs.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db, auth } = require("../firebaseAdmin");
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch = fake.batch;

const TOKENS = {
  hq:         { uid: "u-hq",     email: "HQ@Brand.com",     email_verified: true, name: "Hema" },
  hqOther:    { uid: "u-hq2",    email: "hq@other.com",     email_verified: true },
  hqOff:      { uid: "u-off",    email: "hq@closed.com",    email_verified: true },
  unverified: { uid: "u-fake",   email: "hq@brand.com",     email_verified: false },
  owner:      { uid: "u-owner",  email: "owner@s1.com",     email_verified: true },
  ownerS2:    { uid: "u-owner2", email: "owner@s2.com",     email_verified: true },
  ownerLow:   { uid: "u-low",    email: "owner@s9.com",     email_verified: true },
  teacher:    { uid: "u-teach",  email: "t@s1.com",         email_verified: true },
  platform:   { uid: "u-super",  email: "super@kue.com",    email_verified: true },
};
auth.verifyIdToken = async t => { if (!TOKENS[t]) throw new Error("bad token"); return TOKENS[t]; };

const store = require("../services/privateFileStore");
const files = new Map();
store.save = async (p, b) => { files.set(p, b); };
store.read = async p => files.get(p);
store.remove = async p => { files.delete(p); };

// ── Data ────────────────────────────────────────────────────────────────────
for (const [id, name, extra] of [["S1", "Nerul"], ["S2", "Vashi"], ["S3", "Panvel"], ["S9", "Low plan", { planVersion: 1, subscriptionPlan: "starter" }]]) {
  fake.seed("tenants", id, { tenantId: id, schoolName: name, status: "active", ...extra });
}
fake.seed("franchiseOrgs", "ORG1", { name: "Brand", status: "active", memberEmails: ["hq@brand.com"], schoolIds: ["S1", "S2", "S9"] });
fake.seed("franchiseOrgs", "ORG2", { name: "Other", status: "active", memberEmails: ["hq@other.com"], schoolIds: ["S3"] });
fake.seed("franchiseOrgs", "ORG3", { name: "Closed", status: "inactive", memberEmails: ["hq@closed.com"], schoolIds: [] });
fake.seed("roles", "center_owner", { roleId: "center_owner", isSystem: true, permissions: { my_franchise: { view: true } } });
fake.seed("roles", "teacher", { roleId: "teacher", isSystem: true, permissions: { attendance: { view: true } } });
fake.seed("users", "u-owner",  { role: "center_owner", schoolId: "S1", email: "owner@s1.com", name: "Omar" });
fake.seed("users", "u-owner2", { role: "center_owner", schoolId: "S2", email: "owner@s2.com", name: "Oja" });
fake.seed("users", "u-low",    { role: "center_owner", schoolId: "S9", email: "owner@s9.com", name: "Ona" });
fake.seed("users", "u-teach",  { role: "teacher", schoolId: "S1", email: "t@s1.com", name: "Tara" });
fake.seed("users", "u-super",  { role: "super_admin", schoolId: "S1", email: "super@kue.com", name: "Sana" });

const student = (id, schoolId, extra = {}) => fake.seed("students", id, { studentId: id, schoolId, studentName: `Secret Child ${id}`, fatherEmail: `dad-${id}@home.com`, class: "Nursery", status: "Active", admissionDate: "2020-01-01", ...extra });
student("c1", "S1"); student("c2", "S1"); student("c3", "S1", { status: "Inactive" }); student("c4", "S2");

const pay = (id, schoolId, amount, date, extra = {}) => fake.seed("feePayments", id, { schoolId, amount, paymentDate: date, studentName: "Secret Child", invoiceId: "plain", ...extra });

const { schoolToday } = require("../utils/schoolDate");
const shift = by => { const [y, m] = schoolToday().split("-").map(Number); return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7); };
const M1 = shift(-1), M2 = shift(-2), M3 = shift(-3), NOW = shift(0);

const app = require("../server");
const calc = require("../services/franchiseRoyalty");
const svc  = require("../services/franchiseService");
const orgs = require("../services/franchiseOrgService");

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); setTimeout(() => process.exit(), 200).unref(); });

async function call(who, method, url, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(base + url, {
    method,
    headers: { ...(who ? { authorization: `Bearer ${who}` } : {}), ...(body && !raw ? { "content-type": "application/json" } : {}), ...headers },
    body: raw ? body : body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, body: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}

const HQ = "/api/franchise-hq";
const entry = (schoolId, extra = {}) => ({
  schoolId, ownerName: "Omar", territory: "Nerul", startDate: "2020-01-01", endDate: "2099-01-01",
  terms: { method: "percent", rate: 10, gstPercent: 18 }, notes: "watch this one", ...extra,
});

// ── The login ───────────────────────────────────────────────────────────────

test("a head office login resolves with no school and lands on its own page", async () => {
  const r = await call("hq", "GET", "/api/auth/me");
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, "franchise_hq");
  assert.equal(r.body.homeRoute, "/franchise-hq");
  assert.equal(r.body.scope.schoolId, null);
  assert.deepEqual(r.body.permissions, []);
});

test("an unverified email or a closed head office is refused", async () => {
  assert.equal((await call("unverified", "GET", "/api/auth/me")).body.code, "EMAIL_NOT_VERIFIED");
  assert.equal((await call("hqOff", "GET", `${HQ}/franchises`)).body.code, "FRANCHISE_INACTIVE");
});

/** Every route the server mounts, as [method, path with parameters filled in]. */
function allRoutes() {
  const out = [];
  const walk = stack => stack.forEach(l => {
    if (l.route) {
      const paths = [].concat(l.route.path).filter(p => typeof p === "string");
      for (const p of paths) for (const m of Object.keys(l.route.methods)) if (m !== "_all") out.push([m.toUpperCase(), p.replace(/:[A-Za-z]+(\([^)]*\))?\??/g, "x")]);
    } else if (l.handle?.stack) walk(l.handle.stack);
  });
  walk((app._router || app.router).stack);
  return out;
}

test("no school or platform route on the whole server answers a head office login", async () => {
  const routes = allRoutes();
  assert.ok(routes.length > 300, `expected the whole server, found ${routes.length} routes`);
  const open = [], leaks = [];
  const todo = routes.filter(([, path]) => !orgs.isAllowedPath(path));
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let next = todo.pop(); next; next = todo.pop()) {
      const [method, path] = next;
      const anonymous = await call(null, method, path);
      if (anonymous.status !== 401) { open.push(`${method} ${path}`); continue; }   // needs no sign-in at all
      const r = await call("hq", method, path);
      // 401 = a machine route with its own secret (MSG91, the camera server).
      if (r.status !== 401 && r.body.code !== "FRANCHISE_SCOPE") leaks.push(`${method} ${path} -> ${r.status}`);
    }
  }));
  assert.deepEqual(leaks, []);
  // If this grows, a new route was added without a sign-in check.
  assert.ok(open.length <= 12, `routes that need no sign-in: ${open.join(", ")}`);
});

test("odd spellings of a path do not get past the gate", async () => {
  for (const p of ["/API/students", "/students/", "/api/franchise-hqx", "/api/franchise-hq/../students", "/api/franchise-hq/%2e%2e/users", "//students"]) {
    const res = await call("hq", "GET", p);
    assert.ok([403, 404].includes(res.status), `${p} -> ${res.status}`);
    assert.doesNotMatch(JSON.stringify(res.body), /Secret/);
  }
});

test("nobody else can use the head office API", async () => {
  for (const who of ["owner", "teacher", "platform"]) assert.equal((await call(who, "GET", `${HQ}/franchises`)).status, 403, who);
  assert.equal((await call(null, "GET", `${HQ}/franchises`)).status, 401);
});

// ── Platform console ────────────────────────────────────────────────────────

test("only the platform makes head offices, and an email or school is used once", async () => {
  const body = { name: "New", memberEmails: ["new@hq.com"], schoolIds: [] };
  assert.equal((await call("owner", "POST", "/api/franchise-orgs", body)).status, 403);
  const post = extra => call("platform", "POST", "/api/franchise-orgs", { ...body, ...extra });
  assert.equal((await post({ schoolIds: ["S1"] })).body.code, "SCHOOL_IN_USE");
  assert.equal((await post({ schoolIds: ["nope"] })).body.code, "UNKNOWN_SCHOOL");
  assert.equal((await post({ memberEmails: ["HQ@brand.com"] })).body.code, "EMAIL_IN_USE");
  assert.match((await post({ memberEmails: ["owner@s1.com"] })).body.error, /school login/);
  assert.match((await post({ memberEmails: ["dad-c1@home.com"] })).body.error, /parent login/);
  const made = await post({});
  assert.equal(made.status, 201);
  const kept = await call("platform", "PUT", `/api/franchise-orgs/${made.body.org.orgId}`, { ...body, name: "Renamed" });
  assert.equal(kept.body.org.name, "Renamed");
});

// ── Register ────────────────────────────────────────────────────────────────

test("a head office registers only its own schools, once each", async () => {
  assert.equal((await call("hq", "POST", `${HQ}/franchises`, entry("S3"))).body.code, "NOT_LINKED");
  const r = await call("hq", "POST", `${HQ}/franchises`, entry("S1"));
  assert.equal(r.status, 201);
  assert.equal((await call("hq", "POST", `${HQ}/franchises`, entry("S1"))).body.code, "DUPLICATE");
  assert.equal((await call("hqOther", "PUT", `${HQ}/franchises/${r.body.franchise.franchiseId}`, entry("S1"))).status, 404);
  const list = (await call("hq", "GET", `${HQ}/franchises`)).body;
  assert.deepEqual(list.franchises.map(f => f.name), ["Nerul"]);
  assert.deepEqual(list.unregistered.map(s => s.schoolId), ["S2", "S9"]);
});

test("agreement details are checked", () => {
  assert.throws(() => svc.clean(entry("S1", { endDate: "2019-01-01" })), /after the start/);
  assert.throws(() => svc.clean(entry("S1", { startDate: "2020-02-31" })), /start date/);
  assert.throws(() => svc.clean(entry("S1", { terms: { method: "percent", rate: 101 } })), /0 to 100/);
  assert.throws(() => svc.clean(entry("S1", { terms: { method: "percent", rate: "abc" } })), /number/);
  assert.throws(() => svc.clean(entry("S1", { terms: { method: "percent", rate: 0 } })), /rate or a minimum/);
});

test("renewal reminders start 90 days before the end", () => {
  const s = endDate => svc.renewalOf({ status: "active", endDate }, "2026-01-01").state;
  assert.equal(s("2026-04-01"), "due");
  assert.equal(s("2026-04-02"), "ok");
  assert.equal(s("2025-12-31"), "expired");
});

test("the agreement file is private to the two sides", async () => {
  const id = "ORG1__S1", pdf = Buffer.from("%PDF-1.4 agreement");
  assert.equal((await call("hq", "POST", `${HQ}/franchises/${id}/agreement`, Buffer.from("<html>"), { "x-file-name": "a.pdf" })).status, 415);
  assert.equal((await call("hq", "POST", `${HQ}/franchises/${id}/agreement`, pdf, { "x-file-name": "a.pdf" })).status, 200);
  assert.deepEqual((await call("hq", "GET", `${HQ}/franchises/${id}/agreement`)).body, pdf);
  assert.deepEqual((await call("owner", "GET", "/api/my-franchise/agreement")).body, pdf);
  assert.equal((await call("hqOther", "GET", `${HQ}/franchises/${id}/agreement`)).status, 404);
  assert.equal((await call("ownerS2", "GET", "/api/my-franchise/agreement")).status, 404);
});

// ── Totals ──────────────────────────────────────────────────────────────────

test("head office sees counts and sums, never names, salaries, expenses or profit", async () => {
  pay("now1", "S1", 5000, schoolToday());
  const r = await call("hq", "GET", `${HQ}/overview`);
  assert.equal(r.status, 200);
  const s1 = r.body.centres.find(c => c.schoolId === "S1");
  assert.deepEqual(s1.errors, []);
  assert.equal(s1.children.enrolled, 2);
  assert.equal(s1.fees.collected, 5000);
  assert.ok(!r.body.centres.some(c => c.schoolId === "S3"), "another brand's school");
  assert.doesNotMatch(JSON.stringify(r.body), /Secret|home\.com|studentName|payroll|salary|expense|profit|staff/i);
  assert.deepEqual(Object.keys(s1).sort(), ["admissions", "attendance", "audits", "children", "city", "errors", "fees", "name", "schoolId"]);
});

// ── Royalty arithmetic ──────────────────────────────────────────────────────

test("fees received leave out GST, refunds, reversals and other months", () => {
  const invoices = new Map([["g", { subtotal: 1000, taxTotal: 180 }]]);
  const r = calc.feesReceived({
    from: "2026-01-01", to: "2026-01-31", invoices,
    payments: [
      { amount: 1180, paymentDate: "2026-01-31", invoiceId: "g" }, { amount: 500, paymentDate: "2026-01-01", invoiceId: "old" },
      { amount: 999, paymentDate: "2026-01-05", reversed: true }, { amount: 999, paymentDate: "2026-02-01" },
    ],
    refunds: [{ amount: 118, status: "paid", paidOutDate: "2026-01-20", invoiceId: "g" }, { amount: 50, status: "approved", paidOutDate: "" }],
  });
  assert.deepEqual(r, { collected: 1680, refunds: 118, gst: 162, base: 1400, payments: 2 });
});

test("each method and the minimum", () => {
  assert.deepEqual(calc.royaltyFor({ method: "percent", rate: 7.5 }, { base: 1000.1 }), { royalty: 75.01, minimumApplied: false });
  assert.deepEqual(calc.royaltyFor({ method: "percent", rate: 10, minimum: 5000 }, { base: 1000 }), { royalty: 5000, minimumApplied: true });
  assert.equal(calc.royaltyFor({ method: "percent", rate: 10 }, { base: -400 }).royalty, 0);
  assert.equal(calc.royaltyFor({ method: "fixed", rate: 8000 }).royalty, 8000);
  assert.equal(calc.royaltyFor({ method: "per_child", rate: 150 }, { children: 21 }).royalty, 3150);
});

test("a reduction bigger than the month is carried on, not lost", () => {
  const t = calc.totals(300, [{ period: "2026-01", amount: -1000 }], 18);
  assert.deepEqual(t, { corrections: [{ period: "2026-01", amount: -300 }], subtotal: 0, gstAmount: 0, total: 0 });
  const issued = [
    { period: "2026-01", terms: { method: "percent", rate: 10 }, royalty: 1000, corrections: [] },
    { period: "2026-02", terms: { method: "fixed", rate: 300 }, royalty: 300, corrections: t.corrections },
  ];
  assert.deepEqual(calc.dueCorrections(issued, () => ({ base: 0 })), [{ period: "2026-01", amount: -700 }]);
});

// ── Statements ──────────────────────────────────────────────────────────────

const get = async period => (await call("hq", "GET", `${HQ}/statements?period=${period}`)).body.statements[0];
const prepare = period => call("hq", "POST", `${HQ}/statements/prepare`, { period });
const issue = s => call("hq", "POST", `${HQ}/statements/${s.statementId}/issue`, { preparedAt: s.preparedAt });
const tick = () => new Promise(r => setTimeout(r, 5));

test("draft, issue, late correction, next statement", async () => {
  pay("p1", "S1", 10000, `${M3}-05`); pay("p2", "S1", 20000, `${M2}-05`); pay("p3", "S1", 1000, `${M1}-05`);

  assert.equal((await prepare(NOW)).body.code, "MONTH_NOT_OVER");
  assert.equal((await prepare(M3)).body.drafts, 1);
  let s = await get(M3);
  assert.deepEqual([s.status, s.royalty, s.gstAmount, s.total], ["draft", 1000, 180, 1180]);

  // A draft follows the records; the version on screen is what may be issued.
  pay("p1b", "S1", 5000, `${M3}-09`); await tick();
  await prepare(M3);
  assert.equal((await issue(s)).body.code, "STALE_DRAFT");
  s = await get(M3);
  assert.equal(s.royalty, 1500);
  assert.equal((await call("hqOther", "POST", `${HQ}/statements/${s.statementId}/issue`, { preparedAt: s.preparedAt })).status, 404);
  const issued = await issue(s);
  assert.equal(issued.body.statement.number, "RS-0001");
  assert.equal((await issue(s)).body.code, "ALREADY_ISSUED");

  // A payment in that month is reversed afterwards: the statement stays, the next one carries −500.
  await db.collection("feePayments").doc("p1b").update({ reversed: true });
  assert.equal((await prepare(M3)).body.drafts, 0);
  assert.equal((await get(M3)).royalty, 1500);
  await prepare(M2); await prepare(M1);
  const [d2, d1] = [await get(M2), await get(M1)];
  assert.deepEqual(d2.corrections, [{ period: M3, amount: -500 }]);
  assert.equal(d2.subtotal, 1500);
  assert.deepEqual(d1.corrections, [{ period: M3, amount: -100 }]);     // only 100 to take it from

  // Both drafts carry it; issuing one makes the other prepare again.
  assert.equal((await issue(d2)).status, 200);
  assert.equal((await issue(d1)).body.code, "STALE_DRAFT");
  await tick(); await prepare(M1);
  const fresh = await get(M1);
  assert.deepEqual(fresh.corrections, []);
  assert.equal(fresh.total, 118);
});

test("marking paid and undoing it", async () => {
  const s = await get(M3), url = `${HQ}/statements/${s.statementId}`;
  const paid = { paidOn: schoolToday(), paidMode: "upi", paidReference: "UTR1" };
  assert.equal((await call("hq", "POST", `${url}/paid`, { ...paid, paidOn: "2999-01-01" })).status, 400);
  assert.equal((await call("hq", "POST", `${url}/paid`, { ...paid, paidMode: "gold" })).status, 400);
  assert.equal((await call("hq", "POST", `${url}/paid`, paid)).body.statement.status, "paid");
  assert.equal((await call("hq", "POST", `${url}/paid`, paid)).body.code, "BAD_STATUS");
  assert.equal((await call("hq", "POST", `${url}/unpaid`)).body.statement.status, "issued");
  const draft = await get(M1);
  assert.equal((await call("hq", "POST", `${HQ}/statements/${draft.statementId}/paid`, paid)).body.code, "BAD_STATUS");
});

// ── The franchise owner ─────────────────────────────────────────────────────

test("an owner sees their agreement and issued statements, not drafts or notes", async () => {
  const r = await call("owner", "GET", "/api/my-franchise");
  assert.equal(r.status, 200);
  assert.equal(r.body.headOffice, "Brand");
  assert.deepEqual(r.body.statements.map(s => s.period), [M2, M3]);
  assert.doesNotMatch(JSON.stringify(r.body), /watch this one/);
  assert.equal((await call("teacher", "GET", "/api/my-franchise")).status, 403);
  const other = await call("ownerS2", "GET", "/api/my-franchise");
  assert.deepEqual([other.body.linked, other.body.agreement, other.body.statements], [true, null, []]);
});

test("My Franchise needs the Thrive package", async () => {
  assert.equal((await call("ownerLow", "GET", "/api/my-franchise")).body.code, "PLAN_LOCKED");
});

test("unlinking a school ends head office's view at once and stops new statements", async () => {
  await db.collection("franchiseOrgs").doc("ORG1").update({ schoolIds: ["S2"] });
  const o = await call("hq", "GET", `${HQ}/overview`);
  assert.deepEqual(o.body.centres.map(c => c.schoolId), ["S2"]);
  assert.equal((await issue(await get(M1))).body.code, "NOT_LINKED");
  assert.equal((await prepare(M1)).body.drafts, 0);
  assert.equal((await call("owner", "GET", "/api/my-franchise")).body.linked, false);
});
