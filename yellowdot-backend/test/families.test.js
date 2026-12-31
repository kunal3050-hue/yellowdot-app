/**
 * families.test.js — Families pages: linking, suggestions, fees, documents
 *
 * Real routes over HTTP against the Firestore emulator, in a school of its
 * own. Only sign-in and the file bucket are stand-ins.
 *
 * What matters most here is what billing reads: a linked child's familyId and
 * siblingOrder (eldest first), because the sibling discount is given by them.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const express = require("express");
const { db }  = require("../firebaseAdmin");

const S = `fam-${Date.now()}`;
const OTHER = `${S}-other`;

const files = new Map();
const store = require("../services/privateFileStore");
store.save   = async (path, buffer) => { files.set(path, buffer); };
store.read   = async path => files.get(path);
store.remove = async path => { files.delete(path); };

const PAGE = ["families"];
const USERS = {
  admin:    { userId: `${S}-admin`, name: "Asha", role: "admin",        schoolId: S, permissions: PAGE },
  cadmin:   { userId: `${S}-ca`,    name: "Chan", role: "center_admin", schoolId: S, permissions: PAGE },
  // Holds the Families page but is not in billing's collect tier.
  helper:   { userId: `${S}-help`,  name: "Hari", role: "teacher",      schoolId: S, permissions: PAGE },
  teacher:  { userId: `${S}-t`,     name: "Tara", role: "teacher",      schoolId: S, permissions: ["attendance"] },
  outsider: { userId: `${S}-x`,     name: "Xav",  role: "admin",        schoolId: OTHER, permissions: PAGE },
};
const mw = require("../middleware/authMiddleware");
mw.authenticate = (req, res, next) => {
  req.user = USERS[req.get("x-test-user")];
  return req.user ? next() : res.status(401).json({ error: "Authentication required." });
};

const kid = (id, extra = {}) => db.collection("students").doc(`${S}-${id}`).set({
  studentId: `${S}-${id}`, schoolId: S, studentName: id, status: "Active", ...extra,
});
const sid = id => `${S}-${id}`;
const student = async id => (await db.collection("students").doc(sid(id)).get()).data();

let base, server;
async function call(user, method, path, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const res = await fetch(base + path, {
    method,
    headers: {
      "x-test-user": user,
      ...(body && !isBuf ? { "Content-Type": "application/json" } : {}),
      ...(isBuf ? { "Content-Type": "application/octet-stream" } : {}),
      ...headers,
    },
    body: body ? (isBuf ? body : JSON.stringify(body)) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data };
}

test.before(async () => {
  await Promise.all([
    // Siblings: same mother, phone written two ways; Ravi is eldest but listed last.
    kid("meera", { dob: "2022-05-01", motherWhatsApp: "+91 98765 43210", motherName: "Lata", fatherName: "Raj" }),
    kid("ravi",  { dob: "2020-01-10", motherWhatsApp: "09876543210", fatherEmail: "raj@example.com", fatherName: "Raj", motherName: "Lata" }),
    // Shares the father's email with Ravi → same group.
    kid("tiny",  { dob: "2023-08-01", fatherEmail: "RAJ@example.com" }),
    // Unrelated pair, dismissed later.
    kid("x1",    { motherWhatsApp: "9000000001" }),
    kid("x2",    { motherWhatsApp: "9000000001" }),
    // A loner, and a child who has left.
    kid("solo",  { motherWhatsApp: "9111111111" }),
    kid("gone",  { motherWhatsApp: "9111111111", status: "Inactive" }),
    // Same phone, another school: must never appear or link.
    db.collection("students").doc(`${OTHER}-kid`).set({ studentId: `${OTHER}-kid`, schoolId: OTHER, studentName: "Far", status: "Active", motherWhatsApp: "9876543210" }),
  ]);
  const app = express();
  app.use(express.json());
  app.use(require("../routes/familyRoutes"));
  await new Promise(r => { server = app.listen(0, "127.0.0.1", r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test("only roles holding the Families page get in", async () => {
  assert.equal((await call("teacher", "GET", "/api/families")).status, 403);
  assert.equal((await call("admin", "GET", "/api/families")).status, 200);
});

let suggestionKey, famId;

test("suggestions group children by shared phone or email, within the school only", async () => {
  const { status, data } = await call("admin", "GET", "/api/families/suggestions");
  assert.equal(status, 200);
  const raj = data.suggestions.find(s => s.children.some(c => c.studentId === sid("ravi")));
  assert.ok(raj, "the Raj children are suggested");
  assert.equal(raj.kind, "new");
  assert.deepEqual(raj.children.map(c => c.studentId).sort(), [sid("meera"), sid("ravi"), sid("tiny")].sort());
  assert.equal(raj.guardians.guardian1Name, "Raj", "prefilled from the eldest child");
  assert.ok(!data.suggestions.some(s => s.children.some(c => c.studentId.startsWith(OTHER))), "no other school's child");
  assert.ok(!data.suggestions.some(s => s.children.some(c => c.studentId === sid("solo"))), "an inactive sibling does not make a pair");
  suggestionKey = raj.key;
});

test("applying a suggestion creates the family and numbers the children eldest first", async () => {
  const { status, data } = await call("admin", "POST", "/api/families/suggestions/apply", { key: suggestionKey });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.linked, 3);
  famId = data.familyId;
  const fam = (await call("admin", "GET", `/api/families/${famId}`)).data.family;
  assert.equal(fam.studentIds.length, 3);
  assert.equal((await student("ravi")).siblingOrder, 1);
  assert.equal((await student("meera")).siblingOrder, 2);
  assert.equal((await student("tiny")).siblingOrder, 3);
  assert.equal((await student("meera")).familyId, famId);
  assert.equal((await student("meera")).isSibling, true);

  const again = await call("admin", "POST", "/api/families/suggestions/apply", { key: suggestionKey });
  assert.equal(again.status, 409, "a stale suggestion is refused");
});

test("dismissing a suggestion hides it for good", async () => {
  const list = (await call("admin", "GET", "/api/families/suggestions")).data.suggestions;
  const pair = list.find(s => s.children.some(c => c.studentId === sid("x1")));
  assert.ok(pair);
  assert.equal((await call("helper", "POST", "/api/families/suggestions/dismiss", { key: pair.key })).status, 200);
  const after = (await call("admin", "GET", "/api/families/suggestions")).data.suggestions;
  assert.ok(!after.some(s => s.key === pair.key));
});

test("a new child sharing a contact is suggested to join the existing family", async () => {
  await kid("baby", { dob: "2024-02-02", motherWhatsApp: "9876543210" });
  const list = (await call("admin", "GET", "/api/families/suggestions")).data.suggestions;
  const join = list.find(s => s.kind === "join" && s.familyId === famId);
  assert.ok(join, JSON.stringify(list));
  assert.deepEqual(join.children.filter(c => !c.inFamily).map(c => c.studentId), [sid("baby")]);
  assert.equal((await call("admin", "POST", "/api/families/suggestions/apply", { key: join.key })).status, 200);
  assert.equal((await student("baby")).siblingOrder, 4);
});

test("linking checks the school, and moving a child takes them out of the old family", async () => {
  const other = await call("admin", "POST", `/api/families/${famId}/students/${OTHER}-kid`);
  assert.equal(other.status, 404, "another school's child cannot be linked");

  const created = await call("admin", "POST", "/api/families", { guardian1Name: "Solo Mum", primaryContact: "9111111111" });
  assert.equal(created.status, 201);
  const fam2 = created.data.familyId;

  assert.equal((await call("admin", "POST", `/api/families/${fam2}/students/${sid("tiny")}`)).status, 200);
  const first = (await call("admin", "GET", `/api/families/${famId}`)).data.family;
  assert.ok(!first.studentIds.includes(sid("tiny")), "taken out of the first family");
  assert.equal((await student("tiny")).familyId, fam2);
  assert.equal((await student("tiny")).siblingOrder, 1);
  assert.equal((await student("tiny")).isSibling, false);
  assert.equal((await student("baby")).siblingOrder, 3, "the first family is renumbered");

  const notMember = await call("admin", "DELETE", `/api/families/${famId}/students/${sid("tiny")}`);
  assert.equal(notMember.status, 404);
});

test("PUT cannot rewrite the children list behind billing's back", async () => {
  await call("admin", "PUT", `/api/families/${famId}`, { studentIds: [], address: "12 Lane" });
  const fam = (await call("admin", "GET", `/api/families/${famId}`)).data.family;
  assert.equal(fam.studentIds.length, 3);
  assert.equal(fam.address, "12 Lane");
});

test("another school cannot see or change the family", async () => {
  assert.equal((await call("outsider", "GET", `/api/families/${famId}`)).status, 404);
  assert.equal((await call("outsider", "GET", `/api/families/${famId}/fees`)).status, 404);
  assert.equal((await call("outsider", "POST", `/api/families/${famId}/documents`, Buffer.from("%PDF-1.4 x"), { "X-Document-Type": "Other" })).status, 404);
});

test("fees: totals across the children and the sibling discount each one gets", async () => {
  await db.collection("settings").doc(`feeRules_${S}`).set({ schoolId: S, siblingDiscount: { enabled: true, feeTypes: ["tuition"] } });
  await db.collection("_settings").doc(`siblingDiscounts_${S}`).set({ schoolId: S, rules: [
    { siblingOrder: 2, discountPercent: 10, label: "2nd" },
    { siblingOrder: 3, discountPercent: 15, label: "3rd+" },
  ] });
  const inv = (id, studentId, balance, dueDate, extra = {}) => db.collection("feeInvoices").doc(`${S}-${id}`).set({
    schoolId: S, studentId, invoiceNumber: id, invoiceDate: "2026-12-01", dueDate,
    totalAmount: 1000, paidAmount: 1000 - balance, balance, status: balance ? "Pending" : "Paid", lines: [], ...extra,
  });
  await Promise.all([
    inv("I1", sid("ravi"),  0,   "2026-12-10"),
    inv("I2", sid("meera"), 400, "2020-01-01"),          // overdue
    inv("I3", sid("baby"),  250, "2999-01-01"),          // open, not yet due
    inv("I4", sid("tiny"),  999, "2020-01-01"),          // tiny moved family: not counted
    inv("I5", sid("meera"), 500, "2020-01-01", { voided: true }),
  ]);

  const denied = await call("helper", "GET", `/api/families/${famId}/fees`);
  assert.equal(denied.status, 403);
  assert.equal(denied.data.code, "NO_FEES_ACCESS");

  const { status, data } = await call("cadmin", "GET", `/api/families/${famId}/fees`);
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.totals.outstanding, 650);
  assert.equal(data.totals.overdue, 400);
  assert.equal(data.totals.openBills, 2);
  assert.deepEqual(data.invoices.map(i => i.invoiceNumber).sort(), ["I1", "I2", "I3"]);
  const pct = Object.fromEntries(data.children.map(c => [c.studentName, c.discountPercent]));
  assert.deepEqual(pct, { ravi: 0, meera: 10, baby: 15 });
  assert.equal(data.siblingDiscount.enabled, true);

  // The list's per-family dues agree with the family's own fees view.
  assert.equal((await call("helper", "GET", "/api/families/dues")).status, 403);
  const list = await call("cadmin", "GET", "/api/families/dues");
  assert.equal(list.status, 200, JSON.stringify(list.data));
  assert.deepEqual(list.data.dues[famId], { outstanding: 650, overdue: 400 });
});

test("documents: a real file is stored privately, served only through the API, and removed with its entry", async () => {
  const PDF = Buffer.from("%PDF-1.4 rent agreement");
  const up = await call("admin", "POST", `/api/families/${famId}/documents`, PDF, {
    "X-Document-Type": "Agreement", "X-File-Name": encodeURIComponent("Rent agreement.pdf"),
  });
  assert.equal(up.status, 201, JSON.stringify(up.data));
  const doc = up.data.document;
  assert.equal(doc.hasFile, true);
  assert.equal(doc.url, "", "no link to the file exists");
  assert.equal(doc.name, "Rent agreement.pdf");
  assert.equal(files.size, 1);

  const html = await call("admin", "POST", `/api/families/${famId}/documents`, Buffer.from("<html><script>x</script>"), { "X-Document-Type": "Other" });
  assert.equal(html.status, 415);
  const noType = await call("admin", "POST", `/api/families/${famId}/documents`, PDF, { "X-Document-Type": "Nonsense" });
  assert.equal(noType.status, 400);
  assert.equal((await call("teacher", "POST", `/api/families/${famId}/documents`, PDF, { "X-Document-Type": "Other" })).status, 403);

  const dl = await call("helper", "GET", `/api/families/${famId}/documents/${doc.docId}/file`);
  assert.equal(dl.status, 200);
  assert.ok(dl.data.equals(PDF));

  // An old pasted-link entry is still listed, as a link.
  await db.collection("families").doc(famId).collection("documents").doc("legacy").set({
    docId: "legacy", name: "Drive folder", url: "https://drive.example/x", type: "other", createdAt: "2026-01-01T00:00:00Z",
  });
  const list = (await call("admin", "GET", `/api/families/${famId}/documents`)).data.documents;
  assert.equal(list.length, 2);
  assert.equal(list.find(d => d.docId === "legacy").url, "https://drive.example/x");

  assert.equal((await call("admin", "DELETE", `/api/families/${famId}/documents/${doc.docId}`)).status, 200);
  assert.equal(files.size, 0);
  assert.equal((await call("admin", "GET", `/api/families/${famId}/documents/${doc.docId}/file`)).status, 404);
});

test("the old sibling-discount editor is gone; Fee Adjustments is its one home", async () => {
  assert.equal((await call("admin", "PUT", "/api/sibling-discount-rules", { rules: [] })).status, 404);
  assert.equal((await call("admin", "GET", "/api/sibling-discount-rules")).status, 404);
});

test("deleting a family unlinks its children and removes its files", async () => {
  const created = await call("admin", "POST", "/api/families", { guardian1Name: "Temp", primaryContact: "1", studentIds: [sid("x1")] });
  const id = created.data.familyId;
  assert.equal((await student("x1")).familyId, id);
  await call("admin", "POST", `/api/families/${id}/documents`, Buffer.from("%PDF-1.4 y"), { "X-Document-Type": "Other" });
  assert.equal(files.size, 1);
  assert.equal((await call("admin", "DELETE", `/api/families/${id}`)).status, 200);
  assert.equal((await student("x1")).familyId, null);
  assert.equal(files.size, 0);
  const docs = await db.collection("families").doc(id).collection("documents").get();
  assert.equal(docs.size, 0);
});

test("eldest first also works for dates of birth written DD/MM/YYYY", async () => {
  await Promise.all([
    kid("d1", { dob: "21/12/2022" }),   // Dec 2022
    kid("d2", { dob: "08/01/2023" }),   // Jan 2023 — sorts first as text
    kid("d3", { dob: "2021-06-01" }),   // ISO, eldest
  ]);
  const created = await call("admin", "POST", "/api/families", { guardian1Name: "Mixed", primaryContact: "2", studentIds: [sid("d2"), sid("d1"), sid("d3")] });
  assert.equal(created.status, 201);
  assert.equal((await student("d3")).siblingOrder, 1);
  assert.equal((await student("d1")).siblingOrder, 2);
  assert.equal((await student("d2")).siblingOrder, 3);
});
