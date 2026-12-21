/**
 * staffNotificationService.js — alerts for staff (the bell)
 * ─────────────────────────────────────────────────────────────────────
 * Parents have notificationService.js. This is the staff side: who at the
 * school needs to know, and each person's own list of alerts.
 *
 * Storage: staffInbox/{schoolId}__{userId}/items/{id}
 *   type, title, message, deepLink, priority, read, createdAt
 * One sub-collection per person and school, so the newest-first query needs no
 * composite index and one school's alerts can never be read through another.
 * firestore.rules has no rule for it, so browsers are refused: API only.
 *
 * Urgent alerts are also pushed to the person's phones: staffDeviceService.js.
 *
 * userId is always the ORIGINAL login (accountId), never a Google mirror, so a
 * person sees the same list however they sign in.
 *
 * Usage, from a route, after the main write succeeded:
 *   staffNotif.incidentReported(incident, { centerId, actor: req.user });
 * Every such call is fire-and-forget: an alert that fails must not fail the
 * thing it is about.
 */

const { db } = require("../firebaseAdmin");
const roleSvc = require("./roleService");
const allocationSvc = require("./teacherAllocationService");
const devicesSvc = require("./staffDeviceService");
const { isBypassRole } = require("../config/permissionsBackend");

const TYPES = {
  PICKUP_APPROVED:       "pickup_approved",
  PICKUP_REJECTED:       "pickup_rejected",
  INCIDENT_REPORTED:     "incident_reported",
  INCIDENT_ACKNOWLEDGED: "incident_acknowledged",
  LEAVE_REQUESTED:       "leave_requested",
  LEAVE_APPROVED:        "leave_approved",
  LEAVE_REJECTED:        "leave_rejected",
  LEAVE_CANCELLED:       "leave_cancelled",
  DOCUMENT_RECEIVED:     "document_received",
  MEDICATION_REQUESTED:  "medication_requested",
  MEDICATION_STOPPED:    "medication_stopped",
  MEDICATION_DUE:        "medication_due",
  MEDICATION_OVERDUE:    "medication_overdue",
  CHAT_MESSAGE:          "chat_message",
  VISITOR_ARRIVED:       "visitor_arrived",
};

// `role` is always a built-in role: a custom role keeps its base here.
const LEADERS    = new Set(["admin", "center_owner", "center_admin", "developer", "super_admin"]);
const FRONT_DESK = new Set(["reception"]);

const items = (schoolId, userId) =>
  db.collection("staffInbox").doc(`${schoolId}__${userId}`).collection("items");

// ── Who to tell ──────────────────────────────────────────────────────

const isActiveStaff = u =>
  !!u.role && u.role !== "parent" && u.role !== "unknown" && (u.status || "active") === "active";

/** No centre on either side means the whole school. */
function coversCenter(user, centerId) {
  const own = [user.centerId, user.center, ...(Array.isArray(user.centers) ? user.centers : [])].filter(Boolean);
  return !centerId || !own.length || own.includes(centerId);
}

/** Active staff of a school who can open `routeKey` and pass `match`. */
async function staffWith({ schoolId, centerId, routeKey, match = () => true }) {
  const snap = await db.collection("users").where("schoolId", "==", schoolId).get();
  const candidates = snap.docs
    .map(d => ({ ...d.data(), id: d.id }))
    .filter(u => !u.aliasOf && isActiveStaff(u) && coversCenter(u, centerId) && match(u));

  const allowed = await Promise.all(candidates.map(async u => {
    if (isBypassRole(u.role)) return true;
    const { permissions } = await roleSvc.getLoginAccess(u.role, u.roleId || "", schoolId);
    return permissions.includes(routeKey);
  }));
  return candidates.filter((_, i) => allowed[i]).map(u => u.id);
}

/** One login as an inbox owner: its original profile, if still active staff here. */
async function resolveStaff(userId, schoolId) {
  if (!userId) return [];
  const users = db.collection("users");
  let snap = await users.doc(userId).get();
  if (snap.exists && snap.data().aliasOf) snap = await users.doc(snap.data().aliasOf).get();
  if (!snap.exists) return [];
  const u = snap.data();
  return u.schoolId === schoolId && isActiveStaff(u) ? [snap.id] : [];
}

