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

const images = require("../services/publicImageStore");
const files = new Set();
images.save   = async (folder, img) => { const path = `${folder}/${files.size + Math.random()}.${img.ext}`; files.add(path); return { path, url: `https://files.test/${path}` }; };
images.remove = async path => { files.delete(path); };
const PNG = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");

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
const FORM  = { schoolName: "Sunrise Kids", email: "Asha@Gmail.com", phone: "98765 43210", address: "1 Hill Road, Pune", agree: true };
const pub = id => `/api/public/school-signup/${id}`;
const op  = (id, what) => `/api/school-signups/${id}/${what}`;
const newLink = async (offer = {}) => (await call("dev", "POST", "/api/school-signups", { schoolName: "Sunrise", whatsapp: "98765 43210", offer: { ...OFFER, ...offer } })).body.signup;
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
    assert.equal((await call("dev", "POST", "/api/school-signups", { schoolName: "X", whatsapp: "9876543210", offer: { ...OFFER, ...bad } })).status, 400, JSON.stringify(bad));
  }
});

test("the WhatsApp number is needed, and kept in the form a chat link opens", async () => {
  const make = whatsapp => call("dev", "POST", "/api/school-signups", { schoolName: "X", whatsapp, offer: OFFER });
  for (const bad of ["", undefined, "12345", "98765"]) assert.equal((await make(bad)).status, 400, String(bad));
  for (const [typed, kept] of [["98765 43210", "919876543210"], ["098765-43210", "919876543210"], ["+91 98765 43210", "919876543210"], ["+971 50 123 4567", "971501234567"]]) {
    assert.equal((await make(typed)).body.signup.whatsapp, kept, typed);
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
  for (const bad of [{ schoolName: " " }, { phone: "12" }, { email: "asha" }, { email: "" }, { address: "" }, { logo: "https://x.test/a.png" }, { logo: "data:image/png;base64,PHN2Zz4=" }, { logo: PNG.slice(0, -4) + "A".repeat(2_100_000) }, { agree: false }]) {
    assert.equal((await call("", "POST", pub(s.id), { ...FORM, ...bad })).status, 400, JSON.stringify(bad));
  }
  for (const email of ["admin@s1.com", "ops@kue.com", "dad@gmail.com"]) {
    assert.equal((await call("", "POST", pub(s.id), { ...FORM, email, logo: PNG })).body.code, "EMAIL_TAKEN", email);
  }
  assert.equal(files.size, 0, "a refused form leaves no picture behind");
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
  const s = await sent({ address: "1 Hill Road, Pun", logo: PNG });
  assert.equal((await call("dev", "POST", op(s.id, "changes"), { note: "" })).status, 400);
  await call("dev", "POST", op(s.id, "changes"), { note: "Check the address" });
  const back = (await call("", "GET", pub(s.id))).body;
  assert.equal(back.note, "Check the address");
  assert.deepEqual(Object.keys(back.details).sort(), ["address", "email", "logoUrl", "phone", "schoolName"]);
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
  const profile = fake.peek("settings", "school_sunrise-kids");
  assert.equal(profile.name, "Sunrise Kids");
  assert.equal(profile.address, "1 Hill Road, Pune");
  assert.equal(profile.logoUrl, back.details.logoUrl, "the logo sent the first time is kept");
  assert.ok(await roleSvc.getOne("teacher", "sunrise-kids"));

  const me = (await call("asha", "GET", "/api/auth/me")).body;
  assert.equal(me.user.role, "center_owner");
  assert.equal(fake.peek("users", "auth-asha@gmail.com").schoolId, "sunrise-kids");
  assert.ok(!me.tenantBlocked);
  assert.equal((await call("", "GET", pub(s.id))).body.ownerEmail, "asha@gmail.com");
});

test("a second school of the same name gets its own id", async () => {
  const s = await sent({ email: "ravi@gmail.com" });
  assert.equal((await call("dev", "POST", op(s.id, "approve"))).body.signup.schoolId, "sunrise-kids-2");
});

test("a logo can be replaced or taken away, and never leaves the old file behind", async () => {
  files.clear();
  const s = await sent({ email: "logo@gmail.com", logo: PNG });
  const first = [...files][0];
  await call("dev", "POST", op(s.id, "changes"), { note: "Clearer logo please" });
  await call("", "POST", pub(s.id), { ...FORM, email: "logo@gmail.com", logo: PNG });
  assert.equal(files.size, 1);
  assert.ok(!files.has(first));
  await call("dev", "POST", op(s.id, "changes"), { note: "No logo then" });
  await call("", "POST", pub(s.id), { ...FORM, email: "logo@gmail.com", removeLogo: true });
  assert.equal(files.size, 0);

  const c = await sent({ email: "logo2@gmail.com", logo: PNG });
  await call("dev", "POST", op(c.id, "cancel"));
  assert.equal(files.size, 0, "cancelling removes it too");
});

test("details sent on the first, longer form can still be approved", async () => {
  const s = await newLink();
  await db.collection("schoolSignups").doc(s.id).update({ status: "submitted", details: {
    schoolName: "Old Form", address: "2 Lake Road", city: "Thane", pincode: "400601", phone: "9876543210", email: "office@old.com",
    ownerName: "Meena Iyer", ownerPhone: "9876543211", ownerEmail: "meena@gmail.com",
  } });
  assert.equal((await call("dev", "POST", op(s.id, "approve"))).status, 200);
  assert.equal(fake.peek("users", "auth-meena@gmail.com").name, "Meena Iyer");
  assert.equal(fake.peek("settings", "school_old-form").address, "2 Lake Road, Thane, 400601");
});

test("an approval that fails half way is finished by approving again, on the same school", async () => {
  const s = await sent({ schoolName: "Blue Bird", email: "bela@gmail.com" });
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
