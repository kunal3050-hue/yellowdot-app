/**
 * pushReceipt.test.js — devices reporting what became of a push
 *
 * routes/pushReceiptRoutes.js logs one line per receipt and stores nothing.
 * Loopback listener only: no emulator, no Firebase.
 */
const test   = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { webPushMessage } = require("../services/pushMessage");

const app = express();
app.use(express.json());   // as server.js: must not swallow the text/plain body
app.use(require("../routes/pushReceiptRoutes"));

let server, base;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => new Promise(r => server.close(r)));

// What the service worker sends: text/plain, so no CORS preflight is needed.
const post = (body, type = "text/plain") => fetch(`${base}/api/push-receipt`, {
  method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body),
});

function captureLog(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(" "));
  return fn().finally(() => { console.log = orig; }).then(r => ({ r, lines }));
}

test("a failure is one log line with the push id, stage and error", async () => {
  const { r, lines } = await captureLog(() => post({ id: "a1b2c3d4e5f6", stage: "sw-failed", type: "medication_due", error: "No permission" }));
  assert.equal(r.status, 204);
  assert.deepEqual(lines, ['[push-receipt] id=a1b2c3d4e5f6 stage=sw-failed type=medication_due error="No permission"']);
});

test("successes from older workers are accepted but not logged", async () => {
  for (const stage of ["sw-push", "sw-shown", "page-received", "page-shown"]) {
    const { r, lines } = await captureLog(() => post({ id: "a1b2c3d4e5f6", stage, visible: 0 }));
    assert.equal(r.status, 204, stage);
    assert.deepEqual(lines, [], stage);
  }
});

test("a JSON body is accepted too", async () => {
  const { r, lines } = await captureLog(() => post({ id: "x", stage: "page-failed" }, "application/json"));
  assert.equal(r.status, 204);
  assert.equal(lines.length, 1);
});

test("an unknown stage or a broken body is refused, and nothing is logged", async () => {
  const { r: bad, lines } = await captureLog(() => post({ id: "x", stage: "drop-tables" }));
  assert.equal(bad.status, 400);
  assert.equal((await post("{not json")).status, 400);
  assert.deepEqual(lines, []);
});

test("logged values are clipped and stripped of anything but plain characters", async () => {
  const { lines } = await captureLog(() => post({ id: "<script>" + "z".repeat(100), stage: "sw-failed", error: "bad \"quote\"\nnewline" }));
  assert.equal(lines.length, 1);
  assert.ok(!/[<>"\n]/.test(lines[0].replace(/error="[^"]*"$/, "")));
  assert.match(lines[0], /id=scriptz{34} /);
  assert.match(lines[0], /error="bad quotenewline"$/);
});

test("every push carries a fresh id for the device to send back", () => {
  const a = webPushMessage({ type: "t", title: "x", message: "y", deepLink: "/" });
  const b = webPushMessage({ type: "t", title: "x", message: "y", deepLink: "/" });
  assert.match(a.data.pushId, /^[0-9a-f]{12}$/);
  assert.notEqual(a.data.pushId, b.data.pushId);
  assert.equal(webPushMessage({ pushId: "fixed" }).data.pushId, "fixed");
});
