/**
 * widgets.js — Widget Registry entries
 * ─────────────────────────────────────────────────────────────────────
 * PLATFORM ARCHITECTURE §3
 *
 * Every widget below reads through services already registered in §5A, which
 * means every one of these reuses an endpoint the app already calls. No new
 * API surface was added for the Dashboard (§10 — reuse before adding).
 *
 * Adding a widget is one entry here. It requires no change to Dashboard.jsx,
 * the engine, navigation, or permissions — that is the acceptance test for §3.
 */
import {
  CalendarCheck, Car, Cake, AlertTriangle, Heart, MessageCircle,
} from "lucide-react";
import { defineWidget } from "./defineWidget.js";

const todayISO = () => new Date().toISOString().slice(0, 10);

/**
 * A card's subtitle: the English, plus a staff.json → widgets.sub key and its
 * values so the staff phone can word it in the reader's language. Kept as data
 * because this file also runs under Node (verify:registry), without i18n.
 */
const say = (sub, key, params) => ({ sub, subKey: key, subParams: params });

/** Both /students envelope shapes → array. Mirrors studentService.unwrapStudents. */
const asStudents = raw => (Array.isArray(raw) ? raw : raw?.students || []);

/** DOB arrives as dd/mm/yyyy or ISO, exactly as LiveDashboard already parses it. */
function parseDOB(dob) {
  if (!dob) return null;
  const iso = dob.includes("/") ? dob.split("/").reverse().join("-") : dob;
  const d = new Date(iso);
  return isNaN(d) ? null : d;
}

/**
 * "12 Dec" — the holiday card's date style, minus the year. Built on a leap
 * year so 29 Feb formats as itself rather than rolling into March.
 */
const fmtMonthDay = (month, day) =>
  new Date(2000, month, day).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/**
 * A staff birthday is marked, a child's is not. Without this the card would
 * read as if a teacher were one of the children — the two lists are merged by
 * date, so there is otherwise nothing to tell them apart.
 */
const label = e => (e.staff ? `${e.name} (Staff)` : e.name);

/**
 * Whole days from today until the next occurrence of this DOB — 0 when it is
 * today. The birth year is ignored: a DOB's "next occurrence" is this year's
 * anniversary, or next year's once this year's has passed. Both sides are
 * local midnight, so the result never drifts with the time of day.
 */
function daysUntilDate(month, day, today) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let next = new Date(t.getFullYear(), month, day);
  if (next < t) next = new Date(t.getFullYear() + 1, month, day);
  return Math.round((next - t) / 86400000);
}

/**
 * "3d" — the countdown, short enough for the stat/meta slot. It goes there
 * rather than into the subtitle because the subtitle is a single ellipsised
 * line: a long child name would otherwise push the countdown out of view,
 * losing the one thing the card is there to say.
 */
const untilLabel = days => `${days}d`;

// ── Attendance ────────────────────────────────────────────────────────────────
export const attendanceToday = defineWidget({
  id: "attendance-today",
  title: "Attendance",
  description: "Children present today",
  icon: CalendarCheck,
  moduleId: "attendance",
  capability: "attendance.view",
  featureFlag: "ATTENDANCE",
  priority: 10,
  destination: "/child-presence",
  layouts: ["stat"],
  reads: {
    summary:  { service: "attendance", read: "summary", args: () => ({ date: todayISO() }) },
    students: { service: "students",   read: "listRaw" },
  },
  select: ({ summary, students }) => {
    const total   = asStudents(students).length || null;
    const present = summary?.success ? (summary.summary?.present ?? null) : null;
    if (present == null) return { value: "—", ...say("Not available", "notAvailable") };
    const pct = total ? Math.round((present / total) * 100) : null;
    return {
      value: total ? `${present}/${total}` : String(present),
      ...(pct == null ? say("Present today", "presentToday") : say(`${pct}% present`, "pctPresent", { pct })),
      tone:  pct == null ? "neutral" : pct >= 85 ? "good" : pct >= 70 ? "warn" : "bad",
    };
  },
  emptyState: "No students enrolled yet",
});

