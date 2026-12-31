/**
 * staffOverviewService.js — everything the Staff Overview page shows, in one read
 * ───────────────────────────────────────────────────────────────────────────────
 * GET /api/staff/overview → who is in today, what each record is missing, what
 * needs a decision, and what is coming up in the next 30 days.
 *
 * The page is opened by the "staff-dashboard" key, but each part belongs to
 * another page (Attendance, Leave, Employees, Checklists, Training, Hiring).
 * `can` says which of those the caller may open; a part they may not open is
 * left out, never sent and hidden.
 *
 * Centres: a school has no list of its centres, so one is "known" when the
 * caller works there, when children are placed there, or when it is the
 * school's own default (`{schoolId}-main`). Staff of another known centre are
 * not shown. Staff with no centre, or one nobody knows ("Seawoods" typed for
 * "ydseawoods-main"), ARE shown and flagged: filtering them out silently is
 * why a five-person school used to read "3 staff".
 */

const { db }         = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const staffSvc       = require("./staffService");
const attendanceSvc  = require("./staffAttendanceService");
const leaveSvc       = require("./leaveService");
const roleSvc        = require("./roleService");
const timelineSvc    = require("./employeeTimelineService");
const checklistSvc   = require("./staffChecklistService");
const trainingSvc    = require("./trainingService");
const hiringSvc      = require("./hiringService");

const LOOK_AHEAD_DAYS = 30;
const LEFT = new Set(["inactive", "resigned", "terminated", "retired"]);
const ROLE_NAMES = {
  admin: "Principal", center_owner: "Centre Owner", center_admin: "Centre Admin",
  teacher: "Teacher", accountant: "Accountant", reception: "Reception",
};

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The next date on or after `today` with this month and day, or "" if the stored date is not one. */
function nextOccurrence(stored, today) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(stored || "");
  if (!m) return "";
  const on = year => {
    const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));   // 29 Feb → 1 Mar in a common year
    return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
  };
  const year = Number(today.slice(0, 4));
  const thisYear = on(year);
  return thisYear >= today ? thisYear : on(year + 1);
}

/**
 * One person's day. A check-in outranks everything: someone booked on leave
 * who came in anyway is in.
 */
function dayOf(record, onLeave) {
  const base = { attendanceId: record?.attendanceId || "", checkIn: record?.checkIn || "", checkOut: record?.checkOut || "", late: !!record?.isLate, lateBy: record?.lateBy || 0, status: record?.status || "" };
  if (record?.checkOut) return { ...base, state: "left" };
  if (record?.checkIn)  return { ...base, state: "in" };
  if (record?.status === "leave" || onLeave) return { ...base, state: "leave" };
  if (["present", "half_day", "wfh"].includes(record?.status)) return { ...base, state: record.status === "wfh" ? "wfh" : "in" };
  if (["holiday", "weekend"].includes(record?.status)) return { ...base, state: "off" };
  if (record?.status === "absent") return { ...base, state: "absent" };
  return { ...base, state: "not_in" };
}

/** "super_admin" → "Super admin", for a role with no name of its own. */
const humanise = id => { const t = String(id).replace(/_/g, " "); return t[0].toUpperCase() + t.slice(1); };

/** id => the role's name in this school. */
function roleNamer(roles) {
  const names = new Map(roles.map(r => [r.roleId, r.name]));
  return id => (id ? names.get(id) || ROLE_NAMES[id] || humanise(id) : "");
}

const has = v => !!String(v || "").trim();

/** What is missing from a record, most useful first. */
function missingFrom(s, centreIssue) {
  return [
    centreIssue && "centre",
    !has(s.role) && "role",
    !has(s.mobile) && "phone",
    !has(s.dob) && "birthday",
    !has(s.joiningDate) && "joiningDate",
    !has(s.emergencyContact?.mobile) && "emergencyContact",
  ].filter(Boolean);
}

/** Centres children are placed in. Read only when a staff record names one the caller does not work at. */
async function studentCentres(schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).select("centerId", "center").get();
  return snap.docs.map(d => d.data().centerId || d.data().center || "");
}

const dayName = p => ({ staffId: p.staffId, name: p.name });

