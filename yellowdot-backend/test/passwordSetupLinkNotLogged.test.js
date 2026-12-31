/**
 * passwordSetupLinkNotLogged.test.js — a reset link is a credential
 * ─────────────────────────────────────────────────────────────────────────────
 * `auth.generatePasswordResetLink()` returns a URL containing a single-use
 * oobCode. Whoever holds that URL can set the account's password and sign in as
 * its owner. Two call sites used to `console.log` it in full:
 *
 *   POST /api/users                        generated it, logged it, and used it
 *                                          for nothing but a boolean no caller
 *                                          read
 *   POST /api/users/:userId/reset-password generated it, logged it, and told
 *                                          the caller "Link logged server-side"
 *
 * The backend runs as a Docker container on the VPS, so "the log" is
 * `docker logs` — retained, greppable, readable by anyone with shell on that
 * host, and by any log shipper pointed at it later. A reset link for an admin
 * account sitting there is account takeover with no password and no trace.
 *
 * What is covered, and why each one is here rather than assumed:
 *   - the link reaches the account's OWN address, which is the whole point of
 *     mailing it rather than handing it to the admin who clicked the button;
 *   - the response body does not carry the link either. Moving the leak from
 *     the log to the JSON would pass a test that only grepped for console.log;
 *   - the three outcomes stay distinguishable. "Mailed", "mail is off in this
 *     environment" and "the send failed" are different answers, and collapsing
 *     them is how an admin waits for mail that was never going to arrive;
 *   - a source-level check that no call site logs the link again. This is the
 *     regression that matters, and it cannot be caught behaviourally without
 *     capturing stdout in every future handler — the same reasoning as
 *     routeMountsRegistered.test.js, which guards a join no behavioural test
 *     reaches.
 */

const test   = require("node:test");
const assert = require("node:assert");
const fs     = require("node:fs");
const path   = require("node:path");

const accountMail = require("../services/accountMailService");
const mailSvc     = require("../services/mailService");
const userSvc     = require("../services/userService");
const { auth }    = require("../firebaseAdmin");
const router      = require("../routes/userRoutes");

const USER_ROUTES_SRC = fs.readFileSync(
  path.join(__dirname, "..", "routes", "userRoutes.js"), "utf8",
);
const STAFF_CTRL_SRC = fs.readFileSync(
  path.join(__dirname, "..", "controllers", "staffController.js"), "utf8",
);

const LINK = "https://yellowdot-app.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=SECRET123";

// ── The source guarantee ─────────────────────────────────────────────────────

/** Lines mentioning `resetLink`, paired with their 1-based number. */
function resetLinkLines(src) {
  return src.split("\n")
    .map((text, i) => ({ line: i + 1, text }))
    .filter(l => l.text.includes("resetLink"));
}

test("no call site puts the link into a log line", () => {
  for (const src of [USER_ROUTES_SRC, STAFF_CTRL_SRC]) {
    for (const { line, text } of resetLinkLines(src)) {
      // A comment saying "never log resetLink" is not a violation of itself.
      if (text.trim().startsWith("//")) continue;
      assert.ok(
        !text.includes("console."),
        `line ${line} passes a password-reset link to a console call: ${text.trim()}`,
      );
    }
  }
});

test("POST /api/users does not generate a reset link at all", () => {
  // It never used the one it made. Generating a credential to throw away is
  // how it ended up in the log in the first place.
  //
  // Comment lines are stripped first: the handler now carries a comment
  // explaining what was removed, and naming the thing it removed must not read
  // as the thing coming back.
  const createBlock = codeOnly(USER_ROUTES_SRC.slice(
    USER_ROUTES_SRC.indexOf('router.post("/api/users"'),
    USER_ROUTES_SRC.indexOf('router.put("/api/users/:userId"'),
  ));
  assert.ok(createBlock.length > 0, "could not locate the create handler");
  assert.ok(
    !createBlock.includes("generatePasswordResetLink"),
    "POST /api/users generates a password-reset link again",
  );
  assert.ok(
    !createBlock.includes("passwordResetSent"),
    "the boolean nothing read is back",
  );
});

