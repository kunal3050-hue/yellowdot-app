/**
 * staffNotificationService.js — alerts for staff (the bell)
 * ─────────────────────────────────────────────────────────────────────
 * Parents have notificationService.js. This is the staff side: who at the
 * school needs to know, and each person's own list of alerts.
 *
 * Storage: staffInbox/{schoolId}__{userId}/items/{id}
 *   type, title, message, deepLink, priority, read, createdAt,
 *   templateKey, templateParams   (module 62: re-worded in each reader's language)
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
const { isDemoSchool } = require("./demoSchool");
const { isBypassRole } = require("../config/permissionsBackend");
const { text, localise } = require("./notificationText");
const { languagesFor } = require("./notificationService");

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
  VISITOR_REMARKS:       "visitor_remarks",
  ENQUIRY_FOLLOW_UPS:    "enquiry_follow_ups",
  CHECKLIST_OVERDUE:     "checklist_overdue",
  CHECKLIST_ESCALATED:   "checklist_escalated",
  STORE_ORDER_PLACED:    "store_order_placed",
  REEL_IDEAS:            "reel_ideas",
  JOB_APPLICATION:       "job_application",
  INTERVIEW:             "interview",
  TRAINING:              "training",
  FRANCHISE:             "franchise",
  SCHOOL_SIGNUP:         "school_signup",
  PLATFORM_ALERT:        "platform_alert",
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
  TYPES.INCIDENT_REPORTED, TYPES.CHAT_MESSAGE, TYPES.VISITOR_ARRIVED, TYPES.VISITOR_REMARKS,
  TYPES.CHECKLIST_OVERDUE, TYPES.CHECKLIST_ESCALATED, TYPES.STORE_ORDER_PLACED,
  TYPES.REEL_IDEAS, TYPES.JOB_APPLICATION, TYPES.INTERVIEW, TYPES.TRAINING,
  TYPES.FRANCHISE, TYPES.SCHOOL_SIGNUP,
]);
const shouldPush = (type, priority) => priority === "high" || PUSHED_TYPES.has(type);

/**
 * Nobody is told about what they did themselves, or told twice. Urgent alerts
 * also go to the recipients' phones, after the bell is written: a push that
 * fails is logged and changes nothing else.
 */
async function send({ schoolId, to, actor, type, title, message, template, deepLink, priority = "medium" }) {
  const self = new Set([actor?.accountId, actor?.userId].filter(Boolean));
  const recipients = [...new Set(to)].filter(id => !self.has(id));
  const doc = {
    type, title, message, deepLink, priority, read: false, createdAt: new Date().toISOString(),
    ...(template ? { templateKey: template.key, templateParams: template.params || {} } : {}),
  };
  await Promise.all(recipients.map(id => items(schoolId, id).add(doc)));
  if (recipients.length && shouldPush(type, priority) && !(await isDemoSchool(schoolId))) {
    // One push per language, each worded for the people who read it.
    const langs = await staffLanguages(recipients, schoolId);
    const byLang = new Map();
    recipients.forEach(id => {
      const lang = langs.get(id) || "en";
      byLang.set(lang, [...(byLang.get(lang) || []), id]);
    });
    await Promise.all([...byLang].map(([lang, ids]) => devicesSvc.push(ids, localise(doc, lang))
      .catch(e => console.error("[staffNotification] push failed:", e.message))));
  }
  return recipients;
}

/** Each person's language (module 62); English for anyone it cannot read. */
async function staffLanguages(userIds, schoolId) {
  return languagesFor(userIds.map(uid => ({ uid, schoolId })));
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
  const withRelation = relation && relation !== "Unknown";
  return send({
    schoolId, to: [...asked, ...desk],
    type:     refused ? TYPES.PICKUP_REJECTED : TYPES.PICKUP_APPROVED,
    ...text(refused ? "staffPickupRefused" : "staffPickupApproved", {
      child: studentName, person: personName, ...(withRelation ? { relation, _variant: "rel" } : {}),
    }),
    deepLink: "/child-presence",
    priority: "high",
  });
});

