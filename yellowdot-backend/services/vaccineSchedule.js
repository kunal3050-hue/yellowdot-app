/**
 * vaccineSchedule.js — the IAP schedule and when each dose falls due
 * ─────────────────────────────────────────────────────────────────────
 * The doses below follow the Indian Academy of Pediatrics (IAP) immunisation
 * schedule for birth to six years. A school switches doses off (a vaccine it
 * does not track) and adds its own; that is stored per school in
 * vaccineSchedules/{schoolId} = { off: [code], custom: [{ code, name, atMonths, note }] }.
 *
 * Due date: date of birth plus `weeks` (× 7 days) or `months` (calendar months).
 * A dose not recorded is:
 *   upcoming  more than DUE_SOON_DAYS before its due date
 *   due       from DUE_SOON_DAYS before to OVERDUE_AFTER_DAYS after
 *   overdue   later than that
 * Pure functions: no database, no clock.
 */

const DUE_SOON_DAYS      = 7;
const OVERDUE_AFTER_DAYS = 28;

const D = (code, name, at, group, optional = false) => ({ code, name, ...at, group, optional });
const w = n => ({ weeks: n });
const m = n => ({ months: n });

/**
 * IAP 2023 (ACVIP), birth to six years. `optional` marks vaccines IAP
 * recommends but the government programme does not give free, so parents may
 * choose not to; they are still reminded until they mark the dose skipped.
 */
const IAP_DOSES = [
  D("bcg",    "BCG",                         w(0),  "At birth"),
  D("opv0",   "OPV 0",                       w(0),  "At birth"),
  D("hepb1",  "Hepatitis B 1",               w(0),  "At birth"),
  D("dtp1",   "DTwP/DTaP 1",                 w(6),  "6 weeks"),
  D("ipv1",   "IPV 1",                       w(6),  "6 weeks"),
  D("hib1",   "Hib 1",                       w(6),  "6 weeks"),
  D("hepb2",  "Hepatitis B 2",               w(6),  "6 weeks"),
  D("rota1",  "Rotavirus 1",                 w(6),  "6 weeks"),
  D("pcv1",   "PCV 1",                       w(6),  "6 weeks"),
  D("dtp2",   "DTwP/DTaP 2",                 w(10), "10 weeks"),
  D("ipv2",   "IPV 2",                       w(10), "10 weeks"),
  D("hib2",   "Hib 2",                       w(10), "10 weeks"),
  D("hepb3",  "Hepatitis B 3",               w(10), "10 weeks"),
  D("rota2",  "Rotavirus 2",                 w(10), "10 weeks"),
  D("pcv2",   "PCV 2",                       w(10), "10 weeks"),
  D("dtp3",   "DTwP/DTaP 3",                 w(14), "14 weeks"),
  D("ipv3",   "IPV 3",                       w(14), "14 weeks"),
  D("hib3",   "Hib 3",                       w(14), "14 weeks"),
  D("hepb4",  "Hepatitis B 4",               w(14), "14 weeks"),
  D("rota3",  "Rotavirus 3",                 w(14), "14 weeks"),
  D("pcv3",   "PCV 3",                       w(14), "14 weeks"),
  D("opv1",   "OPV 1",                       m(6),  "6 months"),
  D("tcv",    "Typhoid conjugate",           m(6),  "6 months", true),
  D("flu1",   "Influenza 1",                 m(6),  "6 months", true),
  D("flu2",   "Influenza 2",                 m(7),  "7 months", true),
  D("mmr1",   "MMR 1",                       m(9),  "9 months"),
  D("opv2",   "OPV 2",                       m(9),  "9 months"),
  D("hepa1",  "Hepatitis A 1",               m(12), "12 months", true),
  D("pcvb",   "PCV booster",                 m(12), "12 months"),
  D("mmr2",   "MMR 2",                       m(15), "15 months"),
  D("var1",   "Varicella 1",                 m(15), "15 months", true),
  D("dtpb1",  "DTwP/DTaP booster 1",         m(16), "16–18 months"),
  D("ipvb1",  "IPV booster 1",               m(16), "16–18 months"),
  D("hibb1",  "Hib booster",                 m(16), "16–18 months"),
  D("hepa2",  "Hepatitis A 2",               m(18), "18 months", true),
  D("var2",   "Varicella 2",                 m(18), "18 months", true),
  D("flu3",   "Influenza (yearly, age 2)",   m(24), "2 years", true),
  D("flu4",   "Influenza (yearly, age 3)",   m(36), "3 years", true),
  D("dtpb2",  "DTwP/DTaP booster 2",         m(48), "4–6 years"),
  D("opv3",   "OPV 3",                       m(48), "4–6 years"),
  D("mmr3",   "MMR 3",                       m(48), "4–6 years"),
  D("flu5",   "Influenza (yearly, age 4)",   m(48), "4–6 years", true),
  D("flu6",   "Influenza (yearly, age 5)",   m(60), "5 years", true),
];
const IAP_CODES = new Set(IAP_DOSES.map(d => d.code));

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

