/**
 * whoGrowth.js — WHO growth percentiles from the official LMS tables
 * ─────────────────────────────────────────────────────────────────────
 * data/whoGrowthLms.json holds, per month of age 0–120 and per sex, the L, M
 * and S values WHO publishes:
 *   0–60 months   WHO Child Growth Standards (2006)
 *                 weight-for-age; length-for-age to 23 months, height from 24
 *   61–120 months WHO Growth Reference (2007), weight-for-age and height-for-age
 *
 * A measurement's z-score is ((X/M)^L − 1) / (L·S), with L, M and S taken at
 * the child's exact age (linear between whole months). The value at a given
 * z is M·(1 + L·S·z)^(1/L). Pure functions: no database, no clock.
 */

const LMS = require("../data/whoGrowthLms.json");

const MAX_MONTHS = 120;
// z-scores of the percentile lines drawn on the chart.
const BAND_Z = { p3: -1.8808, p15: -1.0364, p50: 0, p85: 1.0364, p97: 1.8808 };

/** "Male", "M", "boy" → "boys"; "Female", "F", "girl" → "girls"; anything else → null. */
function sexOf(gender) {
  const g = String(gender || "").trim().toLowerCase();
  if (["m", "male", "boy", "b"].includes(g)) return "boys";
  if (["f", "female", "girl", "g"].includes(g)) return "girls";
  return null;
}

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

/** Age in months (fractional, average month 30.4375 days) on `date`; null if unknown or before birth. */
function ageInMonths(dob, date) {
  if (!isRealDate(dob) || !isRealDate(date)) return null;
  const days = (new Date(`${date}T00:00:00Z`) - new Date(`${dob}T00:00:00Z`)) / 86400000;
  if (days < 0) return null;
  return days / 30.4375;
}

function lmsAt(indicator, sex, months) {
  const table = LMS[indicator]?.[sex];
  if (!table || months == null || months < 0 || months > MAX_MONTHS) return null;
  const lo = Math.floor(months);
  const hi = Math.min(MAX_MONTHS, lo + 1);
  const f = months - lo;
  const [L0, M0, S0] = table[lo];
  const [L1, M1, S1] = table[hi];
  return [L0 + (L1 - L0) * f, M0 + (M1 - M0) * f, S0 + (S1 - S0) * f];
}

function zScore(indicator, sex, months, value) {
  const lms = lmsAt(indicator, sex, months);
  if (!lms || !(value > 0)) return null;
  const [L, M, S] = lms;
  const z = Math.abs(L) < 1e-9 ? Math.log(value / M) / S : (Math.pow(value / M, L) - 1) / (L * S);
  return Number.isFinite(z) ? z : null;
}

function valueAtZ(indicator, sex, months, z) {
  const lms = lmsAt(indicator, sex, months);
  if (!lms) return null;
  const [L, M, S] = lms;
  return Math.abs(L) < 1e-9 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L);
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 via erf); accurate to ~1e-7. */
function normalCdf(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t
    * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Percentile 0–100, one decimal; null when it cannot be worked out. */
function percentile(indicator, sex, months, value) {
  const z = zScore(indicator, sex, months, value);
  return z == null ? null : Math.round(normalCdf(z) * 1000) / 10;
}

/**
 * The chart's percentile lines, one point per month from 0 to `toMonths`
 * (capped at 120): { month, p3, p15, p50, p85, p97 } with one decimal.
 */
function bands(indicator, sex, toMonths) {
  if (!LMS[indicator]?.[sex]) return [];
  const last = Math.min(MAX_MONTHS, Math.max(0, Math.ceil(toMonths)));
  const out = [];
  for (let m = 0; m <= last; m++) {
    const row = { month: m };
    for (const [k, z] of Object.entries(BAND_Z)) row[k] = Math.round(valueAtZ(indicator, sex, m, z) * 10) / 10;
    out.push(row);
  }
  return out;
}

/** BMI to one decimal, or null unless both are given. */
function bmi(heightCm, weightKg) {
  if (!(heightCm > 0) || !(weightKg > 0)) return null;
  const m = heightCm / 100;
  return Math.round((weightKg / (m * m)) * 10) / 10;
}

module.exports = { MAX_MONTHS, BAND_Z, sexOf, ageInMonths, zScore, valueAtZ, percentile, normalCdf, bands, bmi };
