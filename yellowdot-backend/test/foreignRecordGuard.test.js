/** A request that names another school's child or employee is "not found". Runs against the emulator. */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const { foreignRecordGuard, recordsNamed } = require("../middleware/foreignRecordGuard");

const RUN = `frg-${Date.now()}`, A = `${RUN}-a`, B = `${RUN}-b`;
const kidA = `${RUN}-kid-a`, kidB = `${RUN}-kid-b`, staffB = `${RUN}-staff-b`;

test.before(() => Promise.all([
  db.doc(`students/${kidA}`).set({ schoolId: A }), db.doc(`students/${kidB}`).set({ schoolId: B }), db.doc(`staff/${staffB}`).set({ schoolId: B }),
]));

async function ask({ method = "POST", path = "/api/x", body, user = {} }) {
  let passed = false, code = 200;
  const res = { status(c) { code = c; return this; }, json() { return this; } };
  await foreignRecordGuard({ method, path, baseUrl: "", body, user: { schoolId: A, role: "admin", userId: "u", ...user } }, res, e => { if (e) throw e; passed = true; });
  return passed ? "passed" : code;
}

test("own, unknown and absent ids pass", async () => {
  assert.equal(await ask({ body: { studentId: kidA } }), "passed");
  assert.equal(await ask({ body: { studentId: "nobody" } }), "passed");
  assert.equal(await ask({ body: { name: "x" } }), "passed");
  assert.equal(await ask({ body: undefined }), "passed");
});

test("another school's child or employee is refused wherever it is named", async () => {
  for (const body of [{ studentId: kidB }, { studentIds: [kidA, kidB] }, { rows: [{ childId: kidB }] }, { staffId: staffB }, { a: { b: { teacherId: staffB } } }]) {
    assert.equal(await ask({ body }), 404, JSON.stringify(body));
  }
  assert.equal(await ask({ method: "PUT", path: `/api/staff-salary/${staffB}`, body: {} }), 404);
});

test("reading is not its job, nor are accounts without a school", async () => {
  assert.equal(await ask({ method: "GET", body: { studentId: kidB } }), "passed");
  assert.equal(await ask({ body: { studentId: kidB }, user: { schoolId: "" } }), "passed");
});

test("odd ids are ignored, not looked up", () => {
  assert.deepEqual(recordsNamed({ studentId: "a/b", staffId: 5, studentIds: ["", null, ".."] }, "/api/x/%E0%A4%A"), []);
});

test("every sign-in runs it", () => {
  assert.match(require("fs").readFileSync(require.resolve("../middleware/authMiddleware"), "utf8"), /return foreignRecordGuard\(req, res,/);
});