test("the reset-password route is still admin-guarded", async () => {
  // The fix rewrote this handler's body; it must not have moved the guard off
  // the route. Asserted by running the guard, because authorize() returns an
  // anonymous closure — there is no name to check for.
  const layer = findLayer("post", "/api/users/:userId/reset-password");
  assert.ok(layer, "no route layer for the reset-password endpoint");
  assert.equal(layer.route.stack.length, 3, "expected the admin guard, the owner-login guard and the handler");

  const guard = layer.route.stack[0].handle;

  const denied = mockRes();
  let passedTeacher = false;
  guard({ user: { role: "teacher" } }, denied, () => { passedTeacher = true; });
  assert.equal(passedTeacher, false, "a teacher must not reach this handler");
  assert.equal(denied._status, 403);

  const allowed = mockRes();
  let passedAdmin = false;
  guard({ user: { role: "admin" } }, allowed, () => { passedAdmin = true; });
  assert.equal(passedAdmin, true, "an admin must still reach it");
});


// ── The mail itself ──────────────────────────────────────────────────────────

test("the link reaches the account's own address, in both bodies", () =>
  withCapturedMail(async (sent) => {
    const r = await accountMail.sendPasswordSetupLink({
      to: "teacher@example.com", name: "Asha", link: LINK,
    });

    assert.equal(r.sent, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "teacher@example.com");
    assert.ok(sent[0].text.includes(LINK), "the plain-text body must carry the link");
    // The HTML carries the link attribute-escaped, so `&` reads as `&amp;` and
    // the raw URL is deliberately NOT a substring. Assert on the part that
    // must survive — the code itself — and on the escaped href.
    assert.ok(sent[0].html.includes("oobCode=SECRET123"),
      "the HTML body must carry the link");
    assert.ok(sent[0].html.includes('href="https://yellowdot-app.firebaseapp.com/__/auth/action?mode=resetPassword&amp;oobCode=SECRET123"'),
      "the href must be the escaped link, intact");
    assert.ok(sent[0].text.includes("Asha"), "greet them by name when we have one");
  }));

test("a quote in the link cannot break out of the href", () =>
  withCapturedMail(async (sent) => {
    await accountMail.sendPasswordSetupLink({
      to: "t@example.com",
      link: 'https://x.test/?a="><script>alert(1)</script>',
    });
    assert.ok(!sent[0].html.includes('"><script>'), "href must be attribute-escaped");
    assert.ok(sent[0].html.includes("&quot;"), "the quote should be escaped, not dropped");
  }));

test("a missing recipient or link is skipped, never sent", () =>
  withCapturedMail(async (sent) => {
    assert.equal((await accountMail.sendPasswordSetupLink({ to: "", link: LINK })).skipped, true);
    assert.equal((await accountMail.sendPasswordSetupLink({ to: "a@b.test" })).skipped, true);
    assert.equal(sent.length, 0);
  }));

// ── The endpoint ─────────────────────────────────────────────────────────────

test("mailed: 200, sent:true, and the link is not in the response", () =>
  withStubs(async ({ sent, res }) => {
    await callResetPassword(res);
    assert.equal(res._status, 200);
    assert.equal(res.body.sent, true);
    assert.equal(sent.length, 1);
    assertNoLinkAnywhere(res.body);
  }));

test("mail off in this environment: 200, sent:false, and it says why", () =>
  withStubs(async ({ res }) => {
    mailSvc.sendMail = async () => ({
      sent: false, skipped: true,
      reason: "Pointed at the Firestore emulator, so mail is never sent from here.",
    });
    await callResetPassword(res);

    // Not an error — the request was understood and deliberately did nothing.
    assert.equal(res._status, 200);
    assert.equal(res.body.sent, false);
    assert.match(res.body.reason, /emulator/i);
    assertNoLinkAnywhere(res.body);
  }));

