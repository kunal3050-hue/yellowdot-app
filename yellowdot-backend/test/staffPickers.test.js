/**
 * Staff picker regressions (2026-12-15):
 *  - GET /api/ptm/teachers called a non-existent userSvc.listUsers (always 500),
 *    so the PTM form could not list any teachers
 *  - POST /api/milestones read the child's name from `name`, but student
 *    records store `studentName`, so milestones were saved with a blank name
 *
 * The REAL userService and milestoneService run here, over an in-memory
 * Firestore stand-in, so the school / role / status filters are exercised
 * rather than assumed. Auth and notifications are stubbed through the require
 * cache: no emulator, no network beyond a loopback listener.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const DATA = {
  users: {
    t1: { name: "Priya Teacher",  role: "teacher",   schoolId: "school-A", status: "active", email: "p@x.test", phone: "999" },
    t2: { name: "Asha Teacher",   role: "teacher",   schoolId: "school-A", status: "active" },
    t3: { name: "Left Teacher",   role: "teacher",   schoolId: "school-A", status: "inactive" },
    t4: { name: "Other School",   role: "teacher",   schoolId: "school-B", status: "active" },
    r1: { name: "Front Desk",     role: "reception", schoolId: "school-A", status: "active" },
    p1: { name: "Parent Person",  role: "parent",    schoolId: "school-A", status: "active" },
  },
  students: {
    YD001: { studentId: "YD001", studentName: "Aarav Shah", schoolId: "school-A", centerId: "c1" },
  },
  journeyEntries: {},
};

const snapOf = (id, d) => ({ id, exists: !!d, data: () => d });
function collection(name) {
  const rows = DATA[name] || (DATA[name] = {});
  const query = filters => ({
    where: (field, _op, value) => query([...filters, [field, value]]),
    get: async () => {
      const docs = Object.entries(rows)
        .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
        .map(([id, d]) => snapOf(id, d));
      return { docs, empty: docs.length === 0 };
    },
  });
  return {
    ...query([]),
    doc: id => ({ get: async () => snapOf(id, rows[id]) }),
    add: async d => { const id = `new-${Object.keys(rows).length + 1}`; rows[id] = d; return { id }; },
  };
}

stub("firebaseAdmin.js", { db: { collection }, auth: {}, admin: {} });
stub("middleware/authMiddleware.js", {
  authenticate:    (req, _res, next) => { req.user = { userId: "t1", role: "teacher", schoolId: "school-A" }; next(); },
  blockUnknown:    (_req, _res, next) => next(),
  staffOnly:       (_req, _res, next) => next(),
  requireOwnChild: (_req, _res, next) => next(),
});
stub("services/notificationService.js", { notifyAsync: () => {}, fireForStudent: async () => {}, TYPES: {} });

const app = express();
app.use(express.json());
app.use(require("../routes/ptmRoutes"));
app.use(require("../routes/journeyRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

const call = (method, url, body) => fetch(base + url, {
  method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body),
}).then(async r => ({ status: r.status, body: await r.json() }));

test("PTM teachers: only this school's active teachers, with no contact details", async () => {
  const r = await call("GET", "/api/ptm/teachers");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.teachers, [
    { userId: "t2", name: "Asha Teacher" },
    { userId: "t1", name: "Priya Teacher" },
  ]);
});

test("milestone is saved with the child's name from the student record", async () => {
  const r = await call("POST", "/api/milestones", {
    studentId: "YD001", milestoneId: "first_friend", milestoneTitle: "First Friend", date: "2026-12-15",
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.entry.studentId, "YD001");
  assert.equal(r.body.entry.studentName, "Aarav Shah");
});