async function loginOfStaff(staffId, schoolId) {
  if (!staffId) return [];
  const snap = await db.collection("staff").doc(staffId).get();
  return snap.exists ? resolveStaff(snap.data().linkedUserId, schoolId) : [];
}

// ── Sending ──────────────────────────────────────────────────────────

// Also pushed to phones whatever their priority: things someone must act on
// now. The two reminder types come from medicationReminders.js.
const PUSHED_TYPES = new Set([
  TYPES.MEDICATION_REQUESTED, TYPES.MEDICATION_STOPPED, TYPES.MEDICATION_DUE, TYPES.MEDICATION_OVERDUE,
  TYPES.INCIDENT_REPORTED, TYPES.CHAT_MESSAGE, TYPES.VISITOR_ARRIVED,
]);
const shouldPush = (type, priority) => priority === "high" || PUSHED_TYPES.has(type);

/**
 * Nobody is told about what they did themselves, or told twice. Urgent alerts
 * also go to the recipients' phones, after the bell is written: a push that
 * fails is logged and changes nothing else.
 */
async function send({ schoolId, to, actor, type, title, message, deepLink, priority = "medium" }) {
  const self = new Set([actor?.accountId, actor?.userId].filter(Boolean));
  const recipients = [...new Set(to)].filter(id => !self.has(id));
  const doc = { type, title, message, deepLink, priority, read: false, createdAt: new Date().toISOString() };
  await Promise.all(recipients.map(id => items(schoolId, id).add(doc)));
  if (recipients.length && shouldPush(type, priority)) {
    await devicesSvc.push(recipients, doc)
      .catch(e => console.error("[staffNotification] push failed:", e.message));
  }
  return recipients;
}

/** Resolves to the people told; never rejects, so callers need not wait. */
const quietly = fn => (...args) =>
  fn(...args).catch(e => { console.error("[staffNotification]", e.message); return []; });

// ── Events ───────────────────────────────────────────────────────────

/** The parent answered a pickup request: whoever asked, and the front desk. */
const pickupDecided = quietly(async (request) => {
  const { schoolId, centerId, studentName, personName, relation } = request;
  const refused = request.status === "rejected";
  const [asked, desk] = await Promise.all([
    resolveStaff(request.requestedBy, schoolId),
    staffWith({
      schoolId, centerId, routeKey: "attendance",
      match: u => FRONT_DESK.has(u.role) || (refused && LEADERS.has(u.role)),
    }),
  ]);
  const person = relation && relation !== "Unknown" ? `${personName} (${relation})` : personName;
  return send({
    schoolId, to: [...asked, ...desk],
    type:     refused ? TYPES.PICKUP_REJECTED : TYPES.PICKUP_APPROVED,
    title:    refused ? `Do not release ${studentName}` : `Pickup approved for ${studentName}`,
    message:  refused ? `The parent refused ${person}.` : `The parent approved ${person} for today.`,
    deepLink: "/child-presence",
    priority: "high",
  });
});

const incidentReported = quietly(async (incident, { centerId, actor } = {}) => {
  const to = await staffWith({
    schoolId: incident.schoolId, centerId, routeKey: "incidents", match: u => LEADERS.has(u.role),
  });
  const serious = ["high", "critical"].includes(incident.severity);
  const by = incident.reportedByName ? ` Reported by ${incident.reportedByName}.` : "";
  return send({
    schoolId: incident.schoolId, to, actor,
    type:     TYPES.INCIDENT_REPORTED,
    title:    `${incident.incidentType}: ${incident.studentName || "a child"}`,
    message:  `${serious ? `${incident.severity === "critical" ? "Critical" : "High"} severity. ` : ""}${incident.location}.${by}`,
    deepLink: `/incidents?open=${encodeURIComponent(incident.id)}`,
    priority: serious ? "high" : "medium",
  });
});

/**
 * A visitor was signed in at the desk: tell the person they came to see, so
 * nobody is left waiting in reception. The host may not hold Visitor
 * Management at all (a teacher, say), so the alert opens nothing.
 */
const visitorArrived = quietly(async (visit, { schoolId, actor } = {}) => {
  const who = visit.company ? `${visit.name} (${visit.company})` : visit.name;
  const party = visit.partySize > 1 ? ` with ${visit.partySize - 1} other${visit.partySize > 2 ? "s" : ""}` : "";
  return send({
    schoolId, actor,
    to:       await resolveStaff(visit.hostUserId, schoolId),
    type:     TYPES.VISITOR_ARRIVED,
    title:    "Your visitor has arrived",
    message:  `${who}${party} is at reception: ${visit.purpose}`,
    deepLink: "",
    priority: "high",
  });
});

