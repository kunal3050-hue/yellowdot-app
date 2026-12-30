/**
 * Incident routes — regression coverage for the 2026-12-14 module fixes:
 *  - GET /api/incidents/staff called a non-existent userSvc.listUsers (always 500)
 *  - POST accepted any studentId (incl. another school's) and never stored
 *    studentName/classId, which the parent app and Care tasks read
 *  - PUT silently dropped a changed studentId
 *
 * Services and auth are stubbed through the require cache, so this needs no
 * emulator and no network beyond a loopback listener.
 */
const test   = require("node:test");
const assert = require("node:assert");
const path   = require("node:path");
const express = require("express");

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const STUDENTS = {
  YD001: { studentId: "YD001", studentName: "Aarav Shah", class: "Playgroup", schoolId: "school-A" },
  YD002: { studentId: "YD002", studentName: "Mira Rao",   class: "Nursery",   schoolId: "school-A" },
  YD999: { studentId: "YD999", studentName: "Other Kid",  class: "Nursery",   schoolId: "school-B" },
};
const store = {};

stub("middleware/authMiddleware.js", {
  authenticate: (req, _res, next) => { req.user = { userId: "u1", role: "admin", schoolId: "school-A" }; next(); },
  blockUnknown: (_req, _res, next) => next(),
  staffOnly:    (_req, _res, next) => next(),
});
stub("services/userService.js", {
  getAll: async () => [
    { userId: "u1", name: "Priya Teacher", role: "teacher", email: "p@x.test", phone: "999", status: "active" },
    { userId: "u2", name: "Parent Person", role: "parent",  email: "q@x.test", status: "active" },
  ],
});
stub("services/studentService.js", { getOne: async id => STUDENTS[id] || null });
stub("services/notificationService.js", {
  notifyAsync: () => {}, fireForStudent: async () => {},
  TYPES: { CRITICAL_INCIDENT: "c", INCIDENT_REPORTED: "r", INCIDENT_UPDATED: "u" },
});
stub("services/incidentService.js", {
  createIncident: async (data, { schoolId }) => {
    const inc = { id: "INC-1", schoolId, status: "open", ...data };
    store[inc.id] = inc; return inc;
  },
  getIncident: async id => store[id] || null,
  getIncidents: async () => Object.values(store),
  getAcknowledgement: async () => ({ acknowledgedAt: "2026-12-14T10:00:00.000Z", acknowledgementNotes: "Thank you" }),
  getAuditLog: async () => [
    { id: "L1", action: "created",      changedBy: "u1", timestamp: "2026-12-14T09:00:00.000Z" },
    { id: "L2", action: "acknowledged", changedBy: "u2", timestamp: "2026-12-14T10:00:00.000Z" },
  ],
  updateIncident: async (id, data) => { store[id] = { ...store[id], ...data }; return store[id]; },
});

const app = express();
app.use(express.json());
app.use(require("../routes/incidentRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

const call = (method, url, body) => fetch(base + url, {
  method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body),
}).then(async r => ({ status: r.status, body: await r.json() }));

const VALID = {
  studentId: "YD001", incidentType: "Minor Fall", severity: "low", incidentDate: "2026-12-14",
  location: "Playground", description: "d", actionTaken: "a", notifyParent: false,
};

test("staff list returns staff only, with no contact details", async () => {
  const r = await call("GET", "/api/incidents/staff");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.staff, [{ userId: "u1", name: "Priya Teacher", role: "teacher" }]);
});

test("create stores the child's name and class", async () => {
  const r = await call("POST", "/api/incidents", VALID);
  assert.equal(r.status, 201);
  assert.equal(r.body.incident.studentName, "Aarav Shah");
  assert.equal(r.body.incident.classId, "Playgroup");
});

test("create rejects another school's student", async () => {
  const r = await call("POST", "/api/incidents", { ...VALID, studentId: "YD999" });
  assert.equal(r.status, 400);
});

test("create rejects an invalid severity", async () => {
  const r = await call("POST", "/api/incidents", { ...VALID, severity: "extreme" });
  assert.equal(r.status, 400);
});

test("update can re-assign the child, keeping name/class in step", async () => {
  const r = await call("PUT", "/api/incidents/INC-1", { studentId: "YD002" });
  assert.equal(r.status, 200);
  assert.equal(r.body.incident.studentId, "YD002");
  assert.equal(r.body.incident.studentName, "Mira Rao");
  assert.equal(r.body.incident.classId, "Nursery");
});

test("update cannot re-assign to another school's child", async () => {
  const r = await call("PUT", "/api/incidents/INC-1", { studentId: "YD999" });
  assert.equal(r.status, 400);
  assert.equal(store["INC-1"].studentId, "YD002");
});

test("the list and a single report carry the parent's note", async () => {
  const list = await call("GET", "/api/incidents");
  assert.equal(list.status, 200);
  assert.equal(list.body.incidents[0].acknowledged, true);
  assert.equal(list.body.incidents[0].acknowledgementNotes, "Thank you");
  const one = await call("GET", "/api/incidents/INC-1");
  assert.equal(one.body.incident.acknowledgementNotes, "Thank you");
});

test("the history names staff, and never the parent", async () => {
  const r = await call("GET", "/api/incidents/INC-1/audit");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.logs.map(l => l.changedByName), ["Priya Teacher", ""]);
});
