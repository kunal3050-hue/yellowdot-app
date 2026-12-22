// Module 62 — parent alerts in each parent's language (services/notificationText.js).
// Pure: no Firestore. The catalogs live in locales/notifications/<lang>.json.
const test   = require("node:test");
const assert = require("node:assert/strict");
const fs     = require("fs");
const path   = require("path");
const { text, render, localise, CATALOG } = require("../services/notificationText");
const { LANGUAGE_CODES } = require("../config/languages");

const placeholders = s => (String(s).match(/\{\{\s*\w+(\|\w+)?\s*\}\}/g) || []).map(p => p.replace(/\s/g, "")).sort().join(",");

test("every language has every alert English has, with the same placeholders", () => {
  const en = CATALOG.en.alerts;
  for (const lang of LANGUAGE_CODES.filter(l => l !== "en")) {
    const own = CATALOG[lang].alerts;
    assert.deepEqual(Object.keys(own).sort(), Object.keys(en).sort(), `${lang}: alert keys`);
    for (const [key, fields] of Object.entries(en)) {
      assert.deepEqual(Object.keys(own[key]).sort(), Object.keys(fields).sort(), `${lang}.${key}: fields`);
      for (const [field, tpl] of Object.entries(fields)) {
        assert.ok(own[key][field].trim(), `${lang}.${key}.${field} is empty`);
        assert.equal(placeholders(own[key][field]), placeholders(tpl), `${lang}.${key}.${field}: placeholders`);
      }
    }
  }
});

test("every template key the code uses exists", () => {
  const root = path.join(__dirname, "..");
  const files = ["server.js", ...["controllers", "routes", "services"].flatMap(dir =>
    fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(".js")).map(f => `${dir}/${f}`))];
  let seen = 0;
  for (const file of files) {
    const src = fs.readFileSync(path.join(root, file), "utf8");
    if (!/require\("\.\.?\/(services\/)?notificationText"\)/.test(src)) continue;
    for (const m of src.matchAll(/\btext\(\s*"(\w+)"/g)) {
      seen++;
      assert.ok(CATALOG.en.alerts[m[1]], `${file}: unknown alert template "${m[1]}"`);
    }
    // Ternaries: text(cond ? "a" : "b", …)
    for (const m of src.matchAll(/\btext\([^,"]*\?\s*"(\w+)"\s*:\s*"(\w+)"/g)) {
      for (const key of [m[1], m[2]]) { seen++; assert.ok(CATALOG.en.alerts[key], `${file}: unknown alert template "${key}"`); }
    }
  }
  assert.ok(seen > 40, `expected the alert call sites to be found, saw ${seen}`);
});

test("text() keeps today's English and records the template", () => {
  const t = text("checkedIn", { name: "Aarav", time: "9:05 am" });
  assert.equal(t.title, "Aarav arrived at school");
  assert.equal(t.message, "Aarav checked in at 9:05 am.");
  assert.deepEqual(t.template, { key: "checkedIn", params: { name: "Aarav", time: "9:05 am" } });
  assert.throws(() => text("noSuchAlert"), /Unknown alert template/);
});

test("renders in the parent's language, with names and times as given", () => {
  const { template } = text("checkedIn", { name: "Aarav", time: "9:05 am" });
  const hi = render("hi", template.key, template.params);
  assert.match(hi.title, /^Aarav /);
  assert.match(hi.message, /9:05 am/);
  assert.notEqual(hi.title, "Aarav arrived at school");
});

test("stored English words are translated; unknown ones are shown as stored", () => {
  assert.match(render("mr", "careLogged", { name: "A", care: "Diaper Change", emoji: "🔵" }).title, /— (?!Diaper Change)/);
  assert.equal(render("mr", "careLogged", { name: "A", care: "Nail trim", emoji: "🩺" }).title, "A — Nail trim");
});

test("dates follow the language, digits stay 0–9", () => {
  const en = render("en", "feeReminder", { name: "A", amount: "₹500", dueDate: "2026-12-26" });
  assert.equal(en.title, "Fee due on 26 Dec");
  const mr = render("mr", "feeReminder", { name: "A", amount: "₹500", dueDate: "2026-12-26" });
  assert.match(mr.title, /26/);
  assert.doesNotMatch(mr.title, /Dec|[०-९]/);
});

test("variants and counts pick the right sentence", () => {
  assert.equal(render("en", "napEnded", { name: "A", from: "1:00", to: "2:00", minutes: 60, _variant: "duration" }).message,
    "A slept from 1:00 to 2:00 (60 min).");
  assert.equal(render("en", "napEnded", { name: "A", from: "1:00", to: "2:00" }).message, "A slept from 1:00 to 2:00.");
  assert.equal(render("en", "newMemory", { name: "A" }).message, "A new classroom memory has been added for A.");
  assert.equal(render("en", "newMemory", { name: "A", count: 3 }).message, "3 new memories have been added for A.");
});

test("a doc is re-worded on read; English and old docs are left alone", () => {
  const doc = { title: "Aarav arrived at school", message: "x", templateKey: "checkedIn", templateParams: { name: "Aarav", time: "9:05 am" } };
  assert.equal(localise(doc, "en"), doc);
  assert.notEqual(localise(doc, "gu").title, doc.title);
  const old = { title: "Old alert", message: "Before templates" };
  assert.equal(localise(old, "hi"), old);
  // A key a later version removed falls back to the stored English.
  assert.equal(localise({ ...doc, templateKey: "goneNow" }, "hi").title, "Aarav arrived at school");
});

test("every language has the words used when a name is missing", () => {
  for (const lang of LANGUAGE_CODES) {
    assert.deepEqual(Object.keys(CATALOG[lang].words || {}).sort(), Object.keys(CATALOG.en.words).sort(), `${lang}: words`);
  }
});

test("staff alerts: variants, missing names, translated values and dates", () => {
  assert.deepEqual(text("staffIncidentReported", { incidentType: "Minor Fall", location: "Playground", _variant: "critical_by", by: "Asha" }).title,
    "Minor Fall: a child");
  assert.equal(render("en", "staffIncidentReported", { incidentType: "Bump", child: "Aarav", location: "Classroom", _variant: "high_by", by: "Asha" }).message,
    "High severity. Classroom. Reported by Asha.");
  const hi = render("hi", "staffIncidentReported", { incidentType: "Bump", location: "Playground" });
  assert.notEqual(hi.title, "Bump: a child");
  assert.ok(!hi.message.includes("Playground"), "location is translated");
  assert.equal(render("en", "staffLeaveApproved", { leave: "Sick leave", fromDate: "2026-12-24", toDate: "2026-12-26", _variant: "range_comment", comment: "Get well" }).message,
    "Sick leave, 24 Dec to 26 Dec. \u201cGet well\u201d");
  assert.equal(render("en", "staffVisitorArrived", { who: "Ravi", purpose: "Tour", count: 2 }).message, "Ravi with 2 others is at reception: Tour");
  assert.equal(render("en", "staffVisitorArrived", { who: "Ravi", purpose: "Tour", _variant: "alone" }).message, "Ravi is at reception: Tour");
  assert.equal(render("en", "staffChatMessage", { _variant: "photo" }).title, "a parent \u00b7 a child's parent");
});
