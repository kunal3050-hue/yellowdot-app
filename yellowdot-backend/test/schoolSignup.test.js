/**
 * schoolSignup.test.js — a new preschool joins through a link
 *
 * The whole server with the real authMiddleware; only the token check, the
 * Auth accounts and Firestore are replaced. What must hold: nobody but an
 * operator makes or approves a link, nothing is created before approval, and
 * one approval makes exactly one working school.
 */
const test   = require("node:test");
const assert = require("node:assert/strict");

const { db, auth } = require("../firebaseAdmin");
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch = fake.batch;

const TOKENS = {
  dev:    { uid: "u-dev",   email: "dev@kue.com" },
  admin:  { uid: "u-admin", email: "admin@s1.com" },
  ops:    { uid: "u-ops",   email: "ops@kue.com" },
  asha:   { uid: "g-asha",  email: "asha@gmail.com", email_verified: true },
};
auth.verifyIdToken = async t => { if (!TOKENS[t]) throw new Error("bad token"); return TOKENS[t]; };
const accounts = new Map();
auth.getUserByEmail = async e => { if (!accounts.has(e)) throw Object.assign(new Error("none"), { code: "auth/user-not-found" }); return accounts.get(e); };
auth.createUser = async u => { assert.equal(u.password, undefined); const r = { uid: `auth-${u.email}`, ...u }; accounts.set(u.email, r); return r; };

fake.seed("tenants", "S1", { tenantId: "S1", slug: "s1", schoolName: "One", status: "active", createdAt: "2026-01-01" });
fake.seed("users", "u-dev",   { role: "developer", schoolId: "S1", email: "dev@kue.com", name: "Dev", status: "active" });
fake.seed("users", "u-admin", { role: "admin", schoolId: "S1", email: "admin@s1.com", name: "Ada", status: "active" });
fake.seed("platformUsers", "u-ops", { role: "platform_admin", email: "ops@kue.com", status: "active" });
fake.seed("students", "kid", { studentId: "kid", schoolId: "S1", fatherEmail: "dad@gmail.com" });

const roleSvc = require("../services/roleService");
const app = require("../server");
let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); setTimeout(() => process.exit(), 200).unref(); });