const incidentReported = quietly(async (incident, { centerId, actor } = {}) => {
  const to = await staffWith({
    schoolId: incident.schoolId, centerId, routeKey: "incidents", match: u => LEADERS.has(u.role),
  });
  const serious = ["high", "critical"].includes(incident.severity);
  const variant = [serious ? incident.severity : "", incident.reportedByName ? "by" : ""].filter(Boolean).join("_");
  return send({
    schoolId: incident.schoolId, to, actor,
    type:     TYPES.INCIDENT_REPORTED,
    ...text("staffIncidentReported", {
      incidentType: incident.incidentType, child: incident.studentName, location: incident.location,
      by: incident.reportedByName, ...(variant ? { _variant: variant } : {}),
    }),
    deepLink: `/incidents?open=${encodeURIComponent(incident.id)}`,
    priority: serious ? "high" : "medium",
  });
});

/**
 * A visitor was signed in at the desk: tell the person they came to see, so
 * nobody is left waiting in reception. The host may not hold Visitor
 * Management at all (a teacher, say), so it opens their own visitors.
 */
const visitorArrived = quietly(async (visit, { schoolId, actor } = {}) => {
  const who = visit.company ? `${visit.name} (${visit.company})` : visit.name;
  const party = visit.partySize > 1 ? { count: visit.partySize - 1 } : { _variant: "alone" };
  return send({
    schoolId, actor,
    to:       await resolveStaff(visit.hostUserId, schoolId),
    type:     TYPES.VISITOR_ARRIVED,
    ...text("staffVisitorArrived", { who, purpose: visit.purpose, ...party }),
    deepLink: "/my-visitors",
    priority: "high",
  });
});

/** Their visitor has left and the visit waits for what came of it: the host. */
const visitorRemarksNeeded = quietly(async (visit, { schoolId, actor } = {}) => send({
  schoolId, actor,
  to:       await resolveStaff(visit.hostUserId, schoolId),
  type:     TYPES.VISITOR_REMARKS,
  ...text("staffVisitorRemarks", { who: visit.name, purpose: visit.purpose }),
  deepLink: `/my-visitors?open=${encodeURIComponent(visit.id)}`,
}));

/** The next morning, once (visitorRemarksReminders.js): one alert for all a host owes. */
const visitorRemarksReminder = quietly(async ({ schoolId, hostUserId, visits }) => send({
  schoolId,
  to:       await resolveStaff(hostUserId, schoolId),
  type:     TYPES.VISITOR_REMARKS,
  ...text("staffVisitorRemarksReminder", { count: visits.length, names: visits.map(v => v.name).join(", ") }),
  deepLink: visits.length === 1 ? `/my-visitors?open=${encodeURIComponent(visits[0].id)}` : "/my-visitors",
}));

/** A parent sent a paper for their child's file. */
const documentReceived = quietly(async (document, { student }) => {
  const { schoolId, centerId, studentId, studentName } = student;
  const to = await staffWith({ schoolId, centerId, routeKey: "students", match: u => LEADERS.has(u.role) });
  return send({
    schoolId, to,
    type:     TYPES.DOCUMENT_RECEIVED,
    ...text("staffDocumentReceived", { docType: document.type, child: studentName, by: document.uploadedByName }),
    deepLink: `/student-profile/${encodeURIComponent(studentId)}?tab=documents`,
  });
});

/** The parent has seen the report: tell whoever wrote it. */
const incidentAcknowledged = quietly(async (incident) => send({
  schoolId: incident.schoolId,
  to:       await resolveStaff(incident.createdBy, incident.schoolId),
  type:     TYPES.INCIDENT_ACKNOWLEDGED,
  ...text("staffIncidentAcknowledged", {
    incidentType: incident.incidentType, child: incident.studentName, ...(incident.studentName ? {} : { _variant: "nochild" }),
  }),
  deepLink: `/incidents?open=${encodeURIComponent(incident.id)}`,
  priority: "low",
}));