// ── Care & hygiene ────────────────────────────────────────────────────────────
// D3, Dashboard experience review (2026-07-31): Care & Hygiene had a task
// provider (careHygienePending, C3) but no widget — unlike Attendance, which
// has both, by design, as two views of the same data ("what's the state" vs
// "what needs doing"). Mirrors attendanceToday's shape exactly and reuses the
// care_hygiene.summary read C3 already registered — no new backend surface.
export const careHygieneToday = defineWidget({
  id: "care-hygiene-today",
  title: "Care & Hygiene",
  description: "Children logged today",
  icon: Heart,
  moduleId: "care_hygiene",
  capability: "care_hygiene.view",
  featureFlag: "DAILY_CARE",
  priority: 25,
  destination: "/care-hygiene",
  layouts: ["stat"],
  reads: {
    summary:  { service: "care_hygiene", read: "summary", args: () => ({ date: todayISO() }) },
    students: { service: "students",     read: "listRaw" },
  },
  select: ({ summary, students }) => {
    const total = asStudents(students).length || null;
    if (!summary?.success) return { value: "—", ...say("Not available", "notAvailable") };
    const logged = (summary.summary?.students || []).length;
    const pct = total ? Math.round((logged / total) * 100) : null;
    return {
      value: total ? `${logged}/${total}` : String(logged),
      ...(pct == null ? say("Logged today", "loggedToday") : say(`${pct}% logged`, "pctLogged", { pct })),
      tone:  pct == null ? "neutral" : pct >= 85 ? "good" : pct >= 50 ? "warn" : "bad",
    };
  },
  emptyState: "No students enrolled yet",
});

// ── Pickup ────────────────────────────────────────────────────────────────────
// W3, workflow-optimization review 2026-07-30: `status: "pending"` here means
// awaiting the PARENT's own approval (see ChildPresence.jsx's "Waiting on
// parent" state) — there is nothing for staff to act on yet. The previous
// title/description ("Pickup approvals" / "Requests waiting on staff") said
// the opposite, and read as the same concept as Gate Register's "Pending
// Approval" filter even though that's a different, larger number (it also
// includes already-approved children awaiting release, which IS a staff
// action). Renamed to say exactly what this count is.
export const pickupPending = defineWidget({
  id: "pickup-pending",
  title: "Awaiting Parent",
  description: "Pickup requests not yet approved by parent",
  icon: Car,
  moduleId: "pickup_auth",
  capability: "pickup_auth.view",
  featureFlag: "PICKUP_REQUEST",
  priority: 20,
  destination: "/child-presence",
  refreshInterval: 30_000,   // gate activity moves faster than the rest
  layouts: ["stat"],
  reads: {
    requests: { service: "pickup_auth", read: "requests", args: () => ({ status: "pending" }) },
  },
  select: ({ requests }) => {
    if (!requests?.success) return { value: "—", ...say("Not available", "notAvailable") };
    const count = requests.count ?? (requests.requests || []).length;
    return {
      value: String(count),
      ...(count === 0 ? say("Nothing pending", "nothingPending") : say(count === 1 ? "1 awaiting parent" : `${count} awaiting parent`, "awaitingParent", { count })),
      tone:  count === 0 ? "good" : count > 3 ? "bad" : "warn",
    };
  },
  emptyState: "No pickup requests today",
});


// ── Birthdays ─────────────────────────────────────────────────────────────────
// Children come from the student list the attendance widget already fetches —
// deduped by the Service Registry, so that half costs no extra request.
//
// Shows today's birthdays when there are any; otherwise names whoever is next
// (2026-12-08, by request), so the card carries the same "what is coming"
// information the Holiday card does instead of a dead "None today".
//
// Staff were added alongside children on the same date. They need a second
// read because staff DOBs are not in the student list, and they could not come
// off /api/staff/dashboard: that sits behind "staff-dashboard", which teachers
// do not hold, so the card would have been children-only for exactly the
// people who look at it most. Hence /api/staff/birthdays — name and calendar
// day, no birth year, no route key.
export const birthdaysToday = defineWidget({
  id: "birthdays-today",
  title: "Birthdays",
  description: "Children and staff celebrating today, and who is next",
  icon: Cake,
  moduleId: "students",
  capability: "students.view",
  featureFlag: "STUDENTS",
  priority: 40,
  destination: "/students",
  refreshInterval: null,     // a birthday does not change during a session
  layouts: ["stat"],
  reads: {
    students: { service: "students",         read: "listRaw"  },
    // Staff birthdays come from their own open read, so a teacher sees them
    // too. If it fails the engine isolates it and select() still gets
    // students — the card degrades to children only, it does not break.
    staff:    { service: "staff_management", read: "birthdays" },
  },
  select: ({ students, staff }) => {
    const list = asStudents(students);
    const staffList = Array.isArray(staff?.staff) ? staff.staff : [];
    if (!list.length && !staffList.length) return { value: "—", ...say("Not available", "notAvailable") };

    const today = new Date();

    // Children: DOB is a full date, so month/day come off a parsed Date.
    const fromStudents = list
      .map(s => ({ name: s.name || s.studentName || s.fullName, dob: parseDOB(s.DOB), staff: false }))
      .filter(e => e.name && e.dob)
      .map(e => ({ ...e, month: e.dob.getMonth(), day: e.dob.getDate() }));

    // Staff: the endpoint sends month/day only (1-based month, no birth year).
    const fromStaff = staffList
      .filter(e => e.name && e.month && e.day)
      .map(e => ({ name: e.name, month: e.month - 1, day: e.day, staff: true }));

    const dated = [...fromStudents, ...fromStaff]
      .map(e => ({ ...e, days: daysUntilDate(e.month, e.day, today) }));
    if (!dated.length) return { value: "—", ...say("Not available", "notAvailable") };

    const todays = dated.filter(e => e.days === 0).map(label);
    if (todays.length) {
      return {
        value: String(todays.length),
        sub:   todays.slice(0, 2).join(", ") + (todays.length > 2 ? ` +${todays.length - 2}` : ""),
        // Names as typed; only "(Staff)" is worded per language.
        subKey: "names", subParams: { list: dated.filter(e => e.days === 0).slice(0, 2).map(e => ({ name: e.name, staff: e.staff })), more: Math.max(0, todays.length - 2) },
        tone:  "good",
      };
    }

    // Nobody today, so name who is next — the same thing the Holiday card does
    // rather than showing a bare "None today". Nearest upcoming only: never
    // past, never more than one, mirroring NextHoliday in staffMobile/HomeFeed.
    const next = dated.filter(e => e.days > 0).sort((a, b) => a.days - b.days)[0];
    if (!next) return { value: "0", ...say("None today", "noneToday"), tone: "neutral" };

    // Several people can share a date; the card names one and counts the rest.
    const sharing = dated.filter(e => e.days === next.days).length;
    const who = sharing > 1 ? `${label(next)} +${sharing - 1}` : label(next);

    return {
      value: untilLabel(next.days),
      ...say(`Next: ${who} · ${fmtMonthDay(next.month, next.day)}`, "nextBirthday",
        { name: next.name, staff: next.staff, others: sharing - 1, month: next.month, day: next.day }),
      days: next.days,
      tone:  "neutral",
    };
  },
  emptyState: "No students enrolled yet",
});

