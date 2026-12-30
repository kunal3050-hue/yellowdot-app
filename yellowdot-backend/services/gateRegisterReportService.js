/**
 * gateRegisterReportService.js — Report Center · Gate register log
 * ─────────────────────────────────────────────────────────────────────
 * One row per child per day: when they came in and who brought them, when
 * they left and who collected them, how that collector was cleared, which
 * staff member recorded each step, and the register's verdict for the day.
 * Read-only, built from the records the Gate Register already keeps:
 *
 *   parentAttendance  the gate events (Check_In / Check_Out): who, relation,
 *                     gate, method, the staff account that recorded it
 *   pickupLogs        type "history": how a collector was cleared (on the
 *                     pickup list, or approved by the parent that day)
 *   attendance        the register: Present / Late / Absent, and times for a
 *                     child marked there without passing the gate
 *
 * Times come from the stored ISO timestamps, shown in the school's time
 * zone. The events' own `time` field is the server's clock, which is UTC in
 * production, so it is never used.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday, SCHOOL_TIMEZONE } = require("../utils/schoolDate");
const { ReportError, resolveRange } = require("./reportCenterService");

const byName = (a, b) => String(a || "").localeCompare(String(b || ""));

/** "09:05" in the school's time zone, from an ISO timestamp. */
function clock(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: SCHOOL_TIMEZONE });
}

/** The register stores a UTC "HH:MM:SS" with the date; make it a real instant. */
function registerInstant(date, hms, at) {
  if (at) return at;
  if (!date || !/^\d{2}:\d{2}/.test(hms || "")) return "";
  return `${date}T${hms.length === 5 ? `${hms}:00` : hms.slice(0, 8)}Z`;
}

const minutesBetween = (a, b) => {
  const ms = new Date(b) - new Date(a);
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60000) : null;
};

/** How the child came through the gate, in words. */
function methodOf(e) {
  if (e.parentName === "QR badge" || e.attendanceMethod === "QR") return "Badge scan";
  if (e.attendanceMethod === "Manual" || e.attendanceMethod === "Register") return "Register";
  return "At the gate";
}

const CLEARED = {
  Authorized: "On pickup list",
  Parent_Approved: "Approved by parent",
};

async function namesOf(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  const docs = await Promise.all(unique.map(id => db.collection("users").doc(id).get().catch(() => null)));
  const out = {};
  docs.forEach((d, i) => {
    const data = d && d.exists ? d.data() : null;
    out[unique[i]] = data ? (data.name || data.displayName || data.email || "") : "";
  });
  return out;
}

/**
 * The log for `from`..`to` (default: this month so far), optionally one class
 * or one child. Rows are oldest day first, then class, then child.
 */
