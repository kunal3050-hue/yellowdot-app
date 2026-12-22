/**
 * languages.js — the languages the app can be shown in (module 62).
 *
 * Mirrors yellowdot-backend/config/languages.js. Add a language in both
 * places, with a folder of translation files under ./locales/<code>/.
 *
 * `locale` is what dates and numbers are formatted with. The "-u-nu-latn"
 * suffix keeps digits as 0–9: Marathi formatting would otherwise switch to
 * Devanagari digits (०–९), which breaks amounts, times and anything a parent
 * copies into another app.
 *
 * `font` names the Google Fonts family that carries the script. English needs
 * none beyond the app's own font.
 */

export const BASE_LANGUAGE = "en";

export const LANGUAGES = Object.freeze([
  { code: "en", name: "English",  nativeName: "English", locale: "en-IN",            font: null },
  { code: "hi", name: "Hindi",    nativeName: "हिन्दी",   locale: "hi-IN-u-nu-latn", font: "Noto Sans Devanagari" },
  { code: "mr", name: "Marathi",  nativeName: "मराठी",    locale: "mr-IN-u-nu-latn", font: "Noto Sans Devanagari" },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી",  locale: "gu-IN-u-nu-latn", font: "Noto Sans Gujarati" },
]);

export const LANGUAGE_CODES = LANGUAGES.map(l => l.code);

export const isSupportedLanguage = code => LANGUAGE_CODES.includes(code);

export const languageInfo = code => LANGUAGES.find(l => l.code === code) || LANGUAGES[0];