// ── Incidents ─────────────────────────────────────────────────────────────────
export const incidentsOpen = defineWidget({
  id: "incidents-open",
  title: "Open incidents",
  description: "Reported and not yet resolved",
  icon: AlertTriangle,
  moduleId: "incidents",
  capability: "incidents.view",
  priority: 15,              // safety sits high, above finance
  destination: "/incidents",
  layouts: ["stat"],
  reads: {
    dashboard: { service: "incidents", read: "dashboard" },
  },
  select: ({ dashboard }) => {
    // GET /api/incidents/dashboard returns { stats: { total, open,
    // highSeverity, awaitingAck, resolvedThisMonth } }. The earlier guess of
    // `{ dashboard: { open } }` made this tile read "—" against real data —
    // the shape was never verified until the first emulator run.
    const d = dashboard?.stats ?? dashboard?.dashboard ?? dashboard;
    const open = d?.open ?? d?.openCount ?? null;
    if (open == null) return { value: "—", ...say("Not available", "notAvailable") };
    return {
      value: String(open),
      ...(open === 0 ? say("All clear", "allClear") : say(open === 1 ? "1 needs attention" : `${open} need attention`, "needAttention", { count: open })),
      tone:  open === 0 ? "good" : "bad",
    };
  },
  emptyState: "No incidents reported",
});

// ── Parent messages ───────────────────────────────────────────────────────────
// So staff see a parent has written without having to open the bell (asked
// 2026-12-21). Counts conversations whose newest message is from a parent and
// that this person has not opened since — the server works out `unread` per
// reader, so one person reading does not clear it for their colleagues.
export const parentMessages = defineWidget({
  id: "parent-messages",
  title: "Parent messages",
  description: "Conversations with a new message from a parent",
  icon: MessageCircle,
  moduleId: "parent-chat",
  capability: "parent_chat.view",
  priority: 12,              // a parent waiting on a reply sits near the top
  destination: "/chat",
  refreshInterval: 30_000,
  layouts: ["stat"],
  reads: {
    threads: { service: "parent_chat", read: "threads" },
  },
  select: ({ threads }) => {
    const list = Array.isArray(threads?.threads) ? threads.threads : null;
    if (!list) return { value: "—", ...say("Not available", "notAvailable") };
    const waiting = list.filter(t => t.unread && t.lastSide === "parent").length;
    return {
      value: String(waiting),
      ...(waiting === 0 ? say("No new messages", "noNewMessages") : say(waiting === 1 ? "1 new from a parent" : `${waiting} new from parents`, "newFromParents", { count: waiting })),
      tone:  waiting === 0 ? "good" : "warn",
    };
  },
  emptyState: "No conversations yet",
});

export default [
  attendanceToday, incidentsOpen, parentMessages, pickupPending, careHygieneToday, birthdaysToday,
];
