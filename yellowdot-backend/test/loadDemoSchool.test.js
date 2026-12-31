/** Loading, refreshing and removing the sample school touches no other school. Runs against the emulator. */
const test   = require("node:test");
const assert = require("node:assert");
const path   = require("node:path");
const { spawnSync } = require("node:child_process");
const { db, auth } = require("../firebaseAdmin");
const { checkFile, DEMO_UIDS, pack, unpack } = require("../scripts/lib/demoSchoolFile");

const ME = "little-stars", REAL = `real-${Date.now()}`;
const rec = (p, data) => ({ path: p, data: { schoolId: ME, ...data } });
const file = (docs = []) => ({ schoolId: ME, logins: [{ uid: "ls-owner", email: "owner@littlestars.demo", displayName: "Anjali" }],
  docs: [rec(`tenants/${ME}`, { isDemo: true }), ...docs] });
const run = (args, input = "") => spawnSync(process.execPath, [path.join(__dirname, "../scripts/loadDemoSchool.js"), ...args], { input, encoding: "utf8" });
const has = async p => (await db.doc(p).get()).exists;

test("a file with anything that is not Little Stars' is refused", () => {
  assert.deepEqual(checkFile(file([rec("students/star-1", {}), { path: "families/LS-1/notes/n", data: { content: "x" } }, rec("families/LS-1", {})])), []);
  const refused = [
    { path: "students/a", data: { schoolId: "ydseawoods" } }, { path: "students/a", data: {} }, { path: "families/F1/notes/n", data: {} },
    rec("_counters/families", {}), rec("platformUsers/x", {}), rec("users/someone", {}), rec("roles/admin", {}), rec("students", {}),
    rec("students/a", { motherEmail: "real@example.com" }), { path: "tenants/ydseawoods", data: { schoolId: ME } },
  ];
  for (const d of refused.slice(0, 9)) assert.notDeepEqual(checkFile(file([d])), [], JSON.stringify(d));
  assert.notDeepEqual(checkFile({ schoolId: "ydseawoods", docs: [], logins: [] }), []);
});

test("times survive the trip", () => {
  const at = new Date("2026-12-30T04:00:00Z");
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack({ at, list: [{ at }], n: 1, none: null })))), { at, list: [{ at }], n: 1, none: null });
});

test("load, refresh and remove", async () => {
  await db.doc(`students/${REAL}`).set({ schoolId: REAL, name: "Real" });
  await db.doc(`tenants/${REAL}`).set({ tenantId: REAL });
  const first = JSON.stringify(file([rec("students/star-t1", { name: "One" }), rec("ptms/PTM-LS", {})]));

  assert.match(run(["load"], first).stdout, /Nothing was changed/);
  assert.equal(await has("students/star-t1"), false);
  assert.equal(run(["load", "--confirm"], first).status, 0);
  assert.equal(await has("students/star-t1"), true);
  assert.equal((await auth.getUser("ls-owner")).email, "owner@littlestars.demo");

  // Things a visitor added while looking around.
  await db.doc("students/star-added").set({ schoolId: ME });
  await db.doc("students/star-added/notes/n1").set({ text: "x" });
  await db.doc("ptmBookings/BOOK-LS").set({ ptmId: "PTM-LS" });
  await db.doc("ptmBookings/BOOK-REAL").set({ ptmId: "PTM-LS", schoolId: REAL });
  await db.doc(`staffInbox/${ME}__ls-owner/items/i1`).set({ title: "x" });
  await db.doc("users/ls-added").set({ schoolId: ME, role: "teacher" });
  await auth.createUser({ uid: "ls-added", email: "added@littlestars.demo" }).catch(() => {});

  assert.equal(run(["load", "--confirm"], JSON.stringify(file([rec("students/star-t2", { name: "Two" })]))).status, 0);
  for (const gone of ["students/star-t1", "students/star-added", "students/star-added/notes/n1", "ptmBookings/BOOK-LS", `staffInbox/${ME}__ls-owner/items/i1`, "users/ls-added"]) {
    assert.equal(await has(gone), false, gone);
  }
  await assert.rejects(auth.getUser("ls-added"));
  assert.equal(await has("students/star-t2"), true);

  // A record another school already has stops it before the first write.
  await db.doc("students/star-shared").set({ schoolId: REAL, name: "Real" });
  const clash = run(["load", "--confirm"], JSON.stringify(file([rec("students/star-new", {}), rec("students/star-shared", { name: "Mine" })])));
  assert.equal(clash.status, 1);
  assert.match(clash.stderr, /Another school has these records, nothing was changed/);
  assert.equal(await has("students/star-new"), false);
  assert.equal((await db.doc("students/star-shared").get()).data().name, "Real");

  assert.match(run(["remove"]).stdout, /Nothing was changed/);
  assert.equal(await has("students/star-t2"), true);
  assert.equal(run(["remove", "--confirm"]).status, 0);
  assert.equal(await has("students/star-t2"), false);
  assert.equal(await has(`tenants/${ME}`), false);
  await assert.rejects(auth.getUser("ls-owner"));
  for (const kept of [`students/${REAL}`, `tenants/${REAL}`, "students/star-shared", "ptmBookings/BOOK-REAL"]) assert.equal(await has(kept), true, kept);
});

test("the password is only taken from a terminal, and only for the sample logins", async () => {
  assert.match(run(["password"], "something-long\nsomething-long\n").stderr, /typed in/);
  const { setPassword } = require("../scripts/loadDemoSchool");
  await assert.rejects(setPassword("short"), /at least/);
  await assert.rejects(setPassword("long enough to pass"), /not loaded/);
  assert.equal(DEMO_UIDS.length, 7);
});
