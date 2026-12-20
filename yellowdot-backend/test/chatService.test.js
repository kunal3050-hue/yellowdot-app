/**
 * chatService.test.js — Parent Chat · the conversation itself
 *
 * One conversation per child per school; messages come back oldest first in
 * pages; read markers are per person and written only when there is news.
 */
const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;

const svc = require("../services/chatService");

const STUDENT = { schoolId: "s1", centerId: "c1", studentId: "YD001", studentName: "Aarav", class: "Playgroup" };
const MUM     = { userId: "p1", name: "Meera", role: "parent", side: "parent" };
const TEACHER = { userId: "t1", name: "Priya", role: "teacher", side: "school" };

const tick = () => new Promise(r => setTimeout(r, 2));

test("the first message makes the conversation; later ones reuse it", async () => {
  await svc.postMessage({ text: "Hello" }, { student: STUDENT, sender: MUM });
  await tick();
  await svc.postMessage({ text: "Hi Meera" }, { student: STUDENT, sender: TEACHER });
  const threads = await svc.listThreads("s1", "t1");
  assert.equal(threads.length, 1);
  assert.equal(threads[0].id, svc.threadId("s1", "YD001"));
  assert.equal(threads[0].lastText, "Hi Meera");
  assert.equal(threads[0].lastSide, "school");
});

test("a conversation in one school is invisible from another", async () => {
  assert.deepEqual(await svc.listThreads("s2", "t1"), []);
  assert.equal(await svc.getThread("s2", "YD001", "t1"), null);
  const { messages } = await svc.listMessages("s2", "YD001");
  assert.deepEqual(messages, []);
});

test("messages come back oldest first, in pages, with older ones on request", async () => {
  const student = { ...STUDENT, studentId: "YD050" };
  const total = svc.PAGE_SIZE + 5;
  for (let i = 0; i < total; i++) {
    await svc.postMessage({ text: `m${i}` }, { student, sender: i % 2 ? TEACHER : MUM });
    await tick();
  }
  const page1 = await svc.listMessages("s1", "YD050");
  assert.equal(page1.messages.length, svc.PAGE_SIZE);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.messages.at(-1).text, `m${total - 1}`, "newest last");
  assert.equal(page1.messages[0].text, "m5");

  const page2 = await svc.listMessages("s1", "YD050", { before: page1.messages[0].createdAt });
  assert.deepEqual(page2.messages.map(m => m.text), ["m0", "m1", "m2", "m3", "m4"]);
  assert.equal(page2.hasMore, false);
});

test("unread is per person: the writer never, everyone else until they look", async () => {
  const student = { ...STUDENT, studentId: "YD077" };
  await svc.postMessage({ text: "Is the trip on Friday?" }, { student, sender: MUM });
  assert.equal((await svc.getThread("s1", "YD077", "p1")).unread, false);
  assert.equal((await svc.getThread("s1", "YD077", "t1")).unread, true);
  assert.equal((await svc.getThread("s1", "YD077", "a1")).unread, true);

  assert.equal(await svc.markRead("s1", "YD077", { userId: "t1", side: "school" }), true);
  assert.equal(await svc.markRead("s1", "YD077", { userId: "t1", side: "school" }), false, "nothing new: no write");
  const seen = await svc.getThread("s1", "YD077", "t1");
  assert.equal(seen.unread, false);
  assert.ok(seen.staffReadAt, "the parent can now see it was read");
  assert.equal((await svc.getThread("s1", "YD077", "a1")).unread, true, "the admin still has it unread");
});

test("a photo is stored apart and fetched only within its school and family", async () => {
  const { message } = await svc.postMessage({ photo: "data:image/png;base64,iVBOR" }, { student: STUDENT, sender: MUM });
  assert.equal(message.hasPhoto, true);
  assert.equal(message.text, "");
  assert.equal(await svc.getPhoto(message.id, { schoolId: "s1" }), "data:image/png;base64,iVBOR");
  assert.equal(await svc.getPhoto(message.id, { schoolId: "s1", studentIds: ["YD001"] }), "data:image/png;base64,iVBOR");
  assert.equal(await svc.getPhoto(message.id, { schoolId: "s1", studentIds: ["YD002"] }), null);
  assert.equal(await svc.getPhoto(message.id, { schoolId: "s2" }), null);
});

test("bad messages are refused with a reason", async () => {
  await assert.rejects(svc.postMessage({ text: "" }, { student: STUDENT, sender: MUM }), { code: "EMPTY" });
  await assert.rejects(svc.postMessage({ text: "x".repeat(svc.MAX_TEXT + 1) }, { student: STUDENT, sender: MUM }), { code: "TOO_LONG" });
  await assert.rejects(svc.postMessage({ text: "hi" }, { student: STUDENT, sender: { ...MUM, side: "other" } }), { code: "BAD_SIDE" });
  await assert.rejects(
    svc.postMessage({ photo: "data:image/jpeg;base64," + "A".repeat(200_001) }, { student: STUDENT, sender: MUM }),
    { code: "PHOTO_TOO_LARGE" },
  );
});
