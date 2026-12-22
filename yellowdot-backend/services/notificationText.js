/**
 * notificationText.js — parent alerts in the parent's own language (module 62).
 * ─────────────────────────────────────────────────────────────────────
 * A push is drawn by the phone itself, so its words have to be chosen here on
 * the server, once per parent. So every alert is a template: a key into
 * locales/notifications/<lang>.json plus its values (names, times, amounts).
 * The notification doc keeps both, and the English text as before, so:
 *
 *   - each parent's push is rendered in the language they chose;
 *   - the in-app list is rendered again on every read, in whatever language
 *     the parent uses now (switching language re-words old alerts too);
 *   - anything that reads title/message directly (staff tools, logs, old
 *     app versions) still gets English.
 *
 * Call sites build the payload with `text(key, params)`:
 *
 *   notif.fireForStudent(id, schoolId, {
 *     type: notif.TYPES.NAP_STARTED, childId: id, deepLink: "/parent-daily-care",
 *     ...text("napStarted", { name, time: nap.startTime }),
 *   });
 *
 * Template rules:
 *   - {{name}} is replaced by params.name. A missing value renders as "".
 *   - Values the school stores in English (care type, meal, status, relation,
 *     incident type, observation area) are translated through the catalog's
 *     `values.<param>.<slug>`; anything unknown is shown as stored.
 *   - A param named `date` / `dueDate` / `startDate` ("YYYY-MM-DD") is shown
 *     as "26 Dec" in the language; `month` ("YYYY-MM") as "December 2026".
 *     Digits stay 0–9, as in the app.
 *   - `count` picks `<field>_one` / `<field>_other` when the template has them.
 *   - Optional parts: a template may name `<field>_<variant>` and the call
 *     passes `_variant`, e.g. a note that is only sometimes there.
 *   - {{child|aChild}} shows the catalog's `words.aChild` when child is
 *     missing ("a child" in the reader's language).
 *   - Staff alerts (staffNotificationService.js) use the same catalogs, under
 *     keys starting `staff`.
 */
const fs   = require("fs");
const path = require("path");
const { BASE_LANGUAGE, LANGUAGE_CODES, isSupportedLanguage } = require("../config/languages");

const DIR = path.join(__dirname, "..", "locales", "notifications");

const CATALOG = Object.fromEntries(LANGUAGE_CODES.map(code => {
  const file = path.join(DIR, `${code}.json`);
  return [code, fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}];
}));

/** Params whose value is stored in English and has a translation table. */
const VALUE_PARAMS = ["care", "meal", "status", "relation", "incidentType", "location", "domain", "decision", "mediaKind", "milestone"];
const DATE_PARAMS  = ["date", "dueDate", "startDate", "endDate", "fromDate", "toDate", "paidOn", "weekOf"];

const slug = s => String(s || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const locale = lang => (lang === BASE_LANGUAGE ? "en-IN" : `${lang}-IN-u-nu-latn`);

function formatParam(lang, name, value) {
  if (value === null || value === undefined) return "";
  if (VALUE_PARAMS.includes(name)) {
    const hit = CATALOG[lang]?.values?.[name]?.[slug(value)] ?? CATALOG[BASE_LANGUAGE]?.values?.[name]?.[slug(value)];
    return hit ?? String(value);
  }
  if (DATE_PARAMS.includes(name) && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00Z`).toLocaleDateString(locale(lang), { day: "numeric", month: "short", timeZone: "UTC" });
  }
  if (name === "month" && /^\d{4}-\d{2}$/.test(value)) {
    return new Date(`${value}-01T00:00:00Z`).toLocaleDateString(locale(lang), { month: "long", year: "numeric", timeZone: "UTC" });
  }
  return String(value);
}

function pick(entry, field, lang, params) {
  if (!entry) return undefined;
  if (params._variant && entry[`${field}_${params._variant}`] !== undefined) return entry[`${field}_${params._variant}`];
  if (params.count !== undefined) {
    const form = new Intl.PluralRules(locale(lang)).select(Number(params.count));
    if (entry[`${field}_${form}`] !== undefined) return entry[`${field}_${form}`];
    if (entry[`${field}_other`] !== undefined) return entry[`${field}_other`];
  }
  return entry[field];
}

function fill(template, lang, params) {
  return String(template).replace(/\{\{\s*(\w+)(?:\|(\w+))?\s*\}\}/g, (_, name, fallback) => {
    const v = params[name];
    if ((v === undefined || v === null || v === "") && fallback) {
      return CATALOG[lang]?.words?.[fallback] ?? CATALOG[BASE_LANGUAGE]?.words?.[fallback] ?? "";
    }
    return formatParam(lang, name, v);
  });
}

/**
 * The alert's {title, message} in `lang`. Falls back to English per field,
 * and to `fallback` (the stored English text) for a key no catalog has.
 */
function render(lang, key, params = {}, fallback = {}) {
  const code = isSupportedLanguage(lang) ? lang : BASE_LANGUAGE;
  const own = CATALOG[code]?.alerts?.[key];
  const base = CATALOG[BASE_LANGUAGE]?.alerts?.[key];
  const out = {};
  for (const field of ["title", "message"]) {
    const tOwn = pick(own, field, code, params);
    if (tOwn !== undefined) out[field] = fill(tOwn, code, params);
    else {
      const tBase = pick(base, field, BASE_LANGUAGE, params);
      out[field] = tBase !== undefined ? fill(tBase, BASE_LANGUAGE, params) : (fallback[field] ?? "");
    }
  }
  return out;
}

/**
 * The payload fields for an alert: English title/message (stored, and shown
 * wherever no language applies) plus the template that re-renders it.
 * Params must be plain strings or numbers: they are stored in Firestore.
 */
function text(key, params = {}) {
  if (!CATALOG[BASE_LANGUAGE]?.alerts?.[key]) throw new Error(`Unknown alert template: ${key}`);
  const clean = Object.fromEntries(Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => [k, typeof v === "number" ? v : String(v)]));
  return { ...render(BASE_LANGUAGE, key, clean), template: { key, params: clean } };
}

/** The doc as the parent should read it, in `lang`. */
function localise(doc, lang) {
  if (!doc?.templateKey || !lang || lang === BASE_LANGUAGE) return doc;
  return { ...doc, ...render(lang, doc.templateKey, doc.templateParams || {}, doc) };
}

module.exports = { text, render, localise, CATALOG, VALUE_PARAMS };
