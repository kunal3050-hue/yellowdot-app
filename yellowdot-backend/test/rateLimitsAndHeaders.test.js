/**
 * rateLimitsAndHeaders.test.js — the ceilings, and where they sit
 * ─────────────────────────────────────────────────────────────────────────────
 * This API had no rate limiting and no security headers at all. Every route is
 * behind `authenticate`, which calls verifyIdToken() — so an unauthenticated
 * flood of junk tokens cost CPU per request and never reached a permission
 * check. One VPS, one container, no WAF: the backend is the only thing that
 * can refuse.
 *
 * What is covered, and why each one is here rather than assumed:
 *   - the credential limiter covers exactly three routes. A prefix mount would
 *     have thrown a reading admin into the same budget as a mailing one, and
 *     the selector is the thing standing between those two;
 *   - probes are exempt. A monitor tripping the limiter gets reported as the
 *     backend being down, which is worse than the flood;
 *   - ORDER, as a source check. Both limiters must sit after cors() and before
 *     express.json(). That ordering is the whole value: after cors so a browser
 *     can read the 429, before json so a refused request never buys 5 MB of
 *     body parsing. Nothing behavioural catches a reordering — the limiter
 *     still "works" in the wrong place, just uselessly — which is the same
 *     reasoning as routeMountsRegistered.test.js;
 *   - the 429 body is the app's own error shape, so a client that already
 *     handles { success: false, error } does not need a special case.
 */

const test   = require("node:test");
const assert = require("node:assert");
const fs     = require("node:fs");
const path   = require("node:path");

const { apiLimiter, streamAuthLimiter, credentialGuard, isCredentialRoute } = require("../middleware/rateLimits");

const SERVER_SRC = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");

// ── Which routes the credential limiter covers ───────────────────────────────

test("the credential limiter covers exactly the three that mint or mail", () => {
  assert.equal(isCredentialRoute("POST", "/api/users"), true);
  assert.equal(isCredentialRoute("POST", "/api/users/u1/reset-password"), true);
  assert.equal(isCredentialRoute("POST", "/api/staff/s1/invite"), true);
});

test("reading is not throttled with writing", () => {
  // An admin paging through staff must not spend the invite budget.
  assert.equal(isCredentialRoute("GET",  "/api/users"), false);
  assert.equal(isCredentialRoute("GET",  "/api/users/u1"), false);
  assert.equal(isCredentialRoute("PUT",  "/api/users/u1"), false);
  assert.equal(isCredentialRoute("GET",  "/api/staff/s1"), false);
  assert.equal(isCredentialRoute("POST", "/api/attendance/mark"), false);
});

test("the patterns do not match a deeper or adjacent path", () => {
  assert.equal(isCredentialRoute("POST", "/api/users/u1/reset-password/extra"), false);
  assert.equal(isCredentialRoute("POST", "/api/users/u1/a/reset-password"), false);
  assert.equal(isCredentialRoute("POST", "/api/staff/s1/invite/again"), false);
  assert.equal(isCredentialRoute("POST", "/api/usersomething"), false);
});

test("another spelling of the same route does not dodge the limiter", () => {
  // Express routes all of these to the same handlers.
  assert.equal(isCredentialRoute("POST", "/api/users/"), true);
  assert.equal(isCredentialRoute("POST", "/API/Users"), true);
  assert.equal(isCredentialRoute("POST", "/api/staff/S1/INVITE/"), true);
});

// ── Where the limiters sit ───────────────────────────────────────────────────

test("both limiters sit after cors() and before express.json()", () => {
  const cors    = SERVER_SRC.indexOf("app.use(cors({");
  const api     = SERVER_SRC.indexOf("app.use(apiLimiter)");
  const cred    = SERVER_SRC.indexOf("app.use(credentialGuard)");
  const jsonMw  = SERVER_SRC.indexOf("app.use(express.json(");

  for (const [name, at] of Object.entries({ cors, api, cred, jsonMw })) {
    assert.ok(at > -1, `could not find ${name} in server.js`);
  }

  assert.ok(cors < api,    "a browser cannot read a 429 that carries no CORS headers");
  assert.ok(api  < jsonMw, "a refused request must not pay for body parsing first");
  assert.ok(cred < jsonMw, "same, for the credential limiter");
});

test("helmet runs before any route module is mounted", () => {
  const helmetAt = SERVER_SRC.indexOf("app.use(helmet())");
  assert.ok(helmetAt > -1, "helmet is not mounted");

  // The first router mount, whichever it is.
  const firstMount = [...SERVER_SRC.matchAll(/^app\.use\((\w+Routes)\)/gm)]
    .map(m => m.index)
    .sort((a, b) => a - b)[0];
  assert.ok(firstMount !== undefined, "no route module mounts found");
  assert.ok(helmetAt < firstMount, "a route mounted before helmet answers without its headers");
});

