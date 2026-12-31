/**
 * cctvSetupDeveloperOnly.test.js — only the developer role sets cameras up
 *
 * The real routes and guards run; only `authenticate` is replaced, so a test
 * header picks the role, and the controller answers 200 for whatever reaches it.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
stub("middleware/authMiddleware.js", {
  ...require("../middleware/authMiddleware"),
  authenticate: (req, _res, next) => { req.user = { userId: "u1", schoolId: "S1", role: req.headers["x-role"], permissions: ["*"] }; next(); },
});
const reached = (_req, res) => res.json({ success: true });
stub("controllers/cctvController.js", Object.fromEntries(
  Object.keys(require("../controllers/cctvController")).map(k => [k, reached])));

const app = express();
app.use(express.json());
app.use(require("../routes/cctvRoutes"));
const server = app.listen(0, "127.0.0.1");
test.after(() => server.close());

async function status(role, method, url) {
  const r = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { "x-role": role } });
  return r.status;
}

const SETUP = [
  ["POST", "/api/cctv/cameras"], ["PUT", "/api/cctv/cameras/C1"],
  ["DELETE", "/api/cctv/cameras/C1"], ["PUT", "/api/cctv/parent/settings"],
];
const OTHERS = ["super_admin", "admin", "center_owner", "center_admin", "teacher", "reception"];

test("the developer may add, edit and delete cameras and change parent viewing", async () => {
  for (const [m, u] of SETUP) assert.equal(await status("developer", m, u), 200, `${m} ${u}`);
});

test("every other role is refused, super admin included", async () => {
  for (const role of OTHERS) {
    for (const [m, u] of SETUP) assert.equal(await status(role, m, u), 403, `${role} ${m} ${u}`);
  }
});

test("watching and finding out why a camera is down stay open to owners and admins", async () => {
  for (const role of ["super_admin", "admin", "center_owner", "center_admin"]) {
    assert.equal(await status(role, "GET", "/api/cctv/cameras"), 200);
    assert.equal(await status(role, "POST", "/api/cctv/cameras/C1/live-token"), 200);
    assert.equal(await status(role, "POST", "/api/cctv/cameras/verify"), 200);
  }
  assert.equal(await status("super_admin", "GET", "/api/cctv/audit-logs"), 200);
  assert.equal(await status("admin", "GET", "/api/cctv/audit-logs"), 403);
});