test("send failed: 502, and still no link in the response", () =>
  withStubs(async ({ res }) => {
    mailSvc.sendMail = async () => ({ sent: false, skipped: false, error: "ECONNREFUSED" });
    await callResetPassword(res);

    assert.equal(res._status, 502);
    assert.equal(res.body.sent, false);
    // The SMTP error is logged, not handed to the caller.
    assert.ok(!JSON.stringify(res.body).includes("ECONNREFUSED"));
    assertNoLinkAnywhere(res.body);
  }));

test("a user with no email on record is rejected before a link is made", () =>
  withStubs(async ({ res, generated }) => {
    userSvc.getOne = async () => ({ userId: "u1", email: "", schoolId: "school-a" });
    await callResetPassword(res);
    assert.equal(res._status, 400);
    assert.equal(generated.length, 0, "no credential should be minted for a blank address");
  }));

// ── Helpers ──────────────────────────────────────────────────────────────────

function assertNoLinkAnywhere(body) {
  const serialised = JSON.stringify(body || {});
  assert.ok(!serialised.includes("oobCode"), `response carries an oobCode: ${serialised}`);
  assert.ok(!serialised.includes(LINK), `response carries the reset link: ${serialised}`);
  assert.ok(!serialised.includes("SECRET123"), `response carries the code: ${serialised}`);
}

function mockRes() {
  return {
    _status: 200,
    status(c) { this._status = c; return this; },
    json(b)   { this.body = b; return this; },
  };
}

function findLayer(method, routePath) {
  return router.stack.find(l => l.route && l.route.path === routePath && l.route.methods[method]);
}

/** Invoke the handler only — authorization is covered by its own test above. */
async function callResetPassword(res) {
  const layer = findLayer("post", "/api/users/:userId/reset-password");
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  await handler(
    { params: { userId: "u1" }, user: { userId: "admin-1", role: "admin", schoolId: "school-a" } },
    res,
  );
}

/**
 * Captures mail instead of dispatching it, with SMTP configured and the
 * emulator variable removed — mailService refuses to send under it, which
 * would make every assertion below pass for the wrong reason.
 */
async function withCapturedMail(fn) {
  const sent = [];
  const savedSend = mailSvc.sendMail;
  const savedEnv = {
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    MAIL_FROM: process.env.MAIL_FROM,
    FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
  };

  process.env.SMTP_HOST = "smtp.test";
  process.env.SMTP_USER = "accounts@test";
  process.env.SMTP_PASS = "secret";
  process.env.MAIL_FROM = "Accounts <accounts@test>";
  delete process.env.FIRESTORE_EMULATOR_HOST;

  mailSvc.sendMail = async (msg) => {
    sent.push(msg);
    return { sent: true, skipped: false, messageId: `m${sent.length}` };
  };

  try {
    return await fn(sent);
  } finally {
    mailSvc.sendMail = savedSend;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    mailSvc.reset();
  }
}

/** withCapturedMail, plus a stubbed user lookup and link generator. */
async function withStubs(fn) {
  const generated = [];
  const savedGetOne = userSvc.getOne;
  const savedGen    = auth.generatePasswordResetLink;

  userSvc.getOne = async () => ({
    userId: "u1", name: "Asha", email: "teacher@example.com", schoolId: "school-a",
  });
  auth.generatePasswordResetLink = async (email) => { generated.push(email); return LINK; };

  try {
    return await withCapturedMail(sent => fn({ sent, generated, res: mockRes() }));
  } finally {
    userSvc.getOne = savedGetOne;
    auth.generatePasswordResetLink = savedGen;
  }
}

/** Source with comment lines dropped, so prose cannot trip a source check. */
function codeOnly(src) {
  return src.split("\n").filter(l => !l.trim().startsWith("//")).join("\n");
}