async function gateRegister(schoolId, { from, to, class: cls, studentId, centerId } = {}) {
  const range = resolveRange({ from, to });
  const perDay = (name, extra = q => q) => Promise.all(range.days.map(day =>
    extra(db.collection(name).where("schoolId", "==", schoolId).where("date", "==", day)).get()));

  // Equality filters only, one query per day: no composite index needed.
  const [gateSnaps, registerSnaps, pickupSnaps] = await Promise.all([
    perDay("parentAttendance"),
    perDay("attendance"),
    perDay("pickupLogs", q => q.where("type", "==", "history")),
  ]);

  const keep = r => (!cls || r.class === cls) && (!studentId || r.studentId === studentId) &&
    (!centerId || !r.centerId || r.centerId === centerId);

  const events = gateSnaps.flatMap(s => s.docs)
    .filter(d => !d.data().undoneAt)
    .map(d => {
      const x = d.data();
      return {
        date: x.date || "", studentId: x.studentId || "", studentName: x.studentName || "",
        class: x.studentClass || "", centerId: x.centerId || x.center || "",
        action: x.action || "", who: x.parentName || "", relation: x.relation || "",
        gate: x.gate || "", attendanceMethod: x.attendanceMethod || "", parentName: x.parentName || "",
        at: x.createdAt || "", by: x.createdBy || "",
      };
    })
    .filter(keep)
    .sort((a, b) => byName(a.at, b.at));

  const register = registerSnaps.flatMap(s => s.docs).map(d => {
    const x = d.data();
    return {
      date: x.date || "", studentId: x.studentId || "", studentName: x.studentName || "",
      class: x.class || "", centerId: x.centerId || x.center || "", status: x.status || "",
      inAt: registerInstant(x.date, x.checkIn, x.checkInAt), outAt: registerInstant(x.date, x.checkOut, x.checkOutAt),
      by: x.markedBy || "",
    };
  }).filter(keep);

  const pickups = pickupSnaps.flatMap(s => s.docs).map(d => d.data())
    .filter(p => !studentId || p.studentId === studentId)
    .sort((a, b) => byName(a.createdAt, b.createdAt));

  const rows = new Map();
  const rowFor = (src) => {
    const key = `${src.date}|${src.studentId}`;
    if (!rows.has(key)) {
      rows.set(key, {
        date: src.date, studentId: src.studentId, studentName: src.studentName, class: src.class,
        status: "", inAt: "", broughtBy: "", broughtRelation: "", inMethod: "", inBy: "",
        outAt: "", collectedBy: "", collectedRelation: "", cleared: "", outBy: "",
        gate: "", events: 0,
      });
    }
    const row = rows.get(key);
    if (!row.studentName && src.studentName) row.studentName = src.studentName;
    if (!row.class && src.class) row.class = src.class;
    return row;
  };

  // First check-in and last check-out of the day; anything else is counted.
  for (const e of events) {
    const row = rowFor(e);
    row.events++;
    if (/in/i.test(e.action) && !/out/i.test(e.action)) {
      if (!row.inAt) {
        Object.assign(row, {
          inAt: e.at, broughtBy: e.parentName === "QR badge" ? "" : e.who,
          broughtRelation: e.parentName === "QR badge" ? "" : e.relation,
          inMethod: methodOf(e), inBy: e.by, gate: e.gate || row.gate,
        });
      }
    } else if (/out/i.test(e.action)) {
      Object.assign(row, { outAt: e.at, collectedBy: e.who, collectedRelation: e.relation, outBy: e.by, gate: row.gate || e.gate });
    }
  }

  // The register: the day's verdict, and times for a child marked only there.
  for (const r of register) {
    const row = rowFor(r);
    row.status = r.status;
    if (!row.inAt && r.inAt && ["Present", "Late"].includes(r.status)) {
      Object.assign(row, { inAt: r.inAt, inMethod: "Register", inBy: r.by });
    }
    if (!row.outAt && r.outAt) row.outAt = r.outAt;
  }

  // How each collector was cleared: the latest pickup record that day.
  for (const p of pickups) {
    const row = rows.get(`${p.date}|${p.studentId}`);
    if (!row || !row.outAt) continue;
    row.cleared = CLEARED[p.approvalStatus] || p.approvalStatus || "";
    if (!row.collectedBy && p.pickupName) row.collectedBy = p.pickupName;
    row.outByName = p.verifiedBy || "";
  }

  const staff = await namesOf([...rows.values()].flatMap(r => [r.inBy, r.outBy]));
  const today = schoolToday();

  const out = [...rows.values()].map(r => {
    const status = r.status || (r.inAt ? "Present" : "");
    const here = ["Present", "Late"].includes(status) && r.inAt;
    return {
      date: r.date,
      studentId: r.studentId,
      studentName: r.studentName || r.studentId,
      class: r.class,
      status: status || "Not marked",
      inTime: clock(r.inAt),
      broughtBy: r.broughtBy,
      broughtRelation: r.broughtRelation,
      inMethod: r.inAt ? r.inMethod || "At the gate" : "",
      inBy: staff[r.inBy] || "",
      outTime: clock(r.outAt),
      collectedBy: r.collectedBy,
      collectedRelation: r.collectedRelation,
      cleared: r.cleared,
      outBy: r.outByName || staff[r.outBy] || "",
      gate: r.gate,
      minutes: r.inAt && r.outAt ? minutesBetween(r.inAt, r.outAt) : null,
      // A child who came in and was never checked out, on a day that is over:
      // the one row a safeguarding audit looks for first.
      noCheckout: Boolean(here && !r.outAt && r.date < today),
      moreEvents: Math.max(0, r.events - 2),
    };
  }).sort((a, b) => byName(a.date, b.date) || byName(a.class, b.class) || byName(a.studentName, b.studentName));

  const count = f => out.filter(f).length;
  return {
    from: range.from, to: range.to,
    classes: [...new Set(out.map(r => r.class).filter(Boolean))].sort(byName),
    totals: {
      days: new Set(out.map(r => r.date)).size,
      children: new Set(out.map(r => r.studentId)).size,
      rows: out.length,
      checkIns: count(r => r.inTime),
      checkOuts: count(r => r.outTime),
      late: count(r => r.status === "Late"),
      absent: count(r => r.status === "Absent"),
      parentApproved: count(r => r.cleared === "Approved by parent"),
      noCheckout: count(r => r.noCheckout),
    },
    rows: out,
  };
}

/** "6h 05m", or "" when either time is missing. */
function duration(minutes) {
  if (minutes === null || minutes === undefined) return "";
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** The CSV: every column the PDF has, plus gate and method, one row per child per day. */
const TABLE = {
  pick: r => r.rows.map(x => ({ ...x, atSchool: duration(x.minutes), flag: x.noCheckout ? "No check-out recorded" : "" })),
  cols: [
    ["date", "Date"], ["studentName", "Child"], ["class", "Class"], ["status", "Status"],
    ["inTime", "In"], ["broughtBy", "Brought by"], ["broughtRelation", "Relation"], ["inMethod", "How"], ["inBy", "Checked in by"],
    ["outTime", "Out"], ["collectedBy", "Collected by"], ["collectedRelation", "Relation"], ["cleared", "Cleared as"], ["outBy", "Checked out by"],
    ["gate", "Gate"], ["atSchool", "At school"], ["flag", "Flag"],
  ],
};

module.exports = { gateRegister, duration, clock, ReportError, TABLE };
