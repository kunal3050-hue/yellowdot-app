/**
 * visitorReportService.js — Report Center · Visitor register
 * ─────────────────────────────────────────────────────────────────────
 * Every visit whose school day falls in the period, oldest first: when they
 * came and left, who they were and from where, why, who they came to see,
 * how many came, the badge, the phone, which desk staff signed them in and
 * out, and the host's remarks. Read-only, from visitorLog (visitorService.js
 * writes it).
 *
 * Bookings nobody came for and cancelled visits stay in the register, marked,
 * because "who was expected and did not come" is part of the record. A visitor
 * still on site from a day that is over never signed out: the row an audit
 * looks for first.
 *
 * Only "==" queries, one per day: no composite index needed.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday, SCHOOL_TIMEZONE } = require("../utils/schoolDate");
const { ReportError, resolveRange } = require("./reportCenterService");

/** Short enough for one line of the PDF; the keys are visitorService.TYPES. */
const TYPE_LABELS = {
  vendor: "Vendor", prospective_parent: "Prospective parent", inspector: "Inspector",
  service: "Service", delivery: "Delivery", guest: "Guest", other: "Other",
};

/** "09:05" in the school's time zone, from an ISO timestamp. */
function clock(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: SCHOOL_TIMEZONE });
}

/** What happened to the visit, in one word the register can show. */
function outcomeOf(v, today) {
  if (v.status === "cancelled") return "Cancelled";
  if (v.status === "expected") return v.day < today ? "Did not come" : "Expected";
  if (v.status === "on_site") return v.day < today ? "Never signed out" : "On site";
  return "Signed out";
}

/**
 * The register for `from`..`to` (default: this month so far), optionally one
 * visitor type. Rows are oldest day first, then by time.
 */
async function visitorRegister(schoolId, { from, to, type, centerId } = {}) {
  const range = resolveRange({ from, to });
  const today = schoolToday();
  const snaps = await Promise.all(range.days.map(day =>
    db.collection("visitorLog").where("schoolId", "==", schoolId).where("day", "==", day).get()));

  const rows = snaps.flatMap(s => s.docs).map(d => {
    const v = d.data();
    const visitorType = TYPE_LABELS[v.visitorType] ? v.visitorType : "other";
    const outcome = outcomeOf({ status: v.status || "expected", day: v.day || "" }, today);
    const came = Boolean(v.signedInAt);
    const pending = v.remarksState === "pending";
    return {
      id: d.id,
      date: v.day || "",
      centerId: v.centerId || "",
      status: v.status || "expected",
      outcome,
      name: v.name || "",
      company: v.company || "",
      visitorType,
      type: TYPE_LABELS[visitorType],
      purpose: v.purpose || "",
      hostName: v.hostName || "",
      partySize: Number(v.partySize) || 1,
      badgeNumber: v.badgeNumber || "",
      phone: v.phone || "",
      vehicleNumber: v.vehicleNumber || "",
      expectedTime: v.expectedTime || "",
      inTime: clock(v.signedInAt),
      outTime: clock(v.signedOutAt),
      inBy: v.signedInByName || "",
      outBy: v.signedOutByName || "",
      bookedBy: v.createdByName || "",
      cancelledBy: v.cancelledByName || "",
      came,
      remarks: v.remarks || "",
      remarksBy: v.remarksByName || "",
      // Waiting for the host's remarks (visitorService sets "pending" at sign-out).
      remarksPending: pending,
      neverSignedOut: outcome === "Never signed out",
      sortAt: v.signedInAt || `${v.day || ""}T${v.expectedTime || "23:59"}`,
    };
  })
    .filter(r => (!type || r.visitorType === type) && (!centerId || !r.centerId || r.centerId === centerId));

  // Oldest day first; within a day by the time they came (or were booked for).
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.sortAt.localeCompare(b.sortAt));
  rows.forEach(r => { delete r.sortAt; });

  const count = f => rows.filter(f).length;
  return {
    from: range.from, to: range.to,
    types: Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
    totals: {
      days: new Set(rows.filter(r => r.came).map(r => r.date)).size,
      visits: count(r => r.came),
      people: rows.filter(r => r.came).reduce((t, r) => t + r.partySize, 0),
      onSite: count(r => r.outcome === "On site"),
      expected: count(r => r.outcome === "Expected"),
      didNotCome: count(r => r.outcome === "Did not come"),
      cancelled: count(r => r.outcome === "Cancelled"),
      remarksPending: count(r => r.remarksPending),
      neverSignedOut: count(r => r.neverSignedOut),
    },
    rows,
  };
}

/** The CSV: everything the PDF has, plus the vehicle and who booked it. */
const TABLE = {
  pick: r => r.rows.map(x => ({ ...x, flag: x.neverSignedOut ? "Never signed out" : x.remarksPending ? "Remarks pending" : "" })),
  cols: [
    ["date", "Date"], ["inTime", "In"], ["outTime", "Out"], ["name", "Visitor"], ["company", "Company"],
    ["type", "Type"], ["purpose", "Purpose"], ["hostName", "To see"], ["partySize", "People"],
    ["badgeNumber", "Badge"], ["phone", "Phone"], ["vehicleNumber", "Vehicle"],
    ["inBy", "Signed in by"], ["outBy", "Signed out by"], ["outcome", "Outcome"], ["expectedTime", "Booked for"],
    ["bookedBy", "Booked by"], ["remarks", "Remarks"], ["remarksBy", "Remarks by"], ["flag", "Flag"],
  ],
};

module.exports = { visitorRegister, TYPE_LABELS, ReportError, TABLE };
