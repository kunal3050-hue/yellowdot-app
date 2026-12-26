/**
 * staffNotifications.test.js — who the staff bell tells, and who can read it
 *
 * Runs the real service against the Firestore emulator, in a school of its own.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const svc    = require("../services/staffNotificationService");
const router = require("../routes/staffNotificationRoutes");
const roleSvc = require("../services/roleService");

// Role documents are shared by every test file and CI starts without any, so
// built-in roles answer with the permissions a new school is given. Custom
// roles still go through the real lookup.
const realAccess = roleSvc.getLoginAccess;
roleSvc.getLoginAccess = async (role, roleId, schoolId) => {
  const builtIn = !roleId && roleSvc.SYSTEM_ROLES.find(r => r.roleId === role);
  return builtIn
    ? { roleId: role, permissions: roleSvc.deriveRouteKeys(builtIn.permissions), roleMatrix: builtIn.permissions }
    : realAccess(role, roleId, schoolId);
};

const S = `sn-${Date.now()}`;
const OTHER = `${S}-other`;
const id = name => `${S}-${name}`;

const USERS = {
  owner:     { role: "center_owner" },                          // no centre: whole school
  adminA:    { role: "center_admin", centerId: "A" },
  adminB:    { role: "center_admin", centerId: "B" },
  desk:      { role: "reception", centerId: "A" },
  teacher:   { role: "teacher", centerId: "A" },
  teacher2:  { role: "teacher", centerId: "A" },
  left:      { role: "center_owner", status: "inactive" },
  parent:    { role: "parent" },
  mirror:    { role: "center_owner", aliasOf: id("owner") },    // the owner's Google login
  stripped:  { role: "admin", roleId: id("norole") },           // custom role that grants nothing
  outsider:  { role: "center_owner", schoolId: OTHER },
};

test.before(async () => {
  for (const [name, u] of Object.entries(USERS)) {
    await db.collection("users").doc(id(name)).set({ schoolId: S, status: "active", name, ...u });
  }
  await db.collection("staff").doc(id("stf")).set({ schoolId: S, linkedUserId: id("teacher") });
  await db.collection("staff").doc(id("stf-owner")).set({ schoolId: S, linkedUserId: id("mirror") });
});

const names = list => list.map(x => x.slice(S.length + 1)).sort();
const inbox = (name, schoolId = S) => svc.list({ schoolId, userId: id(name) });
const actor = name => ({ userId: id(name), accountId: id(name) });

const pickup = over => ({
  schoolId: S, centerId: "A", studentName: "Diya Patel", personName: "Ravi", relation: "Uncle",
  requestedBy: id("teacher"), ...over,
});
const incident = over => ({
  id: "INC-1", schoolId: S, incidentType: "Minor Fall", severity: "low", location: "Playground",
  studentName: "Diya Patel", createdBy: id("teacher"), ...over,
});
const leave = over => ({
  requestId: "LR-1", schoolId: S, centerId: "A", staffId: id("stf"), displayName: "Tara",
  leaveName: "Casual Leave", fromDate: "2026-12-20", toDate: "2026-12-21", status: "pending", ...over,
});

test("an approved pickup reaches whoever asked and the front desk, not every teacher", async () => {
  assert.deepEqual(names(await svc.pickupDecided(pickup({ status: "approved" }))), ["desk", "teacher"]);
  const [n] = await inbox("teacher");
  assert.equal(n.title, "Pickup approved for Diya Patel");
  assert.equal(n.read, false);
});

test("a refused pickup also reaches the leaders of that centre", async () => {
  const told = await svc.pickupDecided(pickup({ status: "rejected" }));
  assert.deepEqual(names(told), ["adminA", "desk", "owner", "teacher"]);
  assert.equal((await inbox("teacher"))[0].title, "Do not release Diya Patel");
});

test("an incident reaches leaders who can open Incidents, but not its author", async () => {
  assert.deepEqual(names(await svc.incidentReported(incident(), { centerId: "A", actor: actor("teacher") })), ["adminA", "owner"]);
  assert.deepEqual(names(await svc.incidentReported(incident(), { centerId: "B", actor: actor("owner") })), ["adminB"]);
});

test("high and critical incidents are marked urgent", async () => {
  await svc.incidentReported(incident({ severity: "critical" }), { centerId: "A", actor: actor("teacher") });
  const [n] = await inbox("adminA");
  assert.equal(n.priority, "high");
  assert.match(n.message, /^Critical severity/);
});

test("a parent's acknowledgement goes to the report's author", async () => {
  assert.deepEqual(names(await svc.incidentAcknowledged(incident())), ["teacher"]);
});

const medicine = over => ({
  id: "MED-1", schoolId: S, centerId: "A", studentName: "Diya Patel", medicineName: "Calpol",
  dosage: "5 ml", times: ["11:00", "14:00"], startDate: "2026-12-20", endDate: "2026-12-20", ...over,
});

test("a medicine request reaches everyone in that centre who gives doses, urgently", async () => {
  assert.deepEqual(names(await svc.medicationRequested(medicine())), ["adminA", "owner", "teacher", "teacher2"]);
  const [n] = await inbox("teacher2");
  assert.equal(n.type, "medication_requested");
  assert.equal(n.priority, "high");
  assert.equal(n.title, "Medicine for Diya Patel");
  assert.match(n.message, /Calpol, 5 ml at 11:00, 14:00 on 20 Dec/);
});

test("a parent stopping a medicine tells the same people not to give it", async () => {
  assert.deepEqual(names(await svc.medicationStopped(medicine({ centerId: "B" }))), ["adminB", "owner"]);
  assert.equal((await inbox("adminB"))[0].type, "medication_stopped");
});

test("a parent's chat message reaches everyone in that centre who answers parents, and is pushed", async () => {
  const student = { schoolId: S, centerId: "A", studentId: "YD001", studentName: "Diya Patel" };
  const told = await svc.chatMessageReceived({ id: "m1", senderName: "Meera", text: "Diya has a cough." }, { student });
  assert.deepEqual(names(told), ["adminA", "owner", "teacher", "teacher2"]);
  const [n] = await inbox("teacher");
  assert.equal(n.type, "chat_message");
  assert.equal(n.title, "Meera · Diya Patel's parent");
  assert.equal(n.message, "Diya has a cough.");
  assert.equal(n.deepLink, "/chat?child=YD001");
  assert.equal(svc.shouldPush(n.type, n.priority), true);

  await svc.chatMessageReceived({ id: "m2", senderName: "Meera", text: "" }, { student });
  assert.equal((await inbox("teacher"))[0].message, "📷 Sent a photo");
});

test("with a class teacher allocated, a chat message alerts that teacher and the leaders only", async () => {
  await db.collection("teacherAllocations").doc(id("alloc-dc")).set({
    schoolId: S, userId: id("teacher2"), className: "Daycare", classKey: "daycare", status: "Active",
  });
  await db.collection("teacherAllocations").doc(id("alloc-off")).set({
    schoolId: S, userId: id("teacher"), className: "Daycare", classKey: "daycare", status: "Inactive",
  });
  const student = { schoolId: S, centerId: "A", studentId: "YD002", studentName: "Kabir", class: "Daycare " };
  const told = await svc.chatMessageReceived({ id: "m3", senderName: "Ravi", text: "Running late." }, { student });
  assert.deepEqual(names(told), ["adminA", "owner", "teacher2"], "inactive allocations and other teachers are not alerted");

  // A class nobody is allocated to still reaches everyone who answers parents.
  const other = { ...student, studentId: "YD003", class: "Nursery" };
  assert.deepEqual(names(await svc.chatMessageReceived({ id: "m4", senderName: "Ravi", text: "Hi" }, { student: other })),
    ["adminA", "owner", "teacher", "teacher2"]);
});

test("a leave request reaches approvers; the answer reaches the employee", async () => {
  assert.deepEqual(names(await svc.leaveRequested(leave(), { actor: actor("teacher") })), ["adminA", "owner"]);
  assert.deepEqual(names(await svc.leaveDecided(leave({ status: "rejected", approverComment: "Sports day" }), { actor: actor("owner") })), ["teacher"]);
  const [n] = await inbox("teacher");
  assert.equal(n.title, "Your leave was rejected");
  assert.match(n.message, /Sports day/);
  assert.match(n.deepLink, /status=rejected&focus=LR-1$/);
});

test("nobody is told about their own leave, filed or cancelled by themselves", async () => {
  // Filed by an admin for the owner, whose staff record points at a Google mirror.
  const forOwner = leave({ staffId: id("stf-owner") });
  assert.deepEqual(names(await svc.leaveRequested(forOwner, { actor: actor("adminB") })), ["adminA"]);
  assert.deepEqual(await svc.leaveDecided(leave({ status: "cancelled" }), { actor: actor("teacher") }), []);
});

test("leave that needs no approval does not bother approvers", async () => {
  assert.deepEqual(names(await svc.leaveRequested(leave({ status: "approved" }), { actor: actor("adminA") })), ["teacher"]);
});

test("a failing alert never throws at the caller", async () => {
  assert.deepEqual(await svc.pickupDecided(null), []);
  assert.deepEqual(await svc.incidentReported(undefined), []);
});

// ── The routes ───────────────────────────────────────────────────────

async function call(method, path, user, { params = {}, query = {} } = {}) {
  const layer = router.stack.find(l => l.route?.path === path && l.route.methods[method]);
  assert.ok(layer, `no ${method} ${path}`);
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await layer.route.stack[0].handle({ user, params, query, method, path }, res);
  return res;
}
const BASE = "/api/staff-notifications";

test("the routes are closed to parents and unregistered logins", () => {
  const guard = router.stack.filter(l => !l.route).at(-1).handle;
  for (const role of ["parent", "unknown"]) {
    let code = 0, passed = false;
    guard({ user: { role } }, { status(c) { code = c; return this; }, json() {} }, () => { passed = true; });
    assert.equal(code, 403, role);
    assert.equal(passed, false, role);
  }
});

test("a person reads and clears only their own alerts, on either login", async () => {
  const google = { role: "center_owner", schoolId: S, userId: id("mirror"), accountId: id("owner") };
  const admin  = { role: "center_admin", schoolId: S, ...actor("adminA") };
  const mine = (await call("get", BASE, google)).body.notifications;
  assert.ok(mine.length > 1);
  assert.deepEqual(mine.map(n => n.createdAt), mine.map(n => n.createdAt).sort().reverse());
  assert.equal((await call("get", BASE, google, { query: { limit: "1" } })).body.notifications.length, 1);
  assert.equal((await call("get", `${BASE}/unread-count`, google)).body.count, mine.length);

  assert.equal((await call("patch", `${BASE}/:id/read`, admin, { params: { id: mine[0].id } })).code, 404);
  assert.equal((await call("patch", `${BASE}/:id/read`, google, { params: { id: mine[0].id } })).code, 200);
  assert.equal((await call("get", `${BASE}/unread-count`, google)).body.count, mine.length - 1);

  const before = (await call("get", `${BASE}/unread-count`, admin)).body.count;
  await call("patch", `${BASE}/read-all`, google);
  assert.equal((await call("get", `${BASE}/unread-count`, google)).body.count, 0);
  assert.equal((await call("get", `${BASE}/unread-count`, admin)).body.count, before);
});

test("the same login in another school, and a platform operator, see nothing", async () => {
  const moved = { role: "center_owner", schoolId: OTHER, ...actor("owner") };
  assert.deepEqual((await call("get", BASE, moved)).body.notifications, []);
  const operator = { role: "platform_admin", userId: "op" };
  assert.deepEqual((await call("get", BASE, operator)).body.notifications, []);
  assert.equal((await call("get", `${BASE}/unread-count`, operator)).body.count, 0);
});

test("a medicine reminder reaches everyone who gives doses in that centre", async () => {
  const doses = [
    { studentName: "Aarav", medicineName: "Calpol", dosage: "5 ml" },
    { studentName: "Mira",  medicineName: "Cough syrup", dosage: "2.5 ml" },
  ];
  const due = await svc.medicationReminder({ schoolId: S, centerId: "A", time: "14:00", stage: "due", doses });
  assert.deepEqual(names(due), ["adminA", "owner", "teacher", "teacher2"]);
  const [latest] = await inbox("teacher2");
  assert.equal(latest.type, "medication_due");
  assert.equal(latest.title, "Medicine due at 2:00 PM");
  assert.match(latest.message, /Aarav: Calpol 5 ml; Mira: Cough syrup 2.5 ml/);
  assert.equal(latest.deepLink, "/medication");

  const late = await svc.medicationReminder({ schoolId: S, centerId: "B", time: "09:30", stage: "overdue", doses: doses.slice(0, 1) });
  assert.deepEqual(names(late), ["adminB", "owner"]);
  assert.equal((await inbox("adminB"))[0].title, "Overdue: 9:30 AM medicine not recorded");
});


// Module 62: alerts are stored once and worded in each reader's language.
test("a staff member's list is worded in the language they chose, even from their Google login", async () => {
  const languageSvc = require("../services/languageService");
  await languageSvc.saveSchoolLanguages(S, { enabled: ["en", "hi"], default: "en" });
  // Chosen while signed in through the Google mirror: kept for the original login too.
  await languageSvc.setPreference({ userId: id("mirror"), accountId: id("owner"), schoolId: S, role: "center_owner" }, "hi");
  await svc.incidentReported(incident({ id: "INC-LANG", severity: "high", reportedByName: "Asha" }), { centerId: "A" });

  const [mine] = (await inbox("owner")).filter(n => n.deepLink.includes("INC-LANG"));
  assert.notEqual(mine.title, "Minor Fall: Diya Patel", "Hindi for the owner");
  assert.match(mine.title, /Diya Patel/);
  assert.ok(!mine.message.includes("Playground"), mine.message);

  const [theirs] = (await inbox("adminA")).filter(n => n.deepLink.includes("INC-LANG"));
  assert.equal(theirs.title, "Minor Fall: Diya Patel", "English for someone who chose nothing");
  assert.equal(theirs.message, "High severity. Playground. Reported by Asha.");
});

test("a store order reaches everyone who runs the store, in their language", async () => {
  const order = {
    studentName: "Diya Patel", parentName: "Meera", total: 1224.5,
    lines: [
      { name: "School T-shirt", variantLabel: "Size 4", qty: 2, price: 350 },
      { name: "Story book set", variantLabel: "", qty: 1, price: 499 },
      { name: "Crayons", variantLabel: "", qty: 1, price: 25.5 },
      { name: "Bag", variantLabel: "", qty: 1, price: 0 },
    ],
  };
  // Owners and centre admins hold the Inventory page; reception and teachers do not.
  assert.deepEqual(names(await svc.storeOrderPlaced(order, { schoolId: S })), ["adminA", "adminB", "owner"]);
  const [n] = (await inbox("adminA")).filter(x => x.type === "store_order_placed");
  assert.equal(n.type, "store_order_placed");
  assert.equal(n.deepLink, "/inventory?tab=orders");
  assert.equal(n.title, "New store order: Diya Patel");
  assert.equal(n.message, "Meera ordered 5 items (2 × School T-shirt (Size 4), Story book set, Crayons +1), ₹1,224.5. They will pay at the office.");
  assert.ok(svc.shouldPush("store_order_placed", "medium"), "store orders go to phones");
  // The owner chose Hindi earlier in this file: their bell re-words it.
  const [hi] = (await inbox("owner")).filter(x => x.type === "store_order_placed");
  assert.equal(hi.title, "स्टोर का नया ऑर्डर: Diya Patel");
  assert.match(hi.message, /^Meera ने 5 चीज़ें ऑर्डर कीं/);
});