async function overview({ schoolId, centerId = "", centres = [], can = {}, today = schoolToday() }) {
  const until  = addDays(today, LOOK_AHEAD_DAYS);
  const failed = [];
  // A part that cannot be read is reported, so an empty "Needs you" never means "we could not look".
  const part = (name, allowed, read, fallback) => (allowed
    ? read().catch(err => { console.warn(`[staffOverview] ${name}:`, err.message); failed.push(name); return fallback; })
    : Promise.resolve(fallback));

  const [all, records, leaves, roles, events, checklists, training, interviews] = await Promise.all([
    staffSvc.getAll({ schoolId, includeDeleted: !!can.records }),
    part("attendance", can.attendance, () => attendanceSvc.getAll({ schoolId, date: today }), []),
    part("leave", can.attendance || can.leave, () => leaveSvc.listRequests({ schoolId, fromDate: today }), []),
    part("roles", true, () => roleSvc.getAll(schoolId), []),
    part("changes", true, () => timelineSvc.getRecent({ schoolId, limit: 20 }), []),
    part("checklists", can.checklists, () => checklistSvc.today(schoolId), null),
    part("training", can.training, () => trainingSvc.compliance(schoolId, today), null),
    part("interviews", can.hiring, () => hiringSvc.upcomingInterviews(schoolId, today, today), []),
  ]);

  const works = s => s.active && !s.deletedAt && !LEFT.has(s.employmentStatus);
  const team = all.filter(works);

  // ── Whose centre is this ──
  const mine = [...new Set([centerId, ...centres].filter(Boolean))];
  const known = new Set([...mine, `${schoolId}-main`]);
  const checkCentres = mine.length > 0;           // a caller with no centre sees the whole school, unflagged
  if (checkCentres && (can.records ? all : team).some(s => s.centerId && !known.has(s.centerId))) {
    (await part("centres", true, () => studentCentres(schoolId), [])).filter(Boolean).forEach(c => known.add(c));
  }
  const issueOf = s => (!checkCentres ? "" : !has(s.centerId) ? "none" : known.has(s.centerId) ? "" : "unknown");

  const roleName = roleNamer(roles);

  // Newest record wins if a day was ever written twice.
  const byStaff = new Map([...records].sort((a, b) => (a.updatedAt || "").localeCompare(b.updatedAt || "")).map(r => [r.staffId, r]));
  const onLeave = new Set(leaves.filter(l => l.status === "approved" && l.fromDate <= today && l.toDate >= today).map(l => l.staffId));

  const shown = team.filter(s => issueOf(s) || !centerId || s.centerId === centerId);
  const people = shown.map(s => {
    const centreIssue = issueOf(s);
    return {
      staffId: s.staffId,
      name: s.displayName || `${s.firstName} ${s.lastName}`.trim() || s.employeeCode,
      photoUrl: s.photoUrl,
      role: s.role,
      roleName: roleName(s.role),
      classrooms: s.assignedClassrooms,
      today: can.attendance ? dayOf(byStaff.get(s.staffId), onLeave.has(s.staffId)) : null,
      ...(can.records && {
        centreIssue,
        missing: missingFrom(s, centreIssue),
        record: {
          employeeCode: s.employeeCode, email: s.email, centerId: s.centerId, mobile: s.mobile, dob: s.dob, joiningDate: s.joiningDate,
          emergencyContact: s.emergencyContact, loginStatus: s.loginStatus, employmentStatus: s.employmentStatus,
        },
      }),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  // People who no longer work here: found and brought back from the same list.
  const left = !can.records ? [] : all.filter(s => !works(s) && (!centerId || !has(s.centerId) || s.centerId === centerId || !known.has(s.centerId)))
    .map(s => ({
      staffId: s.staffId,
      name: s.displayName || `${s.firstName} ${s.lastName}`.trim() || s.employeeCode,
      photoUrl: s.photoUrl, role: s.role, roleName: roleName(s.role), classrooms: [],
      status: LEFT.has(s.employmentStatus) ? s.employmentStatus : "inactive",
      since: s.deletedAt || s.updatedAt || "",
      record: { employeeCode: s.employeeCode, email: s.email, mobile: s.mobile, joiningDate: s.joiningDate, loginStatus: s.loginStatus },
    })).sort((a, b) => a.name.localeCompare(b.name));

  const inView = new Set(people.map(p => p.staffId));
  const nameOf = new Map(people.map(p => [p.staffId, p.name]));

  // ── Needs you ──
  const needs = [];
  if (can.leave) {
    const pending = leaves.filter(l => l.status === "pending" && inView.has(l.staffId))
      .sort((a, b) => a.fromDate.localeCompare(b.fromDate));
    if (pending.length) {
      needs.push({ id: "leave", count: pending.length,
        requests: pending.slice(0, 3).map(l => ({ requestId: l.requestId, name: nameOf.get(l.staffId), leaveName: l.leaveName, fromDate: l.fromDate, toDate: l.toDate })) });
    }
  }
  if (can.records) {
    const lacking = (id, field) => {
      const list = people.filter(p => p.missing.includes(field));
      if (list.length) needs.push({ id, count: list.length, of: people.length, people: list.map(dayName) });
    };
    lacking("centre", "centre");
    lacking("role", "role");
    lacking("birthday", "birthday");
  }
  if (checklists?.totals.overdue) needs.push({ id: "checklists", count: checklists.totals.overdue });
  if (training) {
    const { expired, missing, expiring, toCheck } = training.totals;
    if (expired + missing + expiring + toCheck) needs.push({ id: "training", count: expired + missing + expiring + toCheck, expired, missing, expiring, toCheck });
  }
  if (interviews.length) {
    needs.push({ id: "interviews", count: interviews.length,
      interviews: interviews.slice(0, 3).map(i => ({ applicantName: i.applicantName, openingTitle: i.openingTitle, time: i.time })) });
  }

  // ── Coming up ──
  const comingUp = [];
  for (const s of shown) {
    const name = nameOf.get(s.staffId);
    const birthday = nextOccurrence(s.dob, today);
    if (birthday && birthday <= until) comingUp.push({ kind: "birthday", date: birthday, staffId: s.staffId, name });
    const joined = nextOccurrence(s.joiningDate, today);
    const years = joined ? Number(joined.slice(0, 4)) - Number(s.joiningDate.slice(0, 4)) : 0;
    if (joined && joined <= until && years > 0) comingUp.push({ kind: "anniversary", date: joined, staffId: s.staffId, name, years });
  }
  if (can.leave) {
    leaves.filter(l => ["approved", "pending"].includes(l.status) && l.fromDate > today && l.fromDate <= until && inView.has(l.staffId))
      .forEach(l => comingUp.push({ kind: "leave", date: l.fromDate, staffId: l.staffId, name: nameOf.get(l.staffId), days: l.days, pending: l.status === "pending" }));
  }
  comingUp.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));

  return {
    date: today,
    can: { attendance: !!can.attendance, records: !!can.records, leave: !!can.leave },
    centres: mine,
    people, left, needs, comingUp, failed,
    changes: events,
  };
}

module.exports = { LEFT, roleNamer, overview, dayOf, missingFrom, nextOccurrence };
