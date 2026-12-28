/**
 * franchisePhase2.test.js — brand audits and the shared curriculum
 *
 * Runs the whole server with the real authMiddleware on the fake Firestore,
 * like franchise.test.js.
 */
const test   = require("node:test");
const assert = require("node:assert");

const { db, auth } = require("../firebaseAdmin");
const fake = require("./helpers/fakeFirestore").createFakeFirestore();
Object.assign(db, { collection: fake.collection, runTransaction: fake.runTransaction, batch: fake.batch });

const PEOPLE = {
  hq: "hq@brand.com", hqOther: "hq@other.com", owner: "owner@s1.com", owner2: "owner@s2.com", ownerFree: "owner@s4.com",
  ownerLow: "owner@s9.com", teacher: "t@s1.com", cook: "cook@s1.com",
};
auth.verifyIdToken = async t => { if (!PEOPLE[t]) throw new Error("bad token"); return { uid: `u-${t}`, email: PEOPLE[t], email_verified: true, name: t }; };

const files = new Map();
Object.assign(require("../services/privateFileStore"), {
  save: async (p, b) => { files.set(p, b); }, read: async p => files.get(p), remove: async p => { files.delete(p); },
});
const alerts = [];
const staff = require("../services/staffNotificationService");
for (const k of ["franchiseAudit", "franchiseFixReturned", "franchisePlanSent"]) staff[k] = a => { alerts.push([k, a]); };

for (const [id, name, extra] of [["S1", "Nerul"], ["S2", "Vashi"], ["S3", "Panvel"], ["S4", "On its own"], ["S9", "Low plan", { planVersion: 1, subscriptionPlan: "starter" }]]) {
  fake.seed("tenants", id, { tenantId: id, schoolName: name, status: "active", ...extra });
}
fake.seed("franchiseOrgs", "ORG1", { name: "Brand", status: "active", memberEmails: [PEOPLE.hq], schoolIds: ["S1", "S2", "S9"] });
fake.seed("franchiseOrgs", "ORG2", { name: "Other", status: "active", memberEmails: [PEOPLE.hqOther], schoolIds: ["S3"] });
fake.seed("roles", "center_owner", { roleId: "center_owner", isSystem: true, permissions: { my_franchise: { view: true }, lesson_plans: { view: true, edit: true } } });
fake.seed("roles", "teacher", { roleId: "teacher", isSystem: true, permissions: { lesson_plans: { view: true, edit: true } } });
fake.seed("roles", "support_staff", { roleId: "support_staff", isSystem: true, permissions: { attendance: { view: true } } });
const user = (who, role, schoolId) => fake.seed("users", `u-${who}`, { role, schoolId, email: PEOPLE[who], name: `Name of ${who}` });
user("owner", "center_owner", "S1"); user("owner2", "center_owner", "S2"); user("ownerFree", "center_owner", "S4"); user("ownerLow", "center_owner", "S9");
user("teacher", "teacher", "S1"); user("cook", "support_staff", "S1");
fake.seed("classes", "k1", { schoolId: "S1", name: "Nursery A", status: "Active" });
fake.seed("classes", "k2", { schoolId: "S1", name: "Nursery B", status: "Active" });
fake.seed("classes", "k9", { schoolId: "S2", name: "Other school", status: "Active" });

const { schoolToday } = require("../utils/schoolDate");
const TODAY = schoolToday();
const day = n => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const app = require("../server");
const svc = require("../services/franchiseAuditService");
const lessons = require("../services/lessonPlanService");

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); setTimeout(() => process.exit(), 200).unref(); });