const leaveLink = r => `/staff/leave/approvals?status=${r.status}&focus=${encodeURIComponent(r.requestId)}`;
/** The leave's name and days, as template params; `comment` adds a quoted note. */
const leaveParams = (r, comment) => {
  const range = r.fromDate !== r.toDate;
  const variant = [range ? "range" : "", comment ? "comment" : ""].filter(Boolean).join("_");
  return { leave: r.leaveName, fromDate: r.fromDate, toDate: r.toDate, comment, ...(variant ? { _variant: variant } : {}) };
};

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
    ...text("staffLeaveRequested", { name: request.displayName, ...leaveParams(request) }),
    deepLink: leaveLink(request),
  });
});

const LEAVE_TYPE = {
  approved:  TYPES.LEAVE_APPROVED,
  rejected:  TYPES.LEAVE_REJECTED,
  cancelled: TYPES.LEAVE_CANCELLED,
};
const LEAVE_TEXT = { approved: "staffLeaveApproved", rejected: "staffLeaveRejected", cancelled: "staffLeaveCancelled" };

/** Approved, rejected or cancelled by someone else: tell the employee. */
const leaveDecided = quietly(async (request, { actor } = {}) => send({
  schoolId: request.schoolId, actor,
  to:       await loginOfStaff(request.staffId, request.schoolId),
  type:     LEAVE_TYPE[request.status],
  // A manager's cancel stores a stock "Cancelled by applicant" comment.
  ...text(LEAVE_TEXT[request.status], leaveParams(request, request.status !== "cancelled" ? request.approverComment : undefined)),
  deepLink: leaveLink(request),
}));

// ── School store ─────────────────────────────────────────────────────

