/**
 * App language (module 62).
 *
 * Pins how a school's offered languages and a person's own choice combine
 * into the language they see, and the refusals that happen before any
 * Firestore write — so this runs with no emulator.
 */
const test   = require("node:test");
const assert = require("node:assert");
const fs     = require("node:fs");
const path   = require("node:path");

const {
  schoolLanguagesFrom, effectiveLanguage, validateSchoolChange, validatePreference,
} = require("../services/languageService");
const { LANGUAGE_CODES } = require("../config/languages");
const languageRoutes = require("../routes/languageRoutes");

test("v1 offers English, Hindi, Marathi and Gujarati", () => {
  assert.deepEqual([...LANGUAGE_CODES], ["en", "hi", "mr", "gu"]);
});

test("a school with no record offers English only", () => {
  assert.deepEqual(schoolLanguagesFrom(null), { enabled: ["en"], default: "en" });
  assert.deepEqual(schoolLanguagesFrom({}), { enabled: ["en"], default: "en" });
});

test("English is always offered, first, and unknown codes are dropped", () => {
  const s = schoolLanguagesFrom({ enabled: ["mr", "xx", "hi", "mr"], default: "mr" });
  assert.deepEqual(s, { enabled: ["en", "mr", "hi"], default: "mr" });
});

test("a default the school no longer offers falls back to English", () => {
  assert.equal(schoolLanguagesFrom({ enabled: ["hi"], default: "gu" }).default, "en");
});

test("a person sees their own choice while the school offers it", () => {
  const school = schoolLanguagesFrom({ enabled: ["hi", "mr"], default: "mr" });
  assert.equal(effectiveLanguage("hi", school), "hi");
  assert.equal(effectiveLanguage("en", school), "en");
});

test("with no choice, or a choice the school dropped, a person sees the school default", () => {
  const school = schoolLanguagesFrom({ enabled: ["mr"], default: "mr" });
  assert.equal(effectiveLanguage(null, school), "mr");
  assert.equal(effectiveLanguage("gu", school), "mr");
});

test("with nothing known, a person sees English", () => {
  assert.equal(effectiveLanguage(null, null), "en");
});

test("an admin change must name languages the app supports", () => {
  assert.throws(() => validateSchoolChange(undefined), { name: "LanguageError" });
  assert.throws(() => validateSchoolChange({ enabled: "hi" }), { name: "LanguageError" });
  assert.throws(() => validateSchoolChange({ enabled: ["hi", "fr"] }), /fr/);
});

test("an admin cannot make a language the default without offering it", () => {
  assert.throws(() => validateSchoolChange({ enabled: ["hi"], default: "gu" }), { name: "LanguageError" });
});

test("an admin change is stored clean, English kept even if left out", () => {
  assert.deepEqual(validateSchoolChange({ enabled: ["gu", "hi"], default: "gu" }), { enabled: ["en", "gu", "hi"], default: "gu" });
  assert.deepEqual(validateSchoolChange({ enabled: [] }), { enabled: ["en"], default: "en" });
});

test("a person can only pick a language their school offers", () => {
  const school = schoolLanguagesFrom({ enabled: ["hi"] });
  assert.equal(validatePreference("hi", school), "hi");
  assert.equal(validatePreference("en", school), "en");
  assert.throws(() => validatePreference("mr", school), err => err.status === 409 && err.code === "LANGUAGE_NOT_OFFERED");
  assert.throws(() => validatePreference("fr", school), err => err.status === 400);
  assert.throws(() => validatePreference(undefined, school), { name: "LanguageError" });
});

test("the router serves the three language endpoints", () => {
  const routes = languageRoutes.stack
    .filter(l => l.route)
    .map(l => `${Object.keys(l.route.methods)[0].toUpperCase()} ${l.route.path}`);
  assert.deepEqual(routes.sort(), [
    "GET /api/languages/school",
    "PUT /api/languages/me",
    "PUT /api/languages/school",
  ]);
});

test("/api/auth/me reports the language", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "routes", "authRoutes.js"), "utf8");
  assert.match(src, /language:\s*await languageSvc\.statusForUser\(req\.user\)/);
});
