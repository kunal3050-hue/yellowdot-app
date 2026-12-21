/**
 * chatAccess.test.js — Parent Chat · who may read and write what
 *
 * Staff side: only staff holding the "parent-chat" module get in, and only
 * to children of their own school. Teachers and the admin tier both reply.
 * Parent side: a parent reads and writes their own child's conversation
 * only, never another family's.
 *
 * The real guards (blockUnknown, staffOnly, authorizeRoute) run; only
 * `authenticate` is replaced, so a test header picks the caller. The real
 * chat service runs against the in-memory Firestore fake.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const USERS = {
  admin:     { userId: "a1", role: "admin",   schoolId: "school-A", name: "Principal", permissions: ["parent-chat"] },
  teacher:   { userId: "t1", role: "teacher", schoolId: "school-A", name: "Priya",     permissions: ["parent-chat"] },
  noModule:  { userId: "t2", role: "teacher", schoolId: "school-A", name: "Ravi",      permissions: ["medication"] },
  otherSchl: { userId: "t3", role: "teacher", schoolId: "school-B", name: "Other",     permissions: ["parent-chat"] },
  parent:    { userId: "p1", role: "parent",  schoolId: "school-A", name: "Meera" },
  stranger:  { userId: "p2", role: "parent",  schoolId: "school-A", name: "Someone" },
};
const PARENTS = {
  p1: { uid: "p1", parentId: "p1", name: "Meera",   schoolId: "school-A", studentIds: ["YD001"] },
  p2: { uid: "p2", parentId: "p2", name: "Someone", schoolId: "school-A", studentIds: ["YD002"] },
};
const STUDENTS = {
  YD001: { studentId: "YD001", studentName: "Aarav", class: "Playgroup", schoolId: "school-A", centerId: "c1" },
  YD002: { studentId: "YD002", studentName: "Mira",  class: "Nursery",   schoolId: "school-A", centerId: "c1" },
  YD900: { studentId: "YD900", studentName: "Kabir", class: "Nursery",   schoolId: "school-B", centerId: "c9" },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...USERS[req.headers["x-test-user"]] }; next(); },
});
stub("services/parentProfileService.js", { getOrCreateParent: async user => PARENTS[user.userId] || null });
stub("services/studentService.js", { getOne: async id => STUDENTS[id] || null });
const pushed = [];
stub("services/notificationService.js", {
  notifyAsync: fn => fn(),
  fireForStudent: async (studentId, schoolId, p) => { pushed.push({ studentId, schoolId, ...p }); },
  TYPES: { CHAT_MESSAGE: "chat_message" },
});
const bell = [];
stub("services/staffNotificationService.js", {
  chatMessageReceived: async (m, { student }) => { bell.push({ id: m.id, studentId: student.studentId, text: m.text }); },
});

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use(require("../routes/chatRoutes"));
app.use(require("../routes/parentRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method, headers: { "content-type": "application/json", "x-test-user": who },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const PHOTO = "data:image/jpeg;base64,/9j/AAAA";
let photoMessageId;

test("a parent writes to the centre about their own child; the staff bell rings", async () => {
  const r = await call("parent", "POST", "/api/parent/chat", { studentId: "YD001", text: "Aarav has a cough today." });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.message.side, "parent");
  assert.equal(r.body.message.senderName, "Meera");
  assert.deepEqual(bell.at(-1), { id: r.body.message.id, studentId: "YD001", text: "Aarav has a cough today." });
});

test("a parent cannot read or write another family's conversation", async () => {
  assert.equal((await call("stranger", "GET", "/api/parent/chat?studentId=YD001")).status, 404);
  assert.equal((await call("stranger", "POST", "/api/parent/chat", { studentId: "YD001", text: "hi" })).status, 404);
  const own = await call("stranger", "GET", "/api/parent/chat?studentId=YD002");
  assert.equal(own.status, 200);
  assert.equal(own.body.thread, null);
  assert.deepEqual(own.body.messages, []);
});

test("staff without the module, and staff of another school, are kept out", async () => {
  assert.equal((await call("noModule", "GET", "/api/chat/threads")).status, 403);
  assert.equal((await call("parent", "GET", "/api/chat/threads")).status, 403);
  const other = await call("otherSchl", "GET", "/api/chat/threads");
  assert.equal(other.status, 200);
  assert.deepEqual(other.body.threads, []);
  assert.equal((await call("otherSchl", "GET", "/api/chat/threads/YD001")).status, 404);
  assert.equal((await call("otherSchl", "POST", "/api/chat/threads/YD001/messages", { text: "hi" })).status, 404);
});

test("the inbox shows the parent's message as unread to staff", async () => {
  const r = await call("teacher", "GET", "/api/chat/threads");
  assert.equal(r.status, 200);
  assert.equal(r.body.threads.length, 1);
  assert.equal(r.body.threads[0].studentName, "Aarav");
  assert.equal(r.body.threads[0].unread, true);
  assert.equal(r.body.threads[0].lastText, "Aarav has a cough today.");
});

test("a teacher opens and replies; the parent is pushed and sees it seen", async () => {
  const open = await call("teacher", "GET", "/api/chat/threads/YD001");
  assert.equal(open.status, 200);
  assert.equal(open.body.messages.length, 1);

  const r = await call("teacher", "POST", "/api/chat/threads/YD001/messages", { text: "Thanks, we'll keep an eye on him." });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.message.side, "school");
  assert.equal(r.body.message.senderName, "Priya");
  assert.equal(pushed.at(-1).type, "chat_message");
  assert.equal(pushed.at(-1).studentId, "YD001");

  const p = await call("parent", "GET", "/api/parent/chat?studentId=YD001");
  assert.equal(p.status, 200);
  assert.deepEqual(p.body.messages.map(m => m.side), ["parent", "school"]);
  assert.ok(p.body.thread.staffReadAt >= p.body.messages[0].createdAt, "the parent can see staff read it");
});

test("the admin tier reads and replies to the same conversation", async () => {
  const inbox = await call("admin", "GET", "/api/chat/threads");
  assert.equal(inbox.body.threads[0].unread, false, "the newest message is a colleague's, so nothing waits for the admin");
  const r = await call("admin", "POST", "/api/chat/threads/YD001/messages", { text: "Principal here, noted." });
  assert.equal(r.status, 201);
  const after = await call("admin", "GET", "/api/chat/threads");
  assert.equal(after.body.threads[0].unread, false, "your own message is never unread to you");
});

test("a colleague's reply is not unread in the staff inbox; a parent's is", async () => {
  await call("teacher", "POST", "/api/chat/threads/YD001/messages", { text: "Colleague reply." });
  const admin = await call("admin", "GET", "/api/chat/threads");
  assert.equal(admin.body.threads.find(t => t.studentId === "YD001").unread, false, "only a colleague wrote since");
  await call("parent", "POST", "/api/parent/chat", { studentId: "YD001", text: "One more thing" });
  const again = await call("admin", "GET", "/api/chat/threads");
  assert.equal(again.body.threads.find(t => t.studentId === "YD001").unread, true, "a parent is waiting");
});

test("staff can start a conversation a parent never opened", async () => {
  const r = await call("teacher", "POST", "/api/chat/threads/YD002/messages", { text: "Mira did lovely painting today!" });
  assert.equal(r.status, 201);
  const s = await call("stranger", "GET", "/api/parent/chat/summary");
  assert.equal(s.status, 200);
  assert.deepEqual(s.body.threads.map(t => [t.studentId, t.unread]), [["YD002", true]]);
  await call("stranger", "GET", "/api/parent/chat?studentId=YD002");
  const again = await call("stranger", "GET", "/api/parent/chat/summary");
  assert.equal(again.body.threads[0].unread, false);
});

test("a poll with nothing new says so without messages", async () => {
  const first = await call("parent", "GET", "/api/parent/chat?studentId=YD001");
  const poll = await call("parent", "GET", `/api/parent/chat?studentId=YD001&since=${encodeURIComponent(first.body.thread.lastMessageAt)}`);
  assert.equal(poll.body.unchanged, true);
  assert.equal(poll.body.messages, undefined);
});

test("photos: sent by a parent, seen by staff, hidden from other families and schools", async () => {
  const r = await call("parent", "POST", "/api/parent/chat", { studentId: "YD001", photo: PHOTO });
  assert.equal(r.status, 201);
  assert.equal(r.body.message.hasPhoto, true);
  photoMessageId = r.body.message.id;

  assert.equal((await call("teacher", "GET", `/api/chat/messages/${photoMessageId}/photo`)).body.photo, PHOTO);
  assert.equal((await call("parent", "GET", `/api/parent/chat/photo/${photoMessageId}`)).body.photo, PHOTO);
  assert.equal((await call("stranger", "GET", `/api/parent/chat/photo/${photoMessageId}`)).status, 404);
  assert.equal((await call("otherSchl", "GET", `/api/chat/messages/${photoMessageId}/photo`)).status, 404);

  const inbox = await call("teacher", "GET", "/api/chat/threads");
  assert.equal(inbox.body.threads.find(t => t.studentId === "YD001").lastText, "📷 Photo");
});

test("empty, oversized and non-image messages are refused", async () => {
  assert.equal((await call("parent", "POST", "/api/parent/chat", { studentId: "YD001", text: "   " })).status, 400);
  assert.equal((await call("parent", "POST", "/api/parent/chat", { studentId: "YD001", text: "x".repeat(2001) })).status, 400);
  assert.equal((await call("parent", "POST", "/api/parent/chat", { studentId: "YD001", photo: "javascript:alert(1)" })).status, 400);
  const huge = "data:image/jpeg;base64," + "A".repeat(200_001);
  assert.equal((await call("teacher", "POST", "/api/chat/threads/YD001/messages", { photo: huge })).status, 413);
});
