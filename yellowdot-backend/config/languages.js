/**
 * languages.js — the languages the app can be shown in (module 62).
 *
 * English is the base language: every string exists in English, and anything
 * not yet translated falls back to it. It is always offered and cannot be
 * switched off for a school.
 *
 * The frontend keeps the same list in src/i18n/languages.js. Add a language
 * in both places, together with its translation files.
 */

const BASE_LANGUAGE = "en";

const LANGUAGES = Object.freeze([
  { code: "en", name: "English",  nativeName: "English" },
  { code: "hi", name: "Hindi",    nativeName: "हिन्दी" },
  { code: "mr", name: "Marathi",  nativeName: "मराठी" },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી" },
]);

const LANGUAGE_CODES = Object.freeze(LANGUAGES.map(l => l.code));

const isSupportedLanguage = code => typeof code === "string" && LANGUAGE_CODES.includes(code);

module.exports = { BASE_LANGUAGE, LANGUAGES, LANGUAGE_CODES, isSupportedLanguage };