// ── Behaviour ────────────────────────────────────────────────────────────────

test("probes are exempt, so a monitor cannot trip the limiter", async () => {
  // Past the ceiling. If probes counted, this would 429.
  for (let i = 0; i < 6100; i++) {
    const res = mockRes();
    await run(apiLimiter, reqFor("GET", "/api/version", "10.0.0.1"), res);
    if (res._status === 429) assert.fail(`/api/version was throttled at call ${i + 1}`);
  }
});

test("live camera checks do not spend the general budget, nor escape every limit", async () => {
  const ip = "10.0.0.3";
  for (let i = 0; i < 6100; i++) {
    const res = mockRes();
    await run(apiLimiter, reqFor("POST", "/internal/cctv/auth", ip), res);
    if (res._status === 429) assert.fail(`a camera check was throttled at call ${i + 1}`);
  }
  const headersOf = async (p) => {
    const res = mockRes();
    await run(streamAuthLimiter, reqFor("POST", p, ip), res);
    return Object.keys(res._headers).length;
  };
  assert.ok(await headersOf("/internal/cctv/auth") > 0, "camera checks have no ceiling at all");
  assert.equal(await headersOf("/api/users"), 0, "the camera ceiling caught another route");
});

test("the general limiter refuses past its ceiling, and logs a flood once", async () => {
  const lines = [];
  const warn = console.warn;
  console.warn = (m) => lines.push(m);
  try {
    let last;
    for (let i = 0; i < 6010; i++) {
      last = mockRes();
      await run(apiLimiter, reqFor("GET", "/students", "10.0.0.4"), last);
      if (i === 5999) assert.notEqual(last._status, 429);
    }
    assert.equal(last._status, 429);
    assert.equal(lines.filter(l => l.includes("10.0.0.4")).length, 1);
  } finally { console.warn = warn; }
});

test("the credential limiter refuses past its ceiling, in the app's error shape", async () => {
  const ip = "10.0.0.2";
  let lastAllowed = null;

  // 60 in fifteen minutes is the documented ceiling; the 61st must be refused.
  for (let i = 0; i < 60; i++) {
    const res = mockRes();
    await run(credentialGuard, reqFor("POST", "/api/users", ip), res);
    lastAllowed = res;
  }
  assert.notEqual(lastAllowed._status, 429, "the 60th request should still be allowed");

  const refused = mockRes();
  await run(credentialGuard, reqFor("POST", "/api/users", ip), refused);

  assert.equal(refused._status, 429);
  assert.equal(refused.body.success, false);
  assert.ok(typeof refused.body.error === "string" && refused.body.error.length > 0,
    "a 429 must explain itself in the same shape as every other error");
});

test("a route the credential limiter does not cover is waved through", async () => {
  // Same IP that was just exhausted above. Reading must be unaffected.
  const res = mockRes();
  let passed = false;
  await run(credentialGuard, reqFor("GET", "/api/users", "10.0.0.2"), res, () => { passed = true; });
  assert.equal(passed, true, "a read was caught by the credential limiter");
  assert.notEqual(res._status, 429);
});

// ── Helpers ──────────────────────────────────────────────────────────────────

function reqFor(method, p, ip) {
  return {
    method, path: p, originalUrl: p, ip,
    app: { get: () => "loopback" },   // what express-rate-limit reads for trust proxy
    headers: {},
    get: () => undefined,
    socket: { remoteAddress: ip },
  };
}

function mockRes() {
  return {
    _status: 200,
    _headers: {},
    status(c)       { this._status = c; return this; },
    json(b)         { this.body = b; return this; },
    setHeader(k, v) { this._headers[k] = v; return this; },
    getHeader(k)    { return this._headers[k]; },
    removeHeader(k) { delete this._headers[k]; return this; },
    on()            { return this; },
    end()           { return this; },
  };
}

/** Run one middleware to completion, resolving once it answers or calls next. */
function run(mw, req, res, onNext) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(res); } };

    const originalJson = res.json.bind(res);
    res.json = (b) => { const r = originalJson(b); done(); return r; };

    try {
      const maybe = mw(req, res, (err) => {
        if (err) return reject(err);
        if (onNext) onNext();
        done();
      });
      if (maybe && typeof maybe.then === "function") maybe.then(done, reject);
    } catch (e) { reject(e); }

    // The limiter's store is async; give it a tick before assuming it answered.
    setTimeout(done, 50);
  });
}
