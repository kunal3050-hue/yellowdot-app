/**
 * schoolDate — "what day is it at the school?"
 * ─────────────────────────────────────────────────────────────────────────────
 * `new Date().toISOString().slice(0, 10)` is the UTC date, not the school's.
 * India is UTC+05:30, so between midnight and 05:30 IST it names YESTERDAY.
 *
 * Billing learned this the hard way and says so in billingMoney.js: it "dated
 * every invoice raised before 05:30 IST as yesterday". Attendance had the same
 * bug - a teacher opening the app at 1am was shown, and would have written to,
 * the previous day's register.
 *
 * Pinned to the timezone rather than read from the process. The container does
 * currently set TZ=Asia/Kolkata, so server-local would work today, but that is
 * one `docker run` away from silently shifting every date by a day. The
 * browser has no such setting at all: a teacher whose phone is on the wrong
 * zone must still query the day the server wrote.
 *
 * Twinned with yellowdot-frontend/src/utils/schoolDate.js. The two must agree,
 * because one writes the date and the other asks for it.
 */

const SCHOOL_TIMEZONE = "Asia/Kolkata";

/** Today at the school, as "YYYY-MM-DD". `timeZone` is for tests. */
function schoolToday(d = new Date(), timeZone = SCHOOL_TIMEZONE) {
  // en-CA formats as YYYY-MM-DD, which is what every date field here stores.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}

/** The school day `n` days before today. */
function schoolDaysAgo(n, d = new Date(), timeZone = SCHOOL_TIMEZONE) {
  return schoolToday(new Date(d.getTime() - n * 86400000), timeZone);
}

module.exports = { SCHOOL_TIMEZONE, schoolToday, schoolDaysAgo };