async function call(who, method, url, body) {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(base + url, {
    method, headers: { authorization: `Bearer ${who}`, ...(body && !raw ? { "content-type": "application/json" } : {}) },
    body: raw ? body : body ? JSON.stringify(body) : undefined,
  });
  const json = (res.headers.get("content-type") || "").includes("json");
  return { status: res.status, body: json ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
const HQ = "/api/franchise-hq", CUR = `${HQ}/curriculum`, INBOX = "/api/franchise-curriculum", MY = "/api/my-franchise";
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);

// ── Audits ──────────────────────────────────────────────────────────────────

test("the score counts half for partly and leaves out not applicable", () => {
  const d = results => ({ sections: [{ points: [{ id: "a" }, { id: "b" }, { id: "c" }] }], results });
  assert.equal(svc.scoreOf(d({ a: { result: "pass" }, b: { result: "partly" }, c: { result: "na" } })), 75);
  assert.equal(svc.scoreOf(d({ a: { result: "na" } })), null);
});

test("each head office has its own checklist, starting from a ready one", async () => {
  const t = (await call("hq", "GET", `${HQ}/audit-template`)).body;
  assert.equal(t.starter, true);
  assert.ok(t.sections.length > 3);
  assert.equal((await call("hq", "PUT", `${HQ}/audit-template`, { sections: [] })).status, 400);
  const saved = await call("hq", "PUT", `${HQ}/audit-template`, { sections: [
    { name: "Safety", points: [{ text: "Gate locked" }, { text: "  " }, { text: "Cameras on" }] }, { name: "Empty", points: [] }, { name: "Brand", points: [{ text: "Sign clean" }] }] });
  assert.deepEqual(saved.body.sections.map(s => [s.name, s.points.length]), [["Safety", 2], ["Brand", 1]]);
  assert.equal((await call("hqOther", "GET", `${HQ}/audit-template`)).body.starter, true);
});

let A, P, fix;
test("a draft can be filled in, photographed and corrected; the school sees nothing yet", async () => {
  assert.equal((await call("hq", "POST", `${HQ}/audits`, { schoolId: "S3", visitDate: TODAY })).body.code, "NOT_LINKED");
  assert.equal((await call("hq", "POST", `${HQ}/audits`, { schoolId: "S1", visitDate: day(1) })).status, 400);
  const made = await call("hq", "POST", `${HQ}/audits`, { schoolId: "S1", visitDate: TODAY });
  assert.equal(made.status, 201);
  A = made.body.audit.auditId; P = made.body.audit.sections.flatMap(s => s.points.map(p => p.id));
  const put = (i, b, who = "hq") => call(who, "PUT", `${HQ}/audits/${A}/points/${P[i]}`, b);
  assert.equal((await put(0, { result: "pass" }, "hqOther")).status, 404);
  assert.equal((await call("hq", "PUT", `${HQ}/audits/${A}/points/constructor`, { result: "pass" })).status, 404);
  await put(0, { result: "pass", dueDate: day(5) });
  await put(1, { result: "fail", note: "Camera 2 is off" });

  assert.equal((await call("hq", "POST", `${HQ}/audits/${A}/points/${P[1]}/photos`, Buffer.from("%PDF-1.4"))).status, 415);
  const photos = await Promise.all([1, 2, 3, 4, 5].map(() => call("hq", "POST", `${HQ}/audits/${A}/points/${P[1]}/photos`, JPG)));
  assert.ok(photos.every(p => p.status === 200));
  assert.equal((await call("hq", "POST", `${HQ}/audits/${A}/points/${P[1]}/photos`, JPG)).body.code, "TOO_MANY");
  assert.equal(files.size, 5, "a refused photo leaves no file behind");
  assert.equal((await call("hq", "DELETE", `${HQ}/audits/${A}/photos/${photos[0].body.photoId}`)).status, 200);
  assert.equal(files.size, 4);

  const a = (await call("hq", "GET", `${HQ}/audits/${A}`)).body.audit;
  assert.equal(a.sections[0].points[0].dueDate, "", "a passed point has no date");
  assert.equal(a.sections[0].points[1].photos.length, 4);
  assert.deepEqual((await call("owner", "GET", `${MY}/audits`)).body.audits, []);
  assert.equal((await call("owner", "GET", `${MY}/audits/${A}/photos/${photos[1].body.photoId}`)).status, 404);
});

test("publishing needs every answer and a date for each failure, then freezes the audit", async () => {
  const put = (i, b) => call("hq", "PUT", `${HQ}/audits/${A}/points/${P[i]}`, b);
  const publish = () => call("hq", "POST", `${HQ}/audits/${A}/publish`);
  assert.equal((await publish()).body.code, "NOT_FINISHED");
  await put(2, { result: "partly", note: "Faded" });
  assert.equal((await publish()).body.code, "NEEDS_DATE");
  await put(1, { result: "fail", note: "Camera 2 is off", dueDate: day(-1) });
  assert.equal((await publish()).body.code, "PAST_DATE");
  await put(1, { result: "fail", note: "Camera 2 is off", dueDate: day(7) });
  const r = await publish();
  assert.equal(r.body.audit.score, 50);
  assert.equal(r.body.fixes, 1, "a partly point with no date is only a remark");
  assert.deepEqual(alerts.pop(), ["franchiseAudit", { schoolId: "S1", score: 50, count: 1 }]);
  for (const x of [put(0, { result: "fail" }), publish(), call("hq", "DELETE", `${HQ}/audits/${A}`)]) assert.equal((await x).body.code, "PUBLISHED");
});

test("only the audited school's owner sees the audit and its photos", async () => {
  const mine = (await call("owner", "GET", `${MY}/audits`)).body;
  assert.equal(mine.audits[0].score, 50);
  fix = mine.fixes[0];
  assert.deepEqual([fix.text, fix.status, fix.photos.length], ["Cameras on", "open", 4]);
  const url = `${MY}/fixes/${fix.fixId}/photos/${fix.photos[0]}`;
  assert.deepEqual((await call("owner", "GET", url)).body, JPG);
  assert.equal((await call("owner2", "GET", url)).status, 404);
  assert.deepEqual((await call("owner2", "GET", `${MY}/audits`)).body.fixes, []);
  assert.equal((await call("teacher", "GET", `${MY}/audits`)).status, 403);
  assert.equal((await call("hqOther", "GET", `${HQ}/fixes/${fix.fixId}/photos/${fix.photos[0]}`)).status, 404);
});

test("proof goes to head office, comes back with a reason, and is accepted", async () => {
  const mine = `${MY}/fixes/${fix.fixId}`, hq = `${HQ}/fixes/${fix.fixId}`;
  assert.equal((await call("owner", "POST", `${mine}/submit`, { note: "Done" })).body.code, "NEEDS_PHOTO");
  assert.equal((await call("hq", "POST", `${hq}/return`, { reason: "No", dueDate: day(3) })).body.code, "BAD_STATUS");
  assert.equal((await call("owner2", "POST", `${mine}/photos`, JPG)).status, 404);
  const { photoId } = (await call("owner", "POST", `${mine}/photos`, JPG)).body;
  assert.equal((await call("hq", "GET", `${hq}/photos/${photoId}`)).status, 404, "not sent yet");
  assert.equal((await call("owner", "POST", `${mine}/submit`, { note: "Replaced" })).body.fix.status, "submitted");
  assert.equal((await call("owner", "POST", `${mine}/photos`, JPG)).body.code, "BAD_STATUS");

  const seen = (await call("hq", "GET", `${HQ}/fixes`)).body.fixes[0];
  assert.deepEqual([seen.name, seen.rounds[0].note, seen.rounds[0].photos], ["Nerul", "Replaced", [photoId]]);
  assert.doesNotMatch(JSON.stringify(seen), /u-owner|Name of/, "not who sent it");
  assert.equal((await call("hq", "GET", `${HQ}/overview`)).body.centres.find(c => c.schoolId === "S1").audits.toCheck, 1);

  assert.equal((await call("hq", "POST", `${hq}/return`, { reason: "", dueDate: day(3) })).status, 400);
  await call("hq", "POST", `${hq}/return`, { reason: "Still dark", dueDate: day(3) });
  assert.deepEqual(alerts.pop(), ["franchiseFixReturned", { schoolId: "S1", title: "Cameras on", dueDate: day(3) }]);
  const back = (await call("owner", "GET", `${MY}/audits`)).body.fixes[0];
  assert.deepEqual([back.status, back.dueDate, back.rounds[0].returnReason, back.ready], ["open", day(3), "Still dark", []]);
  await call("owner", "POST", `${mine}/photos`, JPG);
  await call("owner", "POST", `${mine}/submit`, {});
  assert.equal((await call("hq", "POST", `${hq}/accept`)).body.fix.status, "done");
  const s1 = (await call("hq", "GET", `${HQ}/overview`)).body.centres.find(c => c.schoolId === "S1").audits;
  assert.deepEqual(s1, { score: 50, visitDate: TODAY, openFixes: 0, overdueFixes: 0, toCheck: 0 });
});

test("a draft is deleted with its photos", async () => {
  const before = files.size;
  const a = (await call("hq", "POST", `${HQ}/audits`, { schoolId: "S2", visitDate: TODAY })).body.audit;
  await call("hq", "POST", `${HQ}/audits/${a.auditId}/points/${a.sections[0].points[0].id}/photos`, JPG);
  assert.equal((await call("hq", "DELETE", `${HQ}/audits/${a.auditId}`)).status, 200);
  assert.equal(files.size, before);
});

// ── Curriculum ──────────────────────────────────────────────────────────────

const WEEK = lessons.weekStart(TODAY), NEXT = lessons.addDays(WEEK, 7);
const AGE = lessons.AGE_GROUPS[0].id, BUILTIN = lessons.STARTER_ACTIVITIES[0];
const starter = { title: BUILTIN.title, learningArea: BUILTIN.learningArea, durationMins: 10, note: "", activityId: BUILTIN.id };
const planOf = async (classId, period = WEEK) => lessons.getPlan(lessons.planId("S1", "week", classId, period), "S1").catch(() => null);
let act, week, item;

test("head office plans in a space of its own", async () => {
  act = (await call("hq", "POST", `${CUR}/activities`, { title: "Brand song", learningArea: BUILTIN.learningArea, ageGroups: [AGE], durationMins: 10, objective: "Sing together", materials: "", steps: "Sing" })).body.activity;
  const days = { mon: [{ ...starter }, { ...starter, activityId: act.id, title: act.title }] };
  const r = await call("hq", "PUT", `${CUR}/plans`, { level: "week", classId: AGE, period: WEEK, theme: "Water", days });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  week = r.body.plan;
  assert.equal((await call("hq", "GET", `${CUR}/plans?level=week&period=${WEEK}`)).body.plans.length, 1);
  assert.equal((await call("hqOther", "GET", `${CUR}/plans?level=week&period=${WEEK}`)).body.plans.length, 0);
  assert.equal((await call("hqOther", "DELETE", `${CUR}/plans/${encodeURIComponent(week.id)}`)).status, 404);
  assert.equal((await call("teacher", "GET", `/api/lesson-plans/${encodeURIComponent(week.id)}`)).status, 404);
  assert.ok(!(await lessons.listActivities("S1")).some(a => a.title === "Brand song"));
});

test("only chosen linked schools get it", async () => {
  const send = (schoolIds, id = week.id, kind = "plan", who = "hq") => call(who, "POST", `${CUR}/send`, { kind, id, schoolIds });
  assert.equal((await send(["S1", "S3"])).body.code, "NOT_LINKED");
  assert.equal((await send([])).status, 400);
  assert.equal((await send(["S3"], week.id, "plan", "hqOther")).status, 404);
  assert.equal((await send(["S1"])).body.sent, 1);
  assert.deepEqual(alerts.pop(), ["franchisePlanSent", { schoolId: "S1", title: "Water" }]);
  item = (await call("teacher", "GET", INBOX)).body.items[0];
  assert.deepEqual([item.title, item.kind, item.activities.length], ["Water", "week", 1], "a built-in activity needs no copy");
  assert.deepEqual((await call("owner2", "GET", INBOX)).body, { success: true, linked: true, headOffice: "Brand", items: [] });
  assert.equal((await call("ownerFree", "GET", INBOX)).body.linked, false);
  assert.equal((await call("cook", "GET", INBOX)).status, 403);
  assert.equal((await call("ownerLow", "GET", INBOX)).body.code, "PLAN_LOCKED");
});

const use = (body, who = "teacher", id = item.id) => call(who, "POST", `${INBOX}/${id}/use`, body);

test("using it makes an ordinary plan, and never overwrites one unasked", async () => {
  await lessons.savePlan({ level: "week", classId: "k2", period: WEEK, theme: "Mine", days: {} }, { schoolId: "S1", actor: { id: "t", name: "T" } });
  assert.equal((await use({ classIds: [] })).status, 400);
  assert.equal((await use({ classIds: ["k9"] })).status, 404);
  assert.equal((await use({ classIds: ["k1"] }, "owner2")).status, 404);
  const r = (await use({ classIds: ["k1", "k2"] })).body;
  assert.deepEqual([r.saved.map(s => s.classId), r.skipped.map(s => s.classId)], [["k1"], ["k2"]]);
  assert.equal((await planOf("k2")).theme, "Mine");
  const mon = (await planOf("k1")).days.mon;
  assert.equal(mon[0].activityId, BUILTIN.id);
  const own = await lessons.findActivity(mon[1].activityId, "S1");
  assert.deepEqual([own.title, own.objective, own.builtIn], ["Brand song", "Sing together", false]);

  await use({ classIds: ["k1"], period: NEXT });
  assert.equal((await planOf("k1", NEXT)).theme, "Water");
  assert.equal((await lessons.listActivities("S1")).filter(a => a.title === "Brand song").length, 1, "no doubles");
  await use({ classIds: ["k2"], replace: true });
  assert.equal((await planOf("k2")).theme, "Water");
  assert.deepEqual((await call("teacher", "GET", INBOX)).body.items[0].usedFor, ["Nursery A", "Nursery B"]);
});

test("a later change by head office leaves the school's week alone", async () => {
  await call("hq", "PUT", `${CUR}/plans`, { level: "week", classId: AGE, period: WEEK, theme: "Air", days: { tue: [starter] } });
  assert.equal((await call("teacher", "GET", INBOX)).body.items[0].title, "Water", "not until it is sent again");
  await call("hq", "POST", `${CUR}/send`, { kind: "plan", id: week.id, schoolIds: ["S1"] });
  const again = (await call("teacher", "GET", INBOX)).body.items;
  assert.deepEqual([again.length, again[0].title, again[0].usedAt], [1, "Air", ""]);
  assert.equal((await planOf("k1")).theme, "Water");
  await call("hq", "DELETE", `${CUR}/plans/${encodeURIComponent(week.id)}`);
  assert.equal((await call("teacher", "GET", INBOX)).body.items.length, 1, "the school keeps its copy");
});

test("a year plan is for the leaders, and an activity goes to the library", async () => {
  const year = lessons.currentPeriods().year;
  const p = (await call("hq", "PUT", `${CUR}/plans`, { level: "year", classId: "", period: year, theme: "Explorers", months: [] })).body.plan;
  await call("hq", "POST", `${CUR}/send`, { kind: "plan", id: p.id, schoolIds: ["S1"] });
  await call("hq", "POST", `${CUR}/send`, { kind: "activity", id: act.id, schoolIds: ["S1"] });
  const items = (await call("owner", "GET", INBOX)).body.items;
  const y = items.find(i => i.kind === "year"), a = items.find(i => i.kind === "activity");
  assert.equal((await use({ classIds: [""] }, "teacher", y.id)).body.code, "MANAGE_ONLY");
  assert.equal((await use({ classIds: [""] }, "owner", y.id)).body.saved[0].className, "Whole school");
  assert.equal((await use({}, "teacher", a.id)).body.added, 1);
  const { sent } = (await call("hq", "GET", `${CUR}/sent`)).body;
  assert.ok(sent[p.id][0].usedAt);
  assert.doesNotMatch(JSON.stringify(sent), /Nursery|Name of/, "head office learns that it was used, not by which class");
});

test("nothing passes either way once a school is unlinked", async () => {
  await db.collection("franchiseOrgs").doc("ORG1").update({ schoolIds: ["S2"] });
  assert.equal((await use({ classIds: ["k1"] })).status, 404);
  assert.equal((await call("teacher", "GET", INBOX)).body.linked, false);
  assert.deepEqual((await call("owner", "GET", `${MY}/audits`)).body.fixes, []);
  assert.deepEqual((await call("hq", "GET", `${HQ}/fixes`)).body.fixes, []);
  assert.equal((await planOf("k1")).theme, "Water", "used plans belong to the school");
});