/**
 * A stored date of birth as "YYYY-MM-DD", or "" when it cannot be read.
 * The student wizard saves ISO dates; older records and imports hold
 * DD-MM-YYYY or DD/MM/YYYY (day first, as written in India).
 */
function normaliseDob(dob) {
  const v = String(dob || "").trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let iso = m ? `${m[1]}-${m[2]}-${m[3]}` : "";
  if (!iso) {
    m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return isRealDate(iso) ? iso : "";
}

function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Calendar months; a day the month lacks (31 Jan + 1) lands on its last day. */
function addMonths(date, n) {
  const [y, mo, d] = date.split("-").map(Number);
  const total = (mo - 1) + n;
  const ty = y + Math.floor(total / 12);
  const tm = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ty, tm, Math.min(d, last))).toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
}

function dueDateOf(dose, dob) {
  if (!isRealDate(dob)) return "";
  if (dose.weeks != null) return addDays(dob, dose.weeks * 7);
  return addMonths(dob, dose.months || 0);
}

function ageLabel(dose) {
  if (dose.group) return dose.group;
  const n = dose.months || 0;
  if (n === 0) return "At birth";
  if (n % 12 === 0) return `${n / 12} year${n === 12 ? "" : "s"}`;
  return `${n} months`;
}

/** The school's schedule: IAP doses not switched off, then its own, in due order. */
function effectiveSchedule(settings = {}) {
  const off = new Set(Array.isArray(settings.off) ? settings.off : []);
  const custom = (Array.isArray(settings.custom) ? settings.custom : [])
    .filter(c => c && c.code && c.name)
    .map(c => ({
      code: c.code, name: c.name, months: Number(c.atMonths) || 0, note: c.note || "",
      group: "", optional: false, custom: true,
    }));
  const all = [...IAP_DOSES.filter(d => !off.has(d.code)).map(d => ({ ...d, custom: false })), ...custom];
  const atDays = d => (d.weeks != null ? d.weeks * 7 : (d.months || 0) * 30.4375);
  return all
    .map((d, i) => ({ ...d, group: d.group || ageLabel(d), _i: i }))
    .sort((a, b) => atDays(a) - atDays(b) || a._i - b._i)
    .map(({ _i, ...d }) => d);
}

/**
 * Status of one dose for a child. `record` is the stored record or null;
 * a rejected record counts as not recorded.
 */
function doseStatus(dose, dob, record, today) {
  const dueDate = dueDateOf(dose, dob);
  if (record && record.status !== "rejected") {
    if (record.status === "declined") return { dueDate, status: "declined" };
    return { dueDate, status: record.status === "verified" ? "verified" : "reported" };
  }
  if (!dueDate) return { dueDate: "", status: "unknown" };
  const d = daysBetween(dueDate, today);           // > 0: past due date
  if (d < -DUE_SOON_DAYS) return { dueDate, status: "upcoming" };
  if (d <= OVERDUE_AFTER_DAYS) return { dueDate, status: "due" };
  return { dueDate, status: "overdue" };
}

module.exports = {
  DUE_SOON_DAYS, OVERDUE_AFTER_DAYS, IAP_DOSES, IAP_CODES,
  isRealDate, normaliseDob, addDays, addMonths, daysBetween, dueDateOf, effectiveSchedule, doseStatus,
};