async function call(who, method, url, body) {
  const res = await fetch(base + url, { method, headers: { ...(who ? { authorization: `Bearer ${who}` } : {}), "content-type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const OFFER = { plan: "professional", startsOn: "2099-04-01", endsOn: "2099-06-30", price: 1500, priceBasis: "month", payNote: "UPI to KUE" };
const FORM  = { schoolName: "Sunrise Kids", address: "1 Hill Road", city: "Pune", phone: "98765 43210", ownerName: "Asha Rao", ownerPhone: "9876543211", ownerEmail: "Asha@Gmail.com", students: "40", agree: true };
const pub = id => `/api/public/school-signup/${id}`;
const op  = (id, what) => `/api/school-signups/${id}/${what}`;
const newLink = async (offer = {}) => (await call("dev", "POST", "/api/school-signups", { schoolName: "Sunrise", offer: { ...OFFER, ...offer } })).body.signup;
const sent = async (form = {}) => { const s = await newLink(); assert.equal((await call("", "POST", pub(s.id), { ...FORM, ...form })).status, 200); return s; };
const schools = () => fake.all("tenants").length;

test("only an operator who may create schools can use the console side", async () => {
  const s = await newLink();
  for (const [who, code] of [["", 401], ["admin", 403], ["ops", 403]]) {
    assert.equal((await call(who, "GET", "/api/school-signups")).status, code, who);
    assert.equal((await call(who, "POST", "/api/school-signups", {})).status, code, who);
    for (const what of ["approve", "changes", "cancel"]) assert.equal((await call(who, "POST", op(s.id, what), {})).status, code, `${who} ${what}`);
  }
});

test("an offer that makes no sense is refused", async () => {
  for (const bad of [{ plan: "trial" }, { plan: "gold" }, { endsOn: "2099-03-01" }, { startsOn: "2020-01-01", endsOn: "2020-02-01" }, { endsOn: "2099-06-31" }, { price: 1.5 }, { price: null }, { priceBasis: "week" }]) {
    assert.equal((await call("dev", "POST", "/api/school-signups", { schoolName: "X", offer: { ...OFFER, ...bad } })).status, 400, JSON.stringify(bad));
  }
});

test("the public page shows the offer and nothing internal; a wrong link shows nothing", async () => {
  const s = await newLink();
  const { body } = await call("", "GET", pub(s.id));
  assert.deepEqual(Object.keys(body).sort(), ["offer", "schoolName", "status"]);
  assert.equal(body.offer.packageName, "Grow");
  assert.equal((await call("", "GET", pub("x".repeat(32)))).status, 404);
  assert.equal((await call("", "GET", pub("short"))).status, 404);
});

test("details are checked, and an email in use anywhere is refused", async () => {
  const s = await newLink();
  for (const bad of [{ schoolName: " " }, { ownerPhone: "12" }, { ownerEmail: "asha" }, { pincode: "12" }, { gstin: "ABC" }, { students: "many" }, { agree: false }]) {
    assert.equal((await call("", "POST", pub(s.id), { ...FORM, ...bad })).status, 400, JSON.stringify(bad));
  }
  for (const ownerEmail of ["admin@s1.com", "ops@kue.com", "dad@gmail.com"]) {
    assert.equal((await call("", "POST", pub(s.id), { ...FORM, ownerEmail })).body.code, "EMAIL_TAKEN", ownerEmail);
  }
});

test("sending creates no school, tells the operator, and cannot be done twice", async () => {
  const before = schools();
  const s = await sent();
  assert.equal(schools(), before);
  assert.equal((await call("", "POST", pub(s.id), FORM)).status, 409);
  assert.deepEqual(Object.keys((await call("", "GET", pub(s.id))).body).sort(), ["offer", "schoolName", "status"], "no contact details on the link");
  assert.equal((await call("dev", "POST", op((await newLink()).id, "approve"))).status, 409, "an empty form cannot be approved");
});

test("sent back, corrected, approved: one school, on trial to its last day, that the owner can open", async () => {
  const s = await sent({ city: "Pun" });
  assert.equal((await call("dev", "POST", op(s.id, "changes"), { note: "" })).status, 400);
  await call("dev", "POST", op(s.id, "changes"), { note: "Check the city" });
  const back = (await call("", "GET", pub(s.id))).body;
  assert.equal(back.note, "Check the city");
  assert.equal(back.details.city, "Pun");
  assert.equal((await call("", "POST", pub(s.id), FORM)).status, 200);

  const before = schools();
  const done = await call("dev", "POST", op(s.id, "approve"));
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(schools(), before + 1);
  assert.equal((await call("dev", "POST", op(s.id, "approve"))).status, 409);
  assert.equal(schools(), before + 1);

  const t = fake.peek("tenants", "sunrise-kids");
  assert.equal(t.status, "trial");
  assert.equal(t.subscriptionPlan, "professional");
  assert.equal(t.trialEndsAt, "2099-06-30T18:29:59.000Z");
  assert.deepEqual(t.trialTerms, { startsOn: "2099-04-01", endsOn: "2099-06-30", price: 1500, priceBasis: "month" });
  assert.equal(fake.peek("settings", "school_sunrise-kids").name, "Sunrise Kids");
  assert.ok(await roleSvc.getOne("teacher", "sunrise-kids"));

  const me = (await call("asha", "GET", "/api/auth/me")).body;
  assert.equal(me.user.role, "center_owner");
  assert.equal(fake.peek("users", "auth-asha@gmail.com").schoolId, "sunrise-kids");
  assert.ok(!me.tenantBlocked);
  assert.equal((await call("", "GET", pub(s.id))).body.ownerEmail, "asha@gmail.com");
});

test("a second school of the same name gets its own id", async () => {
  const s = await sent({ ownerEmail: "ravi@gmail.com" });
  assert.equal((await call("dev", "POST", op(s.id, "approve"))).body.signup.schoolId, "sunrise-kids-pune");
});

test("an approval that fails half way is finished by approving again, on the same school", async () => {
  const s = await sent({ schoolName: "Blue Bird", ownerEmail: "bela@gmail.com" });
  const real = auth.createUser;
  auth.createUser = async () => { throw new Error("network"); };
  assert.equal((await call("dev", "POST", op(s.id, "approve"))).status, 500);
  auth.createUser = real;
  assert.equal((await call("dev", "POST", op(s.id, "cancel"))).status, 409, "a half-made school is not dropped");
  const before = schools();
  assert.equal((await call("dev", "POST", op(s.id, "approve"))).body.signup.schoolId, "blue-bird");
  assert.equal(schools(), before);
});

test("a cancelled or expired link is closed", async () => {
  const a = await newLink();
  await call("dev", "POST", op(a.id, "cancel"));
  const b = await newLink();
  await db.collection("schoolSignups").doc(b.id).update({ expiresAt: "2020-01-01T00:00:00.000Z" });
  for (const { id } of [a, b]) {
    assert.deepEqual((await call("", "GET", pub(id))).body, { status: "closed" });
    assert.equal((await call("", "POST", pub(id), FORM)).status, 410);
  }
});
