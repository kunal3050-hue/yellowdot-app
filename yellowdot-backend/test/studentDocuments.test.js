/**
 * studentDocuments.test.js — who can reach a child's papers, and that the
 * papers really are stored
 *
 * Real routes over HTTP against the Firestore emulator, in a school of its
 * own. Only sign-in and the file bucket are stand-ins.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const express = require("express");
const { db }  = require("../firebaseAdmin");

const S = `sd-${Date.now()}`;
const OTHER = `${S}-other`;
const KID = `${S}-kid`, SIBLING = `${S}-kid2`, FOREIGN = `${S}-kid3`;

const files = new Map();
let bucketDown = false;
const store = require("../services/privateFileStore");
store.save   = async (path, buffer) => { files.set(path, buffer); };
store.read   = async path => files.get(path);
store.remove = async path => { if (bucketDown) throw new Error("bucket down"); files.delete(path); };

const { SYSTEM_ROLES } = require("../services/roleService");
const matrix = role => SYSTEM_ROLES.find(r => r.roleId === role)?.permissions || {};
const staff  = (role, over = {}) => ({ userId: `${S}-${role}`, name: role, role, schoolId: S, roleMatrix: matrix(role), ...over });
const USERS = {
  admin:     staff("admin"),
  owner:     staff("center_owner"),
  teacher:   staff("teacher"),
  reception: staff("reception"),
  outsider:  staff("admin", { schoolId: OTHER }),
  // The roles screen saves "upload" for what built-in roles call "create".
  clerk:     staff("reception", { roleMatrix: { documents: { view: true, upload: true, delete: false } } }),
  revoked:   staff("accountant", { roleMatrix: { documents: { view: true, upload: false, create: true } } }),
  mum:       { userId: `${S}-mum`, name: "Mum", email: `mum-${S}@example.com`, role: "parent", schoolId: S },
};
const mw = require("../middleware/authMiddleware");
mw.authenticate = (req, res, next) => {
  req.user = USERS[req.get("x-test-user")];
  return req.user ? next() : res.status(401).json({ error: "Authentication required." });
};
const svc = require("../services/studentDocumentService");

const PDF  = Buffer.from("%PDF-1.4 birth certificate");
const HTML = Buffer.from("<html><script>alert(1)</script></html>");

let base, server;
test.before(async () => {
  const kid = (id, schoolId, motherEmail = "") => db.collection("students").doc(id).set({ studentId: id, schoolId, studentName: "Diya", motherEmail });
  await Promise.all([kid(KID, S, USERS.mum.email), kid(SIBLING, S), kid(FOREIGN, OTHER)]);
  await db.collection("users").doc(USERS.owner.userId).set({ schoolId: S, role: "super_admin", status: "active" });
  const app = express();
  app.use(express.json());
  app.use(require("../routes/studentDocumentRoutes"));
  await new Promise(r => { server = app.listen(0, "127.0.0.1", r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function call(user, method, path, { body, type, name, json } = {}) {
  const headers = { "x-test-user": user };
  if (type) headers["X-Document-Type"] = encodeURIComponent(type);
  if (name) headers["X-File-Name"] = encodeURIComponent(name);
  if (json) { headers["Content-Type"] = "application/json"; body = JSON.stringify(json); }
  else if (body) headers["Content-Type"] = "application/octet-stream";
  return fetch(base + path, { method, headers, body });
}
const docs = (kid = KID) => `/api/students/${kid}/documents`;
const mine = (kid = KID) => `/api/parent/child/${kid}/documents`;
const put  = async (user, over = {}, path = docs()) => {
  const res = await call(user, "POST", path, { body: PDF, type: "Birth Certificate", name: "birth.pdf", ...over });
  return { status: res.status, ...(await res.json()) };
};

test("a document added by one person opens, unchanged, for another", async () => {
  const { status, document } = await put("admin", { name: "जन्म प्रमाणपत्र.pdf" });
  assert.equal(status, 201);

  const listed = await (await call("teacher", "GET", docs())).json();
  assert.equal(listed.documents[0].id, document.id);
  assert.equal(listed.documents[0].path, undefined, "the storage path stays on the server");
  assert.deepEqual(listed.missing, ["Address Proof", "Vaccination Card"]);

  const file = await call("teacher", "GET", `${docs()}/${document.id}/file`);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PDF);
  assert.equal(file.headers.get("content-type"), "application/pdf");
  assert.match(file.headers.get("content-disposition"), /^attachment/);
  assert.match(decodeURIComponent(file.headers.get("content-disposition")), /जन्म प्रमाणपत्र\.pdf/);
  assert.equal(file.headers.get("cache-control"), "private, no-store");
});

test("roles do only what Roles & Permissions says", async () => {
  const { document } = await put("admin");
  const can = async u => (await (await call(u, "GET", docs())).json()).can;
  assert.deepEqual(await can("admin"),   { view: true, upload: true,  remove: true });
  assert.deepEqual(await can("owner"),   { view: true, upload: true,  remove: true });
  assert.deepEqual(await can("teacher"), { view: true, upload: false, remove: false });
  assert.deepEqual(await can("clerk"),   { view: true, upload: true,  remove: false });
  assert.deepEqual(await can("revoked"), { view: true, upload: false, remove: false });

  assert.equal((await call("reception", "GET", docs())).status, 403);
  assert.equal((await call("reception", "GET", `${docs()}/${document.id}/file`)).status, 403);
  assert.equal((await put("teacher")).status, 403);
  assert.equal((await call("teacher", "PATCH", `${docs()}/${document.id}`, { json: { sharedWithParents: true } })).status, 403);
  assert.equal((await call("clerk", "DELETE", `${docs()}/${document.id}`)).status, 403);
  assert.equal((await call("nobody", "GET", docs())).status, 401);
});

test("another school, or another child's address, finds nothing", async () => {
  const { document } = await put("admin");
  for (const [user, path] of [["outsider", docs()], ["outsider", docs(FOREIGN)], ["admin", docs(FOREIGN)], ["admin", docs(SIBLING)]]) {
    assert.equal((await call(user, "GET", `${path}/${document.id}/file`)).status, 404, `${user} ${path}`);
    assert.equal((await call(user, "DELETE", `${path}/${document.id}`)).status, 404, `${user} ${path}`);
  }
  assert.equal((await call("outsider", "GET", docs())).status, 404);
});

test("a parent sees only their own child's shared documents", async () => {
  const { document } = await put("admin", { type: "Medical Record" });
  const ids = async () => (await (await call("mum", "GET", mine())).json()).documents.map(d => d.id);
  assert.ok(!(await ids()).includes(document.id));
  assert.equal((await call("mum", "GET", `${mine()}/${document.id}/file`)).status, 404);

  await call("admin", "PATCH", `${docs()}/${document.id}`, { json: { sharedWithParents: true } });
  assert.ok((await ids()).includes(document.id));
  assert.equal((await call("mum", "GET", `${mine()}/${document.id}/file`)).status, 200);

  assert.equal((await call("mum", "GET", mine(SIBLING))).status, 404);
  assert.equal((await call("mum", "GET", docs())).status, 403, "the staff address is closed to parents");
  assert.equal((await call("admin", "GET", mine())).status, 403);
});

test("a parent who is unlinked loses access at once", async () => {
  assert.equal((await call("mum", "GET", mine())).status, 200);
  await db.collection("students").doc(KID).update({ motherEmail: "" });
  assert.notEqual((await call("mum", "GET", mine())).status, 200);
  await db.collection("students").doc(KID).update({ motherEmail: USERS.mum.email });
});

test("a parent's upload is kept, marked as theirs, and the office is told", async () => {
  const { status, document } = await put("mum", { type: "Address Proof" }, mine());
  assert.equal(status, 201);
  assert.equal(document.fromParent, true);
  assert.equal((await call("teacher", "GET", `${docs()}/${document.id}/file`)).status, 200);

  const inbox = () => require("../services/staffNotificationService").list({ schoolId: S, userId: USERS.owner.userId });
  for (let i = 0; i < 40 && !(await inbox()).length; i++) await new Promise(r => setTimeout(r, 50));
  const [alert] = await inbox();
  assert.equal(alert.title, "Address Proof received for Diya");
  assert.match(alert.deepLink, /tab=documents$/);
});

test("a file is judged by its contents, not its name", async () => {
  assert.equal((await put("admin", { body: HTML, name: "birth.pdf" })).status, 415);
  const { document } = await put("admin", { name: "..\\..\\evil/<b>.html" });
  assert.equal(document.contentType, "application/pdf");
  assert.match(document.fileName, /^[^<>/\\]+\.pdf$/);
  assert.equal((await put("admin", { type: "Nonsense" })).status, 400);
  assert.equal((await put("admin", { body: undefined })).status, 400);
});

test("over 10 MB is refused with a reason", async () => {
  const r = await put("admin", { body: Buffer.concat([PDF, Buffer.alloc(svc.MAX_BYTES)]) });
  assert.equal(r.status, 413);
  assert.match(r.error, /10 MB/);
});

test("removing takes the file too, and a failed removal can be retried", async () => {
  const { document } = await put("admin");
  const stored = () => [...files.keys()].some(k => k.includes(document.id));
  assert.ok(stored());
  bucketDown = true;
  assert.equal((await call("admin", "DELETE", `${docs()}/${document.id}`)).status, 500);
  bucketDown = false;
  assert.equal((await call("admin", "GET", `${docs()}/${document.id}/file`)).status, 200);
  assert.equal((await call("admin", "DELETE", `${docs()}/${document.id}`)).status, 200);
  assert.ok(!stored());
  assert.equal((await call("admin", "GET", `${docs()}/${document.id}/file`)).status, 404);
});

test("deleting a child removes their papers and nobody else's", async () => {
  await put("admin", {}, docs(SIBLING));
  const before = (await svc.list({ schoolId: S, studentId: KID })).documents.length;
  assert.ok(before > 0);
  await svc.removeAllFor({ schoolId: S, studentId: SIBLING });
  assert.equal((await svc.list({ schoolId: S, studentId: SIBLING })).documents.length, 0);
  assert.ok(![...files.keys()].some(k => k.includes(SIBLING)));
  assert.equal((await svc.list({ schoolId: S, studentId: KID })).documents.length, before);
});
