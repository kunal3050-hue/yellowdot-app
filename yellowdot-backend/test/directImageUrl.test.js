/**
 * directImageUrl.test.js — share links that an <img> can actually load
 *
 * This exists because of a real failure, not a hypothetical one. A school set
 * its logo to the link Google Drive's Share button produced:
 *
 *   https://drive.google.com/file/d/<id>/view?usp=sharing
 *
 * That URL serves `text/html` — a viewer page. Every <img> pointing at it
 * rendered nothing, so the logo was missing from the topbar, the settings
 * preview and every printed receipt, while the setting looked correctly
 * filled in. Confirmed against the real file: the /view link returns
 * text/html, lh3.googleusercontent.com/d/<id> returns image/png.
 *
 * The rules that matter:
 *   1. Drive share links, in all the shapes Drive hands out, become direct.
 *   2. A URL this does not recognise is returned UNCHANGED — a working CDN
 *      link must never be mangled by this.
 *   3. Junk in, junk out, without throwing: this runs while someone types.
 */

const test   = require("node:test");
const assert = require("node:assert");

const { directImageUrl } = require("../utils/directImageUrl");

const ID = "1pH7aAbBcCdDeEfFgGhH23456";

test("every shape of Google Drive share link becomes a direct image link", () => {
  const expected = `https://lh3.googleusercontent.com/d/${ID}`;
  for (const input of [
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?export=download&id=${ID}`,
    `https://docs.google.com/file/d/${ID}/edit`,
  ]) {
    assert.strictEqual(directImageUrl(input), expected, input);
  }
});

test("a Dropbox share link is asked for the file, not the page", () => {
  assert.strictEqual(
    directImageUrl("https://www.dropbox.com/s/abc/logo.png?dl=0"),
    "https://www.dropbox.com/s/abc/logo.png?raw=1",
  );
});

test("anything already direct is returned untouched", () => {
  // The dangerous failure mode is the opposite of the bug: rewriting a URL
  // that already worked. Every one of these must come back identical.
  for (const url of [
    "https://cdn.example.com/logo.png",
    "https://firebasestorage.googleapis.com/v0/b/x/o/logo.png?alt=media&token=abc",
    "https://lh3.googleusercontent.com/d/alreadyconverted123",
    "https://example.com/drive.google.com-lookalike/logo.png",
    "/uploads/logo.png",
    "data:image/png;base64,iVBORw0KGgo=",
  ]) {
    assert.strictEqual(directImageUrl(url), url, url);
  }
});

test("empty and malformed input do not throw", () => {
  assert.strictEqual(directImageUrl(""), "");
  assert.strictEqual(directImageUrl(null), "");
  assert.strictEqual(directImageUrl(undefined), "");
  assert.strictEqual(directImageUrl("   "), "");
  // Typed halfway. This runs on every keystroke in the settings preview.
  assert.strictEqual(directImageUrl("https://drive.goo"), "https://drive.goo");
  assert.strictEqual(directImageUrl("not a url at all"), "not a url at all");
});

test("a Drive URL with no recoverable id is left alone rather than guessed at", () => {
  const url = "https://drive.google.com/drive/my-drive";
  assert.strictEqual(directImageUrl(url), url);
});

test("the frontend copy behaves identically", () => {
  // Two copies, one in each tier, because the tiers share no package. They
  // have to agree: the topbar and the printed document must resolve the same
  // logo. Compared as source rather than imported, since the frontend copy is
  // an ES module.
  const fs = require("node:fs");
  const path = require("node:path");
  const strip = s => s
    .replace(/^[\s\S]*?function driveId/, "function driveId")
    .replace(/(module\.exports|export \{)[\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim();

  const be = fs.readFileSync(require.resolve("../utils/directImageUrl"), "utf8");
  const fePath = path.join(__dirname, "..", "..", "yellowdot-frontend", "src", "utils", "directImageUrl.js");
  if (!fs.existsSync(fePath)) return; // backend checked out on its own
  const fe = fs.readFileSync(fePath, "utf8");

  assert.strictEqual(strip(fe), strip(be),
    "the two copies of directImageUrl have drifted - the topbar and the printed document will disagree");
});
