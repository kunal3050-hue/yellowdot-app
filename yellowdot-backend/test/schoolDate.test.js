/**
 * schoolDate.test.js — "today" is the school's day, not UTC's
 *
 * The bug this pins: `new Date().toISOString().slice(0, 10)` is the UTC date.
 * India is UTC+05:30, so from midnight until 05:30 IST it names YESTERDAY.
 * Attendance used it for the default date on reads AND writes, and the entry
 * id embeds that date — so a mark made at 1am went into the previous day's
 * document, and the teacher's app asked for the previous day's register.
 *
 * Billing hit the same thing first; billingMoney.js records that it "dated
 * every invoice raised before 05:30 IST as yesterday".
 *
 * The frontend has its own copy of this helper, because the tiers share no
 * package. They must agree — one writes the date, the other asks for it — so
 * the last test compares the two sources.
 */

const test   = require("node:test");
const assert = require("node:assert");

const { schoolToday, schoolDaysAgo, SCHOOL_TIMEZONE } = require("../utils/schoolDate");

test("the window that was broken: midnight to 05:30 IST", () => {
  // Each of these is a real instant; the question is which day the school
  // thinks it is.
  const cases = [
    ["2026-12-08T00:01:00+05:30", "2026-12-08", "one minute past midnight"],
    ["2026-12-08T01:00:00+05:30", "2026-12-08", "1am"],
    ["2026-12-08T05:29:00+05:30", "2026-12-08", "a minute before the UTC day turns"],
    ["2026-12-08T05:31:00+05:30", "2026-12-08", "a minute after"],
  ];
  for (const [iso, expected, label] of cases) {
    const d = new Date(iso);
    assert.strictEqual(schoolToday(d), expected, label);
    // And prove the old way was wrong for the first three.
    if (label !== "a minute after") {
      assert.notStrictEqual(d.toISOString().slice(0, 10), expected,
        `${label}: the UTC date should differ, or this test proves nothing`);
    }
  }
});

test("during school hours the two agree, which is why nobody noticed", () => {
  for (const hhmm of ["08:00", "10:00", "13:30", "18:00"]) {
    const d = new Date(`2026-12-08T${hhmm}:00+05:30`);
    assert.strictEqual(schoolToday(d), "2026-12-08");
    assert.strictEqual(d.toISOString().slice(0, 10), "2026-12-08");
  }
});

test("it is the school's timezone, not the machine's", () => {
  const d = new Date("2026-12-08T01:00:00+05:30");
  // Same instant, asked for in another zone: a different day, as it should be.
  assert.strictEqual(schoolToday(d, "UTC"), "2026-12-07");
  assert.strictEqual(schoolToday(d, "America/Denver"), "2026-12-07");
  assert.strictEqual(schoolToday(d), "2026-12-08");
  assert.strictEqual(SCHOOL_TIMEZONE, "Asia/Kolkata");
});

test("month and year boundaries", () => {
  // 00:30 IST on 1 January is still 31 December in UTC — the case that turned
  // "31 August" into "the 30th" for billing.
  assert.strictEqual(schoolToday(new Date("2027-01-01T00:30:00+05:30")), "2027-01-01");
  assert.strictEqual(schoolToday(new Date("2026-09-01T00:30:00+05:30")), "2026-09-01");
  assert.strictEqual(schoolDaysAgo(1, new Date("2027-01-01T00:30:00+05:30")), "2026-12-31");
});

test("schoolDaysAgo walks back whole days", () => {
  const d = new Date("2026-12-08T10:00:00+05:30");
  assert.strictEqual(schoolDaysAgo(0, d), "2026-12-08");
  assert.strictEqual(schoolDaysAgo(1, d), "2026-12-07");
  assert.strictEqual(schoolDaysAgo(7, d), "2026-12-01");
});

test("the format is what every date field stores", () => {
  assert.match(schoolToday(), /^\d{4}-\d{2}-\d{2}$/);
});

test("the frontend copy has not drifted", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const fe = path.join(__dirname, "..", "..", "yellowdot-frontend", "src", "utils", "schoolDate.js");
  if (!fs.existsSync(fe)) return;   // backend checked out alone

  const body = s => s
    .slice(s.indexOf("const SCHOOL_TIMEZONE"))
    .replace(/export /g, "")
    .replace(/module\.exports[\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim();

  assert.strictEqual(
    body(fs.readFileSync(fe, "utf8")),
    body(fs.readFileSync(require.resolve("../utils/schoolDate"), "utf8")),
    "the two copies of schoolDate have drifted — the app will ask for a different day than the server writes",
  );
});
