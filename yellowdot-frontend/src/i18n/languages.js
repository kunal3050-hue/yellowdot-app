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
 *
 * `choose` is "Choose your language" written in that language, for the
 * first-open prompt, which has to be readable before any language is picked.
 */

export const BASE_LANGUAGE = "en";

export const LANGUAGES = Object.freeze([
  { code: "en", name: "English",  nativeName: "English", locale: "en-IN",            font: null,                   choose: "Choose your language" },
  { code: "hi", name: "Hindi",    nativeName: "हिन्दी",   locale: "hi-IN-u-nu-latn", font: "Noto Sans Devanagari", choose: "अपनी भाषा चुनें" },
  { code: "mr", name: "Marathi",  nativeName: "मराठी",    locale: "mr-IN-u-nu-latn", font: "Noto Sans Devanagari", choose: "तुमची भाषा निवडा" },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી",  locale: "gu-IN-u-nu-latn", font: "Noto Sans Gujarati",   choose: "તમારી ભાષા પસંદ કરો" },
]);

export const LANGUAGE_CODES = LANGUAGES.map(l => l.code);

export const isSupportedLanguage = code => LANGUAGE_CODES.includes(code);

export const languageInfo = code => LANGUAGES.find(l => l.code === code) || LANGUAGES[0];

/**
 * Whether to ask "Choose your language" on first open: the school offers more
 * than one language and this person has never picked one.
 */
export const shouldAskLanguage = status =>
  !!status && !status.preferred && (status.school?.enabled?.length || 0) > 1 && !languagePromptDeferred();

// "Later" on the prompt: not asked again on this device.
const LATER_KEY = "yd_language_prompt_later";
export function languagePromptDeferred() {
  try { return window.localStorage.getItem(LATER_KEY) === "1"; } catch { return false; }
}
export function deferLanguagePrompt() {
  try { window.localStorage.setItem(LATER_KEY, "1"); } catch { /* private mode */ }
}