/** A parent sent a paper for their child's file. */
const documentReceived = quietly(async (document, { student }) => {
  const { schoolId, centerId, studentId, studentName } = student;
  const to = await staffWith({ schoolId, centerId, routeKey: "students", match: u => LEADERS.has(u.role) });
  return send({
    schoolId, to,
    type:     TYPES.DOCUMENT_RECEIVED,
    title:    `${document.type} received for ${studentName || "a child"}`,
    message:  `Sent by ${document.uploadedByName || "a parent"} from the parent app.`,
    deepLink: `/student-profile/${encodeURIComponent(studentId)}?tab=documents`,
  });
});

/** The parent has seen the report: tell whoever wrote it. */
const incidentAcknowledged = quietly(async (incident) => send({
  schoolId: incident.schoolId,
  to:       await resolveStaff(incident.createdBy, incident.schoolId),
  type:     TYPES.INCIDENT_ACKNOWLEDGED,
  title:    "Parent has seen the report",
  message:  `${incident.incidentType}${incident.studentName ? `, ${incident.studentName}` : ""}.`,
  deepLink: `/incidents?open=${encodeURIComponent(incident.id)}`,
  priority: "low",
}));

const leaveLink = r => `/staff/leave/approvals?status=${r.status}&focus=${encodeURIComponent(r.requestId)}`;
const shortDay  = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const leaveDates = r =>
  `${r.leaveName}, ${r.fromDate === r.toDate ? shortDay(r.fromDate) : `${shortDay(r.fromDate)} to ${shortDay(r.toDate)}`}`;

/** A request waiting for an answer: everyone who can give one. */
const leaveRequested = quietly(async (request, { actor } = {}) => {
  // Leave that needs no approval is settled already: only news to the employee.
  if (request.status !== "pending") return leaveDecided(request, { actor });
  const { schoolId, centerId } = request;
  const [approvers, applicant] = await Promise.all([
    staffWith({ schoolId, centerId, routeKey: "staff-leave-approve" }),
    loginOfStaff(request.staffId, schoolId),
  ]);
  return send({
    schoolId, actor, to: approvers.filter(id => !applicant.includes(id)),
    type:     TYPES.LEAVE_REQUESTED,
    title:    `${request.displayName || "A staff member"} asked for leave`,
    message:  `${leaveDates(request)}.`,
    deepLink: leaveLink(request),
  });
});

const LEAVE_TYPE = {
  approved:  TYPES.LEAVE_APPROVED,
  rejected:  TYPES.LEAVE_REJECTED,
  cancelled: TYPES.LEAVE_CANCELLED,
};

/** Approved, rejected or cancelled by someone else: tell the employee. */
const leaveDecided = quietly(async (request, { actor } = {}) => send({
  schoolId: request.schoolId, actor,
  to:       await loginOfStaff(request.staffId, request.schoolId),
  type:     LEAVE_TYPE[request.status],
  title:    `Your leave was ${request.status}`,
  // A manager's cancel stores a stock "Cancelled by applicant" comment.
  message:  `${leaveDates(request)}.${request.approverComment && request.status !== "cancelled" ? ` "${request.approverComment}"` : ""}`,
  deepLink: leaveLink(request),
}));

// ── Medication ───────────────────────────────────────────────────────

const timesText = t => (t || []).join(", ");

/** A parent asked for a medicine to be given: everyone who gives doses there. */
const medicationRequested = quietly(async (request, { actor } = {}) => send({
  schoolId: request.schoolId, actor,
  to:       await staffWith({ schoolId: request.schoolId, centerId: request.centerId, routeKey: "medication" }),
  type:     TYPES.MEDICATION_REQUESTED,
  title:    `Medicine for ${request.studentName || "a child"}`,
  message:  `${request.medicineName}, ${request.dosage} at ${timesText(request.times)}` +
            `${request.startDate === request.endDate ? ` on ${request.startDate}` : `, ${request.startDate} to ${request.endDate}`}.`,
  deepLink: "/medication",
  priority: "high",
}));

