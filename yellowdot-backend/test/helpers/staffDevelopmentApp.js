/**
 * The hiring and training routes on a fake Firestore, for hiring.test.js and
 * training.test.js. The real guards run; only `authenticate` is replaced, so
 * a test header picks the caller. Files and alerts are in-memory stand-ins.
 */
const path    = require("node:path");
const express = require("express");
const db = require("../../firebaseAdmin").db;
const { createFakeFirestore } = require("./fakeFirestore");

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const FULL = { view: true, create: true, edit: true, delete: true };
const MANAGE = { staff_hiring: { ...FULL, approve: true }, staff_training: { view: true }, staff_training_manage: FULL };
const PAGES = ["staff-hiring", "staff-training", "staff-training-manage"];
const CALLERS = {
  owner:     { userId: "o1", role: "center_owner", schoolId: "S1", name: "Olga", permissions: PAGES, roleMatrix: MANAGE },
  viewer:    { userId: "v1", role: "center_admin", schoolId: "S1", name: "Vik", permissions: PAGES, roleMatrix: { staff_hiring: { view: true }, staff_training: { view: true }, staff_training_manage: { view: true } } },
  teacher:   { userId: "t1", role: "teacher", schoolId: "S1", name: "Tara", permissions: ["staff-training"], roleMatrix: { staff_training: { view: true } } },
  teacher2:  { userId: "t2", role: "teacher", schoolId: "S1", name: "Uma", permissions: ["staff-training"], roleMatrix: { staff_training: { view: true } } },
  unlinked:  { userId: "n1", role: "teacher", schoolId: "S1", name: "Nia", permissions: ["staff-training"], roleMatrix: { staff_training: { view: true } } },
  noModule:  { userId: "t3", role: "teacher", schoolId: "S1", name: "Ravi", permissions: ["attendance"] },
  parent:    { userId: "p1", role: "parent", schoolId: "S1", name: "Meera", permissions: PAGES },
  otherSchl: { userId: "x1", role: "center_owner", schoolId: "S2", name: "Xavi", permissions: PAGES, roleMatrix: MANAGE },
};

function setup() {
  const fake = createFakeFirestore();
  // The fake has no sub-collections; alerts live in one (staffInbox/{who}/items).
  const inbox = who => fake.collection(`staffInbox/${who}/items`);
  db.collection = name => (name === "staffInbox" ? { doc: who => ({ collection: () => inbox(who) }) } : fake.collection(name));
  db.runTransaction = fake.runTransaction;
  db.batch = fake.batch;

  const files = new Map();
  stub("services/privateFileStore.js", {
    save: async (p, buffer) => { files.set(p, buffer); },
    read: async p => { if (!files.has(p)) throw new Error("missing"); return files.get(p); },
    remove: async p => { files.delete(p); },
  });
  stub("middleware/authMiddleware.js", {
    ...require("../../middleware/authMiddleware"),
    authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
  });

  const user = (id, role, name, schoolId = "S1") => fake.seed("users", id, { schoolId, role, name, status: "active" });
  user("o1", "center_owner", "Olga"); user("t1", "teacher", "Tara"); user("t2", "teacher", "Uma"); user("n1", "teacher", "Nia");
  user("p1", "parent", "Meera"); user("x1", "center_owner", "Xavi", "S2");
  const staff = (id, displayName, extra = {}) => fake.seed("staff", id, { schoolId: "S1", displayName, firstName: displayName, active: true, employmentStatus: "active", ...extra });
  staff("st1", "Tara", { linkedUserId: "t1", role: "teacher" });
  staff("st2", "Uma", { linkedUserId: "t2", role: "teacher" });
  staff("st3", "Hari Helper", { designationId: "d-help" });              // no login
  staff("st4", "Left Leela", { employmentStatus: "resigned" });
  staff("st9", "Other", { schoolId: "S2" });
  fake.seed("roles", "center_owner", { roleId: "center_owner", schoolId: "S1", isSystem: true, status: "active", permissions: MANAGE });
  fake.seed("designations", "d-help", { schoolId: "S1", name: "Helper", active: true });
  fake.seed("designations", "d-other", { schoolId: "S2", name: "Cook", active: true });

  const app = express();
  app.use(express.json({ limit: "5mb" }));
  app.use(require("../../routes/hiringRoutes"));
  app.use(require("../../routes/trainingRoutes"));
  let server, base;
  const start = () => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  const stop = () => server.close();

  async function call(who, method, url, body) {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(base + url, {
      method, headers: { "content-type": raw ? "application/octet-stream" : "application/json", "x-test-user": who || "" },
      body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)),
    });
    const json = (res.headers.get("content-type") || "").includes("json");
    return { status: res.status, headers: res.headers, body: json ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  }
  /** Alerts are sent after the reply: wait for one that matches. */
  async function alertFor(userId, match) {
    for (let i = 0; i < 100; i += 1) {
      const hit = (await inbox(`S1__${userId}`).get()).docs.map(d => d.data()).find(match);
      if (hit) return hit;
      await new Promise(r => setTimeout(r, 10));
    }
    return null;
  }
  return { fake, db, files, start, stop, call, alertFor };
}

const PDF = Buffer.from("%PDF-1.4 test file");
module.exports = { setup, PDF };
