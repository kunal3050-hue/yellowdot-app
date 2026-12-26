/**
 * verify-i18n.mjs — translation files agree with English and with the code
 * ─────────────────────────────────────────────────────────────────────
 * Module 62 (More languages). Usage: npm run verify:i18n
 *
 * Two ways a translation breaks without anyone seeing it:
 *
 *  1. A language file drifts from English: a key is missing (the screen falls
 *     back to English mid-sentence), or a {{placeholder}} is renamed or dropped
 *     (the name or amount silently disappears). So every language must hold
 *     exactly English's keys, each with the same placeholders, none empty.
 *
 *  2. The code asks for a key no file has (a typo, or a key never added):
 *     i18next shows the raw key, "medication.stopConfrim", to a parent. So
 *     every literal key in src/ must exist in English. A file's bare t("x")
 *     reads the namespace its useTranslation("ns") names; "ns:x" names its own.
 *     Keys built at run time (t(`tab.${key}`)) cannot be checked here.
 *
 * Plural keys (x_one / x_other) count as key x.
 */

import { readFileSync, readdirSync, statSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join, relative } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOCALES   = join(__dirname, "src/i18n/locales");
const SRC       = join(__dirname, "src");
const BASE      = "en";

const errors = [];
const fail = msg => errors.push(msg);

function leaves(obj, prefix = "", out = new Map()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object") leaves(v, `${prefix}${k}.`, out);
    else out.set(`${prefix}${k}`, v);
  }
  return out;
}
const placeholders = s => (String(s).match(/\{\{\s*\w+\s*\}\}/g) || []).map(p => p.replace(/\s/g, "")).sort().join(",");
const readJson = file => {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch (e) { fail(`${relative(__dirname, file)}: not valid JSON (${e.message})`); return {}; }
};

// ── 1. Every language matches English ────────────────────────────────
const languages = readdirSync(LOCALES).filter(d => statSync(join(LOCALES, d)).isDirectory());
const namespaces = readdirSync(join(LOCALES, BASE)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5));
const base = {};
for (const ns of namespaces) base[ns] = leaves(readJson(join(LOCALES, BASE, `${ns}.json`)));

for (const lang of languages.filter(l => l !== BASE)) {
  for (const ns of namespaces) {
    let tr;
    try { tr = leaves(readJson(join(LOCALES, lang, `${ns}.json`))); }
    catch { fail(`${lang}/${ns}.json is missing`); continue; }
    for (const [key, en] of base[ns]) {
      if (!tr.has(key)) { fail(`${lang}/${ns}.json: missing "${key}"`); continue; }
      const v = tr.get(key);
      if (typeof v !== "string" || !v.trim()) fail(`${lang}/${ns}.json: "${key}" is empty`);
      else if (placeholders(v) !== placeholders(en)) fail(`${lang}/${ns}.json: "${key}" has {{${placeholders(v)}}}, English has {{${placeholders(en)}}}`);
    }
    for (const key of tr.keys()) if (!base[ns].has(key)) fail(`${lang}/${ns}.json: "${key}" is not in English`);
  }
}

// ── 2. Every literal key the code uses exists ────────────────────────
const plainKeys = {};
for (const ns of namespaces) {
  plainKeys[ns] = new Set([...base[ns].keys()].map(k => k.replace(/_(zero|one|two|few|many|other)$/, "")));
}
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "locales") walk(p, out); }
    else if (/\.(jsx?|mjs)$/.test(name)) out.push(p);
  }
  return out;
}
let checked = 0;
for (const file of walk(SRC)) {
  // Comment lines are examples, not calls.
  const text = readFileSync(file, "utf8").split("\n").filter(l => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  if (!/useTranslation|i18n\.t\(/.test(text)) continue;
  const declared = [...text.matchAll(/useTranslation\(\s*(?:"(\w+)")?\s*\)/g)].map(m => m[1] || "common");
  const fileNs = declared.length ? declared[0] : "common";
  // t("…") or i18n.t("…"), string literal first argument only.
  for (const m of text.matchAll(/(?<![\w$])(?:i18n\.)?t\(\s*"([^"$`]+)"/g)) {
    let [ns, key] = m[1].includes(":") ? m[1].split(":") : [fileNs, m[1]];
    if (/^i18n\.t\(/.test(m[0]) && !m[1].includes(":")) ns = "common";
    if (!plainKeys[ns]) { fail(`${relative(__dirname, file)}: "${m[1]}" names namespace "${ns}", which has no file`); continue; }
    checked++;
    if (!plainKeys[ns].has(key)) fail(`${relative(__dirname, file)}: "${m[1]}" is not in ${BASE}/${ns}.json`);
  }
}

// ── 3. Feed keys the server sends exist (module 62, Phase 3) ─────────
// parentActivityFeedService.js sends k("checkedIn") parts; HomeFeed shows
// them as parent:feed.checkedIn. The highlight birthday uses titleKey.
const FEED_SRC = join(__dirname, "../yellowdot-backend/services/parentActivityFeedService.js");
const HL_SRC   = join(__dirname, "../yellowdot-backend/services/parentHighlightsService.js");
let feedKeys = 0;
for (const file of [FEED_SRC, HL_SRC]) {
  let src;
  try { src = readFileSync(file, "utf8"); } catch { fail(`${relative(__dirname, file)} not found`); continue; }
  const used = [
    ...[...src.matchAll(/\bk\(\s*(?:[^,()]*\?\s*)?"(\w+)"(?:\s*:\s*"(\w+)")?/g)].flatMap(m => [m[1], m[2]]),
    ...[...src.matchAll(/titleKey:\s*"(\w+)"/g)].map(m => m[1]),
  ].filter(Boolean);
  for (const key of used) {
    feedKeys++;
    if (!plainKeys.parent.has(`feed.${key}`)) fail(`${relative(__dirname, file)}: feed key "${key}" is not in en/parent.json`);
  }
}
if (feedKeys < 20) fail(`expected the server's feed keys to be found, saw ${feedKeys}`);

if (errors.length) {
  console.error(`verify:i18n — ${errors.length} problem(s):`);
  for (const e of errors.slice(0, 60)) console.error("  " + e);
  if (errors.length > 60) console.error(`  …and ${errors.length - 60} more`);
  process.exit(1);
}
const total = namespaces.reduce((n, ns) => n + base[ns].size, 0);
console.log(`verify:i18n — ${languages.length} languages × ${total} keys agree; ${checked} keys used in code all exist; ${feedKeys} feed keys from the server too.`);