const rupees = v => `₹${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
/** "2 × School T-shirt (Size 4), Story book set" — at most three lines, then "+N more". */
function orderItems(lines = []) {
  const one = l => `${l.qty > 1 ? `${l.qty} × ` : ""}${l.name}${l.variantLabel ? ` (${l.variantLabel})` : ""}`;
  const shown = lines.slice(0, 3).map(one).join(", ");
  return lines.length > 3 ? `${shown} +${lines.length - 3}` : shown;
}

/**
 * A parent ordered from the school store: everyone who runs the store's
 * orders (the Inventory page — owners, admins, centre admins). Pushed, so the
 * office can have it ready before the parent arrives to pay.
 */
const storeOrderPlaced = quietly(async (order, { schoolId } = {}) => send({
  schoolId,
  to:       await staffWith({ schoolId, routeKey: "inventory" }),
  type:     TYPES.STORE_ORDER_PLACED,
  ...text("staffStoreOrderPlaced", {
    child: order.studentName, parent: order.parentName, items: orderItems(order.lines),
    total: rupees(order.total), count: (order.lines || []).reduce((n, l) => n + Number(l.qty || 0), 0),
  }),
  deepLink: "/inventory?tab=orders",
}));

// ── Medication ───────────────────────────────────────────────────────

const timesText = t => (t || []).join(", ");

/** A parent asked for a medicine to be given: everyone who gives doses there. */
const medicationRequested = quietly(async (request, { actor } = {}) => send({
  schoolId: request.schoolId, actor,
  to:       await staffWith({ schoolId: request.schoolId, centerId: request.centerId, routeKey: "medication" }),
  type:     TYPES.MEDICATION_REQUESTED,
  ...text("staffMedicationRequested", {
    child: request.studentName, medicine: request.medicineName, dosage: request.dosage, times: timesText(request.times),
    startDate: request.startDate, endDate: request.endDate, ...(request.startDate === request.endDate ? {} : { _variant: "range" }),
  }),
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
  ...text("staffChatMessage", {
    sender: message.senderName, child: student.studentName,
    ...(message.text ? { text: message.text.slice(0, 160) } : { _variant: "photo" }),
  }),
  deepLink: `/chat?child=${encodeURIComponent(student.studentId)}`,
}));

/** The parent stopped a request: no more doses are due from it. */
const medicationStopped = quietly(async (request, { actor } = {}) => send({
  schoolId: request.schoolId, actor,
  to:       await staffWith({ schoolId: request.schoolId, centerId: request.centerId, routeKey: "medication" }),
  type:     TYPES.MEDICATION_STOPPED,
  ...text("staffMedicationStopped", { medicine: request.medicineName, child: request.studentName }),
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
    ...text(overdue ? "staffMedicationOverdue" : "staffMedicationDue", { time: fmt12(time), doses: who.join("; ") }),
    deepLink: "/medication",
    priority: "high",
  });
});

/**
 * Admissions (module 37): one morning alert per person with the enquiries
 * they follow up today or have let slip. Unassigned ones go to everyone
 * holding the Admissions page. Sent by enquiryFollowUps.js.
 */
const enquiryFollowUps = quietly(async ({ schoolId, userIds, due, overdue }) => {
  const count = due + overdue;
  return send({
    schoolId,
    to:       userIds,
    type:     TYPES.ENQUIRY_FOLLOW_UPS,
    ...text("staffEnquiryFollowUps", { count, overdue, ...(overdue ? {} : { _variant: "ontime" }) }),
    deepLink: "/admissions?tab=followups",
    priority: "medium",
  });
});

// ── Staff Checklists ─────────────────────────────────────────────────

/**
 * A checklist run is past its due time and not done: its assignees, who
 * may still be active staff. Sent by staffChecklistScheduler.js.
 */
const checklistOverdue = quietly(async (run) => {
  const to = (await Promise.all((run.assigneeIds || []).map(id => resolveStaff(id, run.schoolId)))).flat();
  return send({
    schoolId: run.schoolId, to,
    type:     TYPES.CHECKLIST_OVERDUE,
    ...text("staffChecklistOverdue", {
      title: run.title, left: Math.max(0, (run.total || 0) - (run.doneCount || 0)), time: run.dueTime ? fmt12(run.dueTime) : "",
      ...(run.dueTime ? {} : { _variant: "notime" }),
    }),
    deepLink: "/staff/checklists",
    priority: "high",
  });
});

/** Still not done an hour later: one alert to the managers listing them. */
const checklistEscalated = quietly(async ({ schoolId, runs }) => {
  const names = runs.slice(0, 6).map(r => {
    const who = r.completion === "anyone" ? "" : (r.assigneeNames || [])[0];
    return who ? `${r.title} (${who})` : r.title;
  });
  const more = runs.length - names.length;
  return send({
    schoolId,
    to:       await staffWith({ schoolId, routeKey: "staff-checklists-manage" }),
    type:     TYPES.CHECKLIST_ESCALATED,
    ...text("staffChecklistEscalated", {
      count: runs.length, lists: names.join("; ") + (more > 0 ? ` +${more}` : ""),
    }),
    deepLink: "/staff/checklists/today",
    priority: "high",
  });
});

// ── Reel Maker ───────────────────────────────────────────────────────

/**
 * A reel is ready to make from this week's consented photos: everyone who
 * can open Reel Maker. Sent on Mondays by reelIdeaReminders.js.
 */
const reelIdeas = quietly(async ({ schoolId, idea }) => {
  const count = idea.items.length;
  const isOccasion = idea.kind === "event" || idea.kind === "festival";
  return send({
    schoolId,
    to:       await staffWith({ schoolId, routeKey: "reel-maker" }),
    type:     TYPES.REEL_IDEAS,
    ...(isOccasion
      ? text("staffReelIdeaEvent", { title: idea.kind === "festival" ? idea.title.replace(/ celebrations$/, "") : idea.title, count })
      : text("staffReelIdeaWeek", { count })),
    deepLink: "/reel-maker",
    priority: "medium",
  });
});

// ── Franchise head office ────────────────────────────────────────────

const franchiseAlert = async ({ schoolId, routeKey, match, deepLink }, words) => send({
  schoolId, to: await staffWith({ schoolId, routeKey, match }), type: TYPES.FRANCHISE, ...words, deepLink, priority: "medium",
});

/** Head office published a brand audit: whoever can open My Franchise. */
const franchiseAudit = quietly(({ schoolId, score, count }) => franchiseAlert(
  { schoolId, routeKey: "my-franchise", deepLink: "/my-franchise" },
  text("staffFranchiseAudit", { score, count, ...(count ? {} : { _variant: "clear" }) })));

/** Head office was not satisfied with the proof for a fix. */
const franchiseFixReturned = quietly(({ schoolId, title, dueDate }) => franchiseAlert(
  { schoolId, routeKey: "my-franchise", deepLink: "/my-franchise" },
  text("staffFranchiseFixReturned", { title, dueDate })));

/** Head office sent a plan or activity: the leaders, who pass it on or use it. */
const franchisePlanSent = quietly(({ schoolId, title }) => franchiseAlert(
  { schoolId, routeKey: "lesson-plans", match: u => LEADERS.has(u.role), deepLink: "/lesson-plans?tab=office" },
  text("staffFranchisePlanSent", { title, ...(title ? {} : { _variant: "untitled" }) })));

// ── New preschools ───────────────────────────────────────────────────

/** A new school filled in its link: the operator who made the link. English, like the console. */
const schoolSignupReceived = quietly(async ({ details, createdBy }) => send({
  schoolId: createdBy.actorSchoolId,
  to:       await resolveStaff(createdBy.actorUserId, createdBy.actorSchoolId),
  type:     TYPES.SCHOOL_SIGNUP,
  title:    "New preschool waiting for approval",
  message:  `${details.schoolName} has sent its details.`,
  deepLink: "/platform/signups",
}));

// ── Errors and downtime ──────────────────────────────────────────────

/**
 * Something broke, or the server was down: everyone who runs the platform,
 * whichever school their login sits in. `only` limits it to one person (the
 * Health page's test button). English, like the console.
 */
const platformAlert = quietly(async ({ title, message, deepLink, only }) => {
  const snap = await db.collection("users").where("role", "in", ["developer", "super_admin"]).get();
  const bySchool = new Map();
  for (const d of snap.docs) {
    const u = d.data();
    if (u.aliasOf || !u.schoolId || !isActiveStaff(u) || (only && d.id !== only)) continue;
    bySchool.set(u.schoolId, [...(bySchool.get(u.schoolId) || []), d.id]);
  }
  const told = await Promise.all([...bySchool].map(([schoolId, to]) =>
    send({ schoolId, to, type: TYPES.PLATFORM_ALERT, title, message, deepLink, priority: "high" })));
  return told.flat();
});

// ── Staff Hiring & Training ───────────────────────────────────────────

/** Someone applied through the public link: everyone who runs hiring. */
const jobApplicationReceived = quietly(async ({ schoolId, applicant }) => send({
  schoolId,
  to:       await staffWith({ schoolId, routeKey: "staff-hiring" }),
  type:     TYPES.JOB_APPLICATION,
  ...text("staffJobApplication", { name: applicant.name, job: applicant.openingTitle }),
  deepLink: `/staff/hiring?applicant=${encodeURIComponent(applicant.id)}`,
}));

/**
 * An interview was set or moved: the person holding it. They may not hold
 * the Hiring page at all (a teacher watching a demo class), so the alert
 * says everything they need and opens nothing.
 */
const interviewAssigned = quietly(async ({ schoolId, applicant, interview }, { actor } = {}) => send({
  schoolId, actor,
  to:       await resolveStaff(interview.interviewerId, schoolId),
  type:     TYPES.INTERVIEW,
  ...text("staffInterviewSet", {
    name: applicant.name, job: applicant.openingTitle, date: interview.date, time: fmt12(interview.time),
    place: interview.place, ...(interview.place ? { _variant: "place" } : {}),
  }),
  deepLink: "",
}));

/** The morning of an interview. */
const interviewToday = quietly(async ({ schoolId, interview }) => send({
  schoolId,
  to:       await resolveStaff(interview.interviewerId, schoolId),
  type:     TYPES.INTERVIEW,
  ...text("staffInterviewToday", {
    name: interview.applicantName, job: interview.openingTitle, time: fmt12(interview.time),
    place: interview.place, ...(interview.place ? { _variant: "place" } : {}),
  }),
  deepLink: "",
}));

/** An employee sent in a training to be confirmed: the training managers. */
const trainingSentIn = quietly(async ({ schoolId, record }, { actor } = {}) => send({
  schoolId, actor,
  to:       await staffWith({ schoolId, routeKey: "staff-training-manage" }),
  type:     TYPES.TRAINING,
  ...text("staffTrainingSentIn", { name: record.staffName, training: record.trainingName }),
  deepLink: "/staff/training?tab=records",
}));

/** Confirmed, or sent back with a reason: the employee. */
const trainingChecked = quietly(async ({ schoolId, record }, { actor } = {}) => send({
  schoolId, actor,
  to:       await loginOfStaff(record.staffId, schoolId),
  type:     TYPES.TRAINING,
  ...text(record.status === "verified" ? "staffTrainingConfirmed" : "staffTrainingSentBack", { training: record.trainingName, reason: record.rejectReason }),
  deepLink: "/staff/training",
}));

/** stage: "30" | "7" | "expired" (staffDevelopmentReminders.js). */
const trainingExpiry = quietly(async ({ schoolId, row, stage }) => send({
  schoolId,
  to:       await loginOfStaff(row.staffId, schoolId),
  type:     TYPES.TRAINING,
  ...text(stage === "expired" ? "staffTrainingExpired" : "staffTrainingExpiring", { training: row.trainingName, date: row.expiresOn }),
  deepLink: "/staff/training",
}));

const SESSION_TEXT = { invited: "staffTrainingInvited", tomorrow: "staffTrainingTomorrow", cancelled: "staffTrainingCancelled" };

/** what: "invited" (new or moved) | "tomorrow" | "cancelled". */
const trainingSession = quietly(async (what, { schoolId, session, staffIds }, { actor } = {}) => send({
  schoolId, actor,
  to:       (await Promise.all(staffIds.map(id => loginOfStaff(id, schoolId)))).flat(),
  type:     TYPES.TRAINING,
  ...text(SESSION_TEXT[what], {
    training: session.trainingName, date: session.date, time: fmt12(session.startTime),
    place: session.place, ...(session.place ? { _variant: "place" } : {}),
  }),
  deepLink: "/staff/training",
}));

/** Monday's count of required training not in order: the training managers. */
const trainingWeekly = quietly(async ({ schoolId, lacking, expiring }) => send({
  schoolId,
  to:       await staffWith({ schoolId, routeKey: "staff-training-manage" }),
  type:     TYPES.TRAINING,
  ...text("staffTrainingWeekly", { lacking, expiring }),
  deepLink: "/staff/training/manage",
}));

// ── One person's list ────────────────────────────────────────────────

/** Newest first, re-worded in the reader's language as it is now. */
async function list({ schoolId, userId, limit = 50 }) {
  const [snap, langs] = await Promise.all([
    items(schoolId, userId).orderBy("createdAt", "desc").limit(limit).get(),
    staffLanguages([userId], schoolId),
  ]);
  const lang = langs.get(userId) || "en";
  return snap.docs.map(d => localise({ ...d.data(), id: d.id }, lang));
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
  TYPES, _send: send,
  pickupDecided, incidentReported, documentReceived, incidentAcknowledged, leaveRequested, leaveDecided,
  medicationRequested, medicationStopped, medicationReminder,
  chatMessageReceived, visitorArrived, visitorRemarksNeeded, visitorRemarksReminder, enquiryFollowUps,
  checklistOverdue, checklistEscalated,
  storeOrderPlaced,
  reelIdeas,
  franchiseAudit, franchiseFixReturned, franchisePlanSent,
  schoolSignupReceived, platformAlert,
  jobApplicationReceived, interviewAssigned, interviewToday,
  trainingSentIn, trainingChecked, trainingExpiry, trainingSession, trainingWeekly,
  staffWith,
  list, unreadCount, markRead, markAllRead,
  shouldPush,
};
