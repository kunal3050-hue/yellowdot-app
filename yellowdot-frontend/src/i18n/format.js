/**
 * i18n/format.js — dates and numbers in the language the person reads.
 *
 * Use these for anything shown on a translated screen (the parent app and the
 * staff phone screens) in place of toLocaleDateString("en-IN", …). They take
 * the same Intl options. Digits stay 0–9 in every language (see languages.js).
 *
 * Not for machine values — a YYYY-MM-DD key, an hour compared in code, a
 * value sent to the server. Those keep their fixed "en-CA" / "en-GB" calls,
 * which must never change with the reader's language.
 *
 * The desktop pages are still English-only, so they keep "en-IN" until they
 * are translated (Phase 5); a Hindi month name inside an English page reads
 * worse than either.
 */
import i18n from "./index";
import { languageInfo } from "./languages";

/** The Intl locale for the language currently shown, e.g. "hi-IN-u-nu-latn". */
export const displayLocale = () => languageInfo(i18n.language).locale;

const asDate = value => (value instanceof Date ? value : new Date(value));

/** Like Date#toLocaleDateString, in the reader's language. */
export function formatDate(value, options) {
  return asDate(value).toLocaleDateString(displayLocale(), options);
}

/** Like Date#toLocaleTimeString, in the reader's language. */
export function formatTime(value, options) {
  return asDate(value).toLocaleTimeString(displayLocale(), options);
}

/** Like Date#toLocaleString, in the reader's language. */
export function formatDateTime(value, options) {
  return asDate(value).toLocaleString(displayLocale(), options);
}

/** Like Number#toLocaleString, in the reader's language (Indian grouping). */
export function formatNumber(value, options) {
  return Number(value).toLocaleString(displayLocale(), options);
}

/** A shared Intl.DateTimeFormat in the reader's language. */
export function dateTimeFormat(options) {
  return new Intl.DateTimeFormat(displayLocale(), options);
}