// ── Parent Chat ──────────────────────────────────────────────────────

/**
 * Who hears about a parent's message: the teachers allocated to the child's
 * class (Teacher Allocation), plus the centre's leaders. A class with no
 * allocated teacher falls back to everyone there who answers parent
 * messages, so a message is never left with no one told. Everyone holding
 * the module can still read and reply; this only decides who is alerted.
 */
async function chatRecipients(student) {
  const { schoolId, centerId } = student;
  const routeKey = "parent-chat";
  const allocated = await allocationSvc.teachersOfClass(schoolId, student.class);
  if (!allocated.length) return staffWith({ schoolId, centerId, routeKey });
  const mine = new Set(allocated);
  const [teachers, leaders] = await Promise.all([
    // An allocation names the person outright, so no centre filter: a centre
    // spelled differently on their profile must not silence the class teacher.
    staffWith({ schoolId, routeKey, match: u => mine.has(u.id) }),
    staffWith({ schoolId, centerId, routeKey, match: u => LEADERS.has(u.role) }),
  ]);
  return [...new Set([...teachers, ...leaders])];
}

/** A parent wrote to the centre: the child's class teachers and the leaders. */
const chatMessageReceived = quietly(async (message, { student, actor } = {}) => send({
  schoolId: student.schoolId, actor,
  to:       await chatRecipients(student),
  type:     TYPES.CHAT_MESSAGE,
  title:    `${message.senderName || "A parent"} · ${student.studentName || "a child"}'s parent`,
  message:  message.text ? message.text.slice(0, 160) : "📷 Sent a photo",
  deepLink: `/chat?child=${encodeURIComponent(student.studentId)}`,
}));

/** The parent stopped a request: no more doses are due from it. */
const medicationStopped = quietly(async (request, { actor } = {}) => send({
  schoolId: request.schoolId, actor,
  to:       await staffWith({ schoolId: request.schoolId, centerId: request.centerId, routeKey: "medication" }),
  type:     TYPES.MEDICATION_STOPPED,
  title:    `Stop ${request.medicineName} for ${request.studentName || "a child"}`,
  message:  "The parent cancelled this medicine. Do not give further doses.",
  deepLink: "/medication",
  priority: "high",
}));

const fmt12 = t => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

/**
 * Doses falling due (or overdue and still not recorded) at one time in one
 * centre: everyone there who gives doses. Sent by medicationReminders.js.
 */
const medicationReminder = quietly(async ({ schoolId, centerId, time, stage, doses }) => {
  const overdue = stage === "overdue";
  const who = doses.map(d => `${d.studentName || "A child"}: ${d.medicineName} ${d.dosage}`.trim());
  return send({
    schoolId,
    to:       await staffWith({ schoolId, centerId, routeKey: "medication" }),
    type:     overdue ? TYPES.MEDICATION_OVERDUE : TYPES.MEDICATION_DUE,
    title:    overdue
      ? `Overdue: ${fmt12(time)} medicine not recorded`
      : `Medicine due at ${fmt12(time)}`,
    message:  who.join("; ") + (overdue ? ". Give it or record why not." : "."),
    deepLink: "/medication",
    priority: "high",
  });
});

// ── One person's list ────────────────────────────────────────────────

async function list({ schoolId, userId, limit = 50 }) {
  const snap = await items(schoolId, userId).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

async function unreadCount({ schoolId, userId }) {
  const snap = await items(schoolId, userId).where("read", "==", false).count().get();
  return snap.data().count;
}

async function markRead({ schoolId, userId, id }) {
  const ref = items(schoolId, userId).doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.update({ read: true });
  return true;
}

async function markAllRead({ schoolId, userId }) {
  const { docs } = await items(schoolId, userId).where("read", "==", false).get();
  for (let i = 0; i < docs.length; i += 400) {   // a batch holds at most 500
    const batch = db.batch();
    docs.slice(i, i + 400).forEach(d => batch.update(d.ref, { read: true }));
    await batch.commit();
  }
  return docs.length;
}

module.exports = {
  TYPES,
  pickupDecided, incidentReported, documentReceived, incidentAcknowledged, leaveRequested, leaveDecided,
  medicationRequested, medicationStopped, medicationReminder,
  chatMessageReceived, visitorArrived,
  list, unreadCount, markRead, markAllRead,
  shouldPush,
};
