/**
 * Staff live view: a renewal continues the same viewing session, and the
 * viewing log only ever shows the caller's own school.
 */
const test   = require("node:test");
const assert = require("node:assert");

const stub = (path, exports) => {
  const p = require.resolve(path);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
};

const written = [];
let logDocs = [];
const query = { orderBy: () => query, where: () => query, limit: () => query,
  get: async () => ({ docs: logDocs.map((d, i) => ({ id: `log-${i}`, data: () => d })) }),
  doc: () => ({ set: async d => { written.push(d); } }) };
stub("../firebaseAdmin", { db: { collection: () => query }, auth: {} });

const CAMS = {
  "CAM-1": { cameraId: "CAM-1", cameraName: "Cam 1", mediaMtxPath: "cam/CAM-1", classroom: "Nursery", classrooms: ["Nursery"], centerId: "c1", schoolId: "A" },
  "CAM-2": { cameraId: "CAM-2", cameraName: "Cam 2", mediaMtxPath: "cam/CAM-2", classroom: "LKG", classrooms: ["LKG"], centerId: "c1", schoolId: "A" },
};
stub("../services/cctvService", {
  getOne: async id => CAMS[id] || null,
  getAll: async ({ schoolId }) => Object.values(CAMS).filter(c => c.schoolId === schoolId),
});

// What a parent's own checks need: a child in class, inside viewing hours.
const CHILD = { studentId: "S1", class: "Nursery", centerId: "c1", schoolId: "A" };
stub("../services/studentService", { getOne: async () => CHILD });
stub("../services/securityService", { getChildStatus: async () => ({ status: "PRESENT" }) });
stub("../services/cctvParentSettingsService", { isParentViewingOpen: async () => ({ open: true }) });

const session = require("../services/streamSessionService");
const { liveToken, getAuditLogs, parentLiveToken, parentCameras } = require("../controllers/cctvController");

const OWNER = { userId: "u1", role: "super_admin", schoolId: "A", centerId: "c1" };
const mockRes = () => ({ _status: 200, status(c) { this._status = c; return this; }, json(b) { this.body = b; return this; } });

async function open(id, { user = OWNER, renewToken } = {}) {
  process.env.CCTV_STREAM_ENGINE_URL = "https://stream.example.com";
  written.length = 0;
  const res = mockRes();
  await liveToken({ user, params: { id }, body: { renewToken }, ip: "1.2.3.4" }, res);
  return res;
}
const started = () => written.filter(w => w.event === "LIVE_VIEW_STARTED");

test("opening a camera logs one view, with the school on it", async () => {
  const res = await open("CAM-1");
  assert.equal(res._status, 200);
  assert.equal(started().length, 1);
  assert.equal(started()[0].schoolId, "A");
});

test("a renewal keeps the session and writes no second log entry", async () => {
  const first = await open("CAM-1");
  const next = await open("CAM-1", { renewToken: first.body.token });
  assert.equal(next.body.sessionId, first.body.sessionId);
  assert.equal(started().length, 0);
  assert.equal(session.verifyToken(next.body.token, "cam/CAM-1", Date.now()).valid, true);
});

test("another person's token, another camera's token, or a forged one is logged as a new view", async () => {
  const first = await open("CAM-1");
  const other = await open("CAM-1", { user: { ...OWNER, userId: "u2" }, renewToken: first.body.token });
  assert.notEqual(other.body.sessionId, first.body.sessionId);
  assert.equal(started().length, 1);
  await open("CAM-2", { renewToken: first.body.token });
  assert.equal(started().length, 1);
  await open("CAM-1", { renewToken: `${first.body.token}x` });
  assert.equal(started().length, 1);
});

test("a renewal does not get past the access check", async () => {
  const first = await open("CAM-1");
  const res = await open("CAM-1", { user: { ...OWNER, schoolId: "B" }, renewToken: first.body.token });
  assert.equal(res._status, 403);
});

test("an expired token renews for ten minutes, but never plays", async () => {
  const then = Date.now() - 5 * 60_000;
  const { token, sessionId } = session.issueToken({ subjectId: "u1", kind: "staff", cameraId: "CAM-1", mediaMtxPath: "cam/CAM-1" }, then);
  assert.equal(session.verifyToken(token, "cam/CAM-1", Date.now()).reason, "expired");
  assert.equal(session.renewableSession(token, { subjectId: "u1", cameraId: "CAM-1" }, Date.now()), sessionId);
  assert.equal(session.renewableSession(token, { subjectId: "u1", cameraId: "CAM-1" }, Date.now() + 10 * 60_000), null);
});

test("the viewing log leaves out other schools, old entries included", async () => {
  logDocs = [
    { event: "LIVE_VIEW_STARTED", userName: "own",       schoolId: "A", cameraId: "CAM-1", ts: "2026-12-30T05:00:00.000Z" },
    { event: "LIVE_VIEW_STARTED", userName: "other",     schoolId: "B", cameraId: "CAM-9", ts: "2026-12-30T05:00:00.000Z" },
    { event: "LIVE_VIEW_STARTED", userName: "own-old",   cameraId: "CAM-2", ts: "2026-12-30T05:00:00.000Z" },
    { event: "LIVE_VIEW_STARTED", userName: "other-old", cameraId: "CAM-9", ts: "2026-12-30T05:00:00.000Z" },
  ];
  const res = mockRes();
  await getAuditLogs({ user: OWNER, query: {} }, res);
  assert.deepEqual(res.body.logs.map(l => l.userName), ["own", "own-old"]);
});

// ── The off switch ──────────────────────────────────────────────────────────
const PARENT = { userId: "p1", role: "parent", schoolId: "A", student: { studentId: "S1" } };
async function parentOpen(body = {}) {
  process.env.CCTV_STREAM_ENGINE_URL = "https://stream.example.com";
  written.length = 0;
  const res = mockRes();
  await parentLiveToken({ user: PARENT, body, ip: "1.2.3.4" }, res);
  return res;
}
async function withOff(id, run) {
  CAMS[id].status = "Inactive";
  try { await run(); } finally { delete CAMS[id].status; }
}

test("a parent can watch a camera that is on, and not once it is switched off", async () => {
  assert.equal((await parentOpen({ cameraId: "CAM-1" }))._status, 200);
  await withOff("CAM-1", async () => {
    const res = await parentOpen({ cameraId: "CAM-1" });
    assert.equal(res._status, 403);
    assert.equal(res.body.reason, "camera-off");
    assert.equal(res.body.token, undefined);
    assert.equal(written[0].reason, "camera-off");
  });
});

test("switching a camera off also ends a staff view at its next renewal", async () => {
  const first = await open("CAM-1");
  await withOff("CAM-1", async () => {
    const res = await open("CAM-1", { renewToken: first.body.token });
    assert.equal(res._status, 403);
    assert.equal(res.body.reason, "camera-off");
  });
});

test("a parent is given the working camera when another on the same class is off", async () => {
  CAMS["CAM-3"] = { ...CAMS["CAM-1"], cameraId: "CAM-3", mediaMtxPath: "cam/CAM-3" };
  try {
    await withOff("CAM-1", async () => {
      assert.equal((await parentOpen()).body.cameraId, "CAM-3");
      const res = mockRes();
      await parentCameras({ user: PARENT }, res);
      assert.deepEqual(res.body.cameras.map(c => c.cameraId), ["CAM-3", "CAM-1"]);
    });
  } finally { delete CAMS["CAM-3"]; }
});
