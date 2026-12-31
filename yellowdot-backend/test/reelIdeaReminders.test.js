/**
 * reelIdeaReminders.test.js — the Monday "make a reel" nudge
 *
 * Mondays 10:00–18:00 school time only; once per school and week; only when
 * there is a fresh idea (an event/festival in the last 7 days, else 3+ of
 * this week's photos); not when the school made a reel in the last 3 days.
 * Schools are found through their active staff; consent comes from the
 * admission form, so no consent form is needed.
 */
const test   = require("node:test");
const assert = require("node:assert");
const path   = require("node:path");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch = fake.batch;

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
stub("services/privateFileStore.js", { save: async () => {}, read: async () => null, remove: async () => {} });

const reminders = require("../services/reelIdeaReminders");
const ideas = require("../services/reelSuggestionService");

// Monday 28 Dec 2026; India is UTC+5:30
const MON_1100 = new Date("2026-12-28T05:30:00Z");
const MON_0930 = new Date("2026-12-28T04:00:00Z");
const MON_1900 = new Date("2026-12-28T13:30:00Z");
const TUE_1100 = new Date("2026-12-29T05:30:00Z");

const url = (school, n) => `https://firebasestorage.googleapis.com/v0/b/b/o/journey%2Fmedia%2F${school}-${n}.jpg?alt=media`;

/** A school with one active owner, photos on the given days and, optionally, a photo form everyone agreed to. */
async function school(id, photoDays, { form = true, staff = true } = {}) {
  if (staff) await db.collection("users").doc(`${id}-owner`).set({ schoolId: id, role: "center_owner", status: "active", name: "Owner" });
  if (form) {
    await db.collection("consentForms").doc(`${id}-f`).set({
      schoolId: id, category: "photo", status: "published", publishedAt: "2026-06-01",
      questions: [{ id: "q1", type: "yes_no", label: "Photos on social media and the website" }],
    });
    for (const k of ["a", "b", "c", "d"]) {
      await db.collection("consentResponses").doc(`${id}-f__${id}${k}`).set({ formId: `${id}-f`, schoolId: id, studentId: `${id}${k}`, decision: "agreed", answers: { q1: "yes" } });
    }
  }
  let n = 0;
  for (const day of photoDays) {
    n++;
    await db.collection("journeyEntries").doc(`${id}-j${n}`).set({ schoolId: id, studentId: `${id}a`, kind: "photo", mediaUrl: url(id, n), date: day, visibility: "all_parents" });
  }
}

function recorder() {
  const calls = [];
  return { calls, reelIdeas: async args => { calls.push(args); return ["u1"]; } };
}

test.beforeEach(() => { ideas._clearCache(); reminders._clearSchoolCache(); });

test("only on Mondays, between 10:00 and 18:00 school time", async () => {
  await school("S1", ["2026-12-24", "2026-12-26", "2026-12-27"]);
  for (const when of [MON_0930, MON_1900, TUE_1100]) {
    const n = recorder();
    assert.deepEqual(await reminders.runOnce({ now: when, notify: n }), []);
    assert.equal(n.calls.length, 0);
  }
  assert.ok(reminders.isMonday("2026-12-28"));
  assert.ok(!reminders.isMonday("2026-12-29"));
});

test("this week's photos: sent once, and never twice in the same week", async () => {
  const n = recorder();
  const sent = await reminders.runOnce({ now: MON_1100, notify: n });
  const mine = n.calls.filter(c => c.schoolId === "S1");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].idea.kind, "week");
  assert.equal(mine[0].idea.items.length, 3);
  assert.ok(sent.find(s => s.schoolId === "S1"));

  const again = recorder();
  await reminders.runOnce({ now: new Date("2026-12-28T08:00:00Z"), notify: again });
  assert.equal(again.calls.filter(c => c.schoolId === "S1").length, 0, "claimed for the week");
});

test("a recent event wins over the week", async () => {
  await school("S2", ["2026-12-25", "2026-12-25", "2026-12-27"]);
  await db.collection("events").doc("S2-e").set({ id: "S2-e", schoolId: "S2", title: "Christmas Party", eventDate: "2026-12-25" });
  const n = recorder();
  await reminders.runOnce({ now: MON_1100, notify: n });
  const [call] = n.calls.filter(c => c.schoolId === "S2");
  assert.equal(call.idea.kind, "event");
  assert.equal(call.idea.title, "Christmas Party");
});

test("too few photos and no event: nothing is sent", async () => {
  await school("S3", ["2026-12-27", "2026-12-20"]);   // one this week, one older
  const n = recorder();
  await reminders.runOnce({ now: MON_1100, notify: n });
  assert.equal(n.calls.filter(c => c.schoolId === "S3").length, 0);
});

test("a school that just made a reel is left alone", async () => {
  await school("S4", ["2026-12-24", "2026-12-25", "2026-12-26"]);
  await db.collection("reels").doc("S4-r").set({ schoolId: "S4", status: "ready", createdAt: "2026-12-27T10:00:00.000Z" });
  const n = recorder();
  await reminders.runOnce({ now: MON_1100, notify: n });
  assert.equal(n.calls.filter(c => c.schoolId === "S4").length, 0);
});

test("no consent form needed: admission consent stands", async () => {
  await school("S5", ["2026-12-24", "2026-12-25", "2026-12-26"], { form: false });
  const n = recorder();
  await reminders.runOnce({ now: MON_1100, notify: n });
  const [call] = n.calls.filter(c => c.schoolId === "S5");
  assert.equal(call.idea.kind, "week");
  assert.equal(call.idea.items.length, 3);
});

test("a school with no active staff is not looked at", async () => {
  await school("S6", ["2026-12-24", "2026-12-25", "2026-12-26"], { staff: false });
  await db.collection("users").doc("S6-gone").set({ schoolId: "S6", role: "center_owner", status: "inactive" });
  await db.collection("users").doc("S6-parent").set({ schoolId: "S6", role: "parent", status: "active" });
  const n = recorder();
  await reminders.runOnce({ now: MON_1100, notify: n });
  assert.equal(n.calls.filter(c => c.schoolId === "S6").length, 0);
});

test("pickIdea: newest occasion from the last 7 days, else a week of 3+", () => {
  const items = k => Array.from({ length: k }, () => ({}));
  const list = [
    { kind: "week", items: items(5), to: "2026-12-28" },
    { kind: "event", items: items(2), to: "2026-12-10", id: "old" },
    { kind: "festival", items: items(3), to: "2026-12-25", id: "xmas" },
    { kind: "event", items: items(4), to: "2026-12-23", id: "sports" },
  ];
  assert.equal(reminders.pickIdea(list, "2026-12-28").id, "xmas");
  assert.equal(reminders.pickIdea([list[0]], "2026-12-28").kind, "week");
  assert.equal(reminders.pickIdea([{ kind: "week", items: items(2), to: "2026-12-28" }], "2026-12-28"), null);
});
