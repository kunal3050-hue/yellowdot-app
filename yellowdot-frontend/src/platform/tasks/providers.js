/**
 * providers.js — Task providers, one per contributing module
 * ─────────────────────────────────────────────────────────────────────
 * PLATFORM ARCHITECTURE §4
 *
 * Keyed by `moduleId`, which the engine validates against the Module Registry —
 * so a provider cannot exist for a module that is not registered.
 *
 * ── Why these live here and not in the registry entry ─────────────────────
 * §4 says "task providers are part of module registration". In practice the
 * Module Registry must stay SERIALISABLE — it carries no imports and no
 * functions, because verify-registry.mjs runs it in plain Node to prove it
 * matches the app. Providers are functions, so they are joined to their module
 * by id instead. Same one-module-one-owner property, without breaking the
 * drift gate. This is an implementation detail, not an architecture change.
 *
 * Every read below is one the Dashboard's widgets already use (§5A), so Care
 * and Dashboard share one service layer and one set of endpoints — no second
 * copy of the business rules, and no new API surface.
 */
import { defineTaskProvider } from "./defineTaskProvider.js";

const todayISO = () => new Date().toISOString().slice(0, 10);
const asStudents = raw => (Array.isArray(raw) ? raw : raw?.students || []);

/** Today at HH:MM local, as an ISO string — used for same-day cutoffs. */
function todayAt(hours, minutes = 0) {
  const d = new Date();
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

const MINUTES = 60 * 1000;

// ── Pickup approvals ──────────────────────────────────────────────────────────
export const pickupApprovals = defineTaskProvider({
  id: "pickup-approvals",
  moduleId: "pickup_auth",
  capability: "pickup_auth.view",
  featureFlag: "PICKUP_REQUEST",
  basePriority: "high",
  // A parent waiting at the gate is the canonical "urgent as the day ends"
  // case: inside the last 30 minutes before pickup this escalates to critical.
  urgentWindowMs: 30 * MINUTES,
  deepLink: "/child-presence",
  reads: {
    requests: { service: "pickup_auth", read: "requests", args: () => ({ status: "pending" }) },
  },
  toTasks: ({ requests }) => {
    if (!requests?.success) return [];
    const list = requests.requests || [];
    return list.map(r => ({
      id: `pickup:${r.id ?? r.requestId ?? r.studentId}`,
      title: "Pickup approval pending",
      context: [r.studentName || r.student?.name, r.requestedBy && `requested by ${r.requestedBy}`]
        .filter(Boolean).join(" · ") || "Awaiting staff approval",
      // Binary source state: pending → gone. No in_progress concept exists
      // in the pickup model, so Care does not invent one (§3c).
      status: "pending",
      dueAt: r.schoolEndTime || todayAt(17, 0),
      owner: { type: "role", id: "reception", label: "Reception", capability: "pickup_auth.view" },
      createdAt: r.createdAt ?? null,
      deepLink: "/child-presence",
    }));
  },
});

// ── Incidents ─────────────────────────────────────────────────────────────────
export const openIncidents = defineTaskProvider({
  id: "open-incidents",
  moduleId: "incidents",
  capability: "incidents.view",
  basePriority: "high",
  deepLink: "/incidents",
  reads: {
    // Deliberately UNFILTERED. Querying `?status=open` excluded `under_review`
    // entirely, so an incident someone was actively working on vanished from
    // Care — and this provider's own `under_review → in_progress` mapping
    // below could never fire. For child-safety records the correct behaviour
    // is that the item stays visible until it is RESOLVED, not until someone
    // starts looking at it. Found on the first live-backend run.
    incidents: { service: "incidents", read: "list" },
  },
  toTasks: ({ incidents }) => {
    const all = incidents?.incidents || incidents?.data || (Array.isArray(incidents) ? incidents : []);
    const list = all.filter(i => i.status === "open" || i.status === "under_review");
    return list.map(i => ({
      id: `incident:${i.id ?? i.incidentId}`,
      title: (i.severity === "high" || i.severity === "critical") ? "Serious incident awaiting review" : "Incident awaiting review",
      context: [i.studentName || i.childName, i.incidentType || i.type || i.category].filter(Boolean).join(" · ")
               || "Reported and not yet resolved",
      // The incidents model has a real middle state, so Care reflects it (§3c).
      status: i.status === "under_review" ? "in_progress" : "pending",
      basePriority: (i.severity === "high" || i.severity === "critical") ? "critical" : "high",
      dueAt: i.dueAt ?? null,
      owner: { type: "role", id: "admin", label: "Principal", capability: "incidents.view" },
      createdAt: i.createdAt ?? i.reportedAt ?? null,
      deepLink: "/incidents",
    }));
  },
});

// ── Attendance not marked ─────────────────────────────────────────────────────
export const attendancePending = defineTaskProvider({
  id: "attendance-pending",
  moduleId: "attendance",
  capability: "attendance.view",
  featureFlag: "ATTENDANCE",
  basePriority: "medium",
  deepLink: "/child-presence",
  reads: {
    summary:  { service: "attendance", read: "summary", args: () => ({ date: todayISO() }) },
    students: { service: "students",   read: "listRaw" },
  },
  toTasks: ({ summary, students }) => {
    if (!summary?.success) return [];
    const total = asStudents(students).length;
    const s = summary.summary || {};
    const marked = (s.present ?? 0) + (s.absent ?? 0) + (s.late ?? 0);
    const unmarked = total - marked;
    if (!total || unmarked <= 0) return [];

    return [{
      id: `attendance:${todayISO()}`,
      title: "Attendance not complete",
      context: `${unmarked} of ${total} children not checked in or marked absent`,
      // Binary: either today's register is complete or it is not.
      status: "pending",
      // Escalates once the 9:30 cutoff passes — the rule the worked example
      // in §3b describes.
      dueAt: todayAt(9, 30),
      owner: { type: "role", id: "teacher", label: "Teacher", capability: "attendance.view" },
      createdAt: todayAt(8, 0),
      deepLink: "/child-presence",
    }];
  },
});

// ── Care & hygiene not logged ──────────────────────────────────────────────────
// C3, Care experience review (2026-07-31): the daily-care routine (Nap Tracker,
// Food Menu, Food Consumption, Care & Hygiene) had no task provider at all, so
// Care could never surface it — even though it's a recurring, effort-consuming
// part of a Teacher's day (workflow-optimization review). Care & Hygiene is the
// one instance added here: unlike Nap (not every child naps) or Food Consumption
// (blocked until a menu exists — see FoodConsumption.jsx's NoMenuState), "has
// this child had any care/hygiene event logged today" is a plain, universal
// per-child check with a summary endpoint that already returns exactly this
// shape — the same total-vs-logged pattern attendancePending already uses.
export const careHygienePending = defineTaskProvider({
  id: "care-hygiene-pending",
  moduleId: "care_hygiene",
  capability: "care_hygiene.view",
  featureFlag: "DAILY_CARE",
  basePriority: "medium",
  deepLink: "/care-hygiene",
  reads: {
    summary:  { service: "care_hygiene", read: "summary", args: () => ({ date: todayISO() }) },
    students: { service: "students",     read: "listRaw" },
  },
  toTasks: ({ summary, students }) => {
    if (!summary?.success) return [];
    const total = asStudents(students).length;
    const logged = (summary.summary?.students || []).length;
    const unlogged = total - logged;
    if (!total || unlogged <= 0) return [];

    return [{
      id: `care-hygiene:${todayISO()}`,
      title: "Care & hygiene not logged",
      context: `${unlogged} of ${total} children with no event logged today`,
      status: "pending",
      // Mid-afternoon, not morning — unlike attendance this has no fixed
      // start-of-day cutoff; a child may simply not have needed anything
      // logged yet by 9am. 3pm gives the day room to happen first.
      dueAt: todayAt(15, 0),
      owner: { type: "role", id: "teacher", label: "Teacher", capability: "care_hygiene.view" },
      createdAt: todayAt(8, 0),
      deepLink: "/care-hygiene",
    }];
  },
});


// ── Staff leave awaiting approval ─────────────────────────────────────────────
export const staffLeavePending = defineTaskProvider({
  id: "staff-leave-pending",
  moduleId: "staff_leave",
  capability: "staff_leave_manage.view",
  basePriority: "medium",
  deepLink: "/staff/leave/approvals",
  reads: {
    requests: { service: "staff_leave", read: "requests", args: () => ({ status: "pending" }) },
  },
  toTasks: ({ requests }) => {
    if (!requests?.success) return [];
    return (requests.requests || []).map(r => ({
      id: `staff-leave:${r.requestId ?? r.id}`,
      title: "Leave request to approve",
      context: [r.displayName || r.staffName, r.leaveName,
                r.fromDate && (r.toDate && r.toDate !== r.fromDate ? `${r.fromDate} to ${r.toDate}` : r.fromDate)]
        .filter(Boolean).join(" · ") || "Awaiting a decision",
      status: "pending",
      // Leave starting today or earlier without a decision is overdue.
      dueAt: r.fromDate ? new Date(`${r.fromDate}T09:00:00`).toISOString() : null,
      owner: { type: "role", id: "admin", label: "Principal", capability: "staff_leave_manage.view" },
      createdAt: r.appliedAt || null,
      deepLink: "/staff/leave/approvals",
    }));
  },
});

export default [pickupApprovals, openIncidents, attendancePending, careHygienePending, staffLeavePending];
