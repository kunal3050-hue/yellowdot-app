/**
 * notificationService.js — Platform notification engine (Parent Module V2)
 * ─────────────────────────────────────────────────────────────────────────
 * Reusable service any backend module can call to create, read, and manage
 * parent-facing notifications.
 *
 * Collection: notifications/{id}
 *   id, parentId, childId, schoolId, type, title, message,
 *   read, createdAt, deepLink, priority, batchKey, batchCount
 *
 * Usage from a controller:
 *   const notif = require("../services/notificationService");
 *   notif.notifyAsync(() => notif.fireForStudent("YD001", "ydseawoods", {
 *     type: notif.TYPES.CHILD_CHECKED_IN,
 *     title: "Aarav checked in",
 *     message: "Aarav has checked in at Yellow Dot Preschool.",
 *     deepLink: "/parent-attendance",
 *   }));
 *
 * Anti-spam:
 *   Use batchKey to coalesce multiple rapid notifications of the same kind
 *   (e.g. bulk memory uploads). If a notification with the same batchKey
 *   was created within BATCH_WINDOW_MS, the existing one is updated with
 *   an incremented count and revised message.
 *
 * FCM Push:
 *   A push is also sent to every device in the parent's parents/{uid} doc
 *   (fcmTokens), via firebase-admin messaging.
 */

const { db } = require("../firebaseAdmin");
const { getMessaging } = require("firebase-admin/messaging");
const { webPushMessage, newPushId, isDeadToken, DEAD_TOKEN } = require("./pushMessage");
const { isDemoSchool } = require("./demoSchool");
const { FieldValue } = require("firebase-admin/firestore");
const { render, localise, text } = require("./notificationText");
const languageSvc = require("./languageService");
const parentMessages = require("./parentMessageService");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const nowISO    = () => new Date().toISOString();

// ── Notification types ────────────────────────────────────────────
const TYPES = {
  // Attendance
  CHILD_CHECKED_IN:   "attendance_checkin",
  CHILD_CHECKED_OUT:  "attendance_checkout",
  ATTENDANCE_MARKED:  "attendance_marked",
  // Daily Care
  NAP_STARTED:        "nap_started",
  NAP_ENDED:          "nap_ended",
  FOOD_CONSUMPTION:   "food_consumption",
  CARE_LOGGED:        "care_logged",
  MEDICATION_GIVEN:     "medication_given",
  MEDICATION_SKIPPED:   "medication_skipped",
  MEDICATION_CANCELLED: "medication_cancelled",
  MEDICATION_CORRECTED: "medication_corrected",
  // Memories & Activities
  NEW_MEMORY:         "new_memory",
  NEW_ACTIVITY:       "new_activity",
  // Child Journey
  NEW_OBSERVATION:    "new_observation",
  NEW_ARTWORK:        "new_artwork",
  MILESTONE_ACHIEVED: "milestone_achieved",
  ANNUAL_BOOK_READY:  "annual_book_ready",
  // School Communication
  HOLIDAY_ANNOUNCED:  "holiday_announced",
  CIRCULAR_PUBLISHED: "circular_published",
  ANNOUNCEMENT:       "announcement",
  // Parent Chat
  CHAT_MESSAGE:       "chat_message",
  EMERGENCY_CLOSURE:  "emergency_closure",
  // Events
  EVENT_CREATED:      "event_created",
  EVENT_UPDATED:      "event_updated",
  EVENT_REMINDER:     "event_reminder",
  // Incidents
  INCIDENT_REPORTED:  "incident_reported",
  INCIDENT_UPDATED:   "incident_updated",
  INCIDENT_ACKNOWLEDGED: "incident_acknowledged",
  CRITICAL_INCIDENT:  "critical_incident",
  // PTM (Parent-Teacher Meetings)
  PTM_CREATED:        "ptm_created",
  PTM_BOOKED:         "ptm_booked",
  PTM_RESCHEDULED:    "ptm_rescheduled",
  PTM_CANCELLED:      "ptm_cancelled",
  PTM_REMINDER:       "ptm_reminder",
  // Security
  PICKUP_REQUEST:     "pickup_request",
  FEE_INVOICE:        "fee_invoice",
  FEE_PAYMENT:        "payment_received",   // the parent app's Billing filter already uses this name
  FEE_INVOICE_VOID:   "fee_invoice_void",
  FEE_PAYMENT_REVERSED: "payment_reversed",
  FEE_REMINDER:       "fee_reminder",
  FEE_DUE_TODAY:      "fee_due_today",
  FEE_OVERDUE:        "fee_overdue",
  // Digital Forms & Consent
  CONSENT_REQUESTED:  "consent_requested",
  CONSENT_REMINDER:   "consent_reminder",
  CONSENT_RECORDED:   "consent_recorded",
  // Lesson Plans & Curriculum
  LESSON_PLAN_SHARED: "lesson_plan_shared",
  // Assessments & Progress Reports
  PROGRESS_REPORT_PUBLISHED: "progress_report_published",
  // Transport tracking
  TRANSPORT_BOARDED:  "transport_boarded",
  TRANSPORT_DROPPED:  "transport_dropped",
  TRANSPORT_NEAR_STOP: "transport_near_stop",
  // Vaccination & growth
  VACCINE_DUE:             "vaccine_due",
  VACCINE_OVERDUE:         "vaccine_overdue",
  VACCINE_RECORD_RETURNED: "vaccine_record_returned",
  VACCINE_CARD_REQUEST:    "vaccine_card_request",
  // Home activities
  HOME_ACTIVITIES_SENT:   "home_activities_sent",
  HOME_ACTIVITY_REMINDER: "home_activity_reminder",
  // Daycare extra hours
  DAYCARE_EXTRA_HOURS: "daycare_extra_hours",
};

// ── Priority levels ───────────────────────────────────────────────
const PRIORITY = {
  HIGH:   "high",
  MEDIUM: "medium",
  LOW:    "low",
};

const TYPE_META = {
  [TYPES.CHILD_CHECKED_IN]:  { priority: PRIORITY.HIGH   },
  [TYPES.CHILD_CHECKED_OUT]: { priority: PRIORITY.HIGH   },
  [TYPES.ATTENDANCE_MARKED]: { priority: PRIORITY.MEDIUM },
  [TYPES.NAP_STARTED]:       { priority: PRIORITY.MEDIUM },
  [TYPES.NAP_ENDED]:         { priority: PRIORITY.MEDIUM },
  [TYPES.FOOD_CONSUMPTION]:  { priority: PRIORITY.MEDIUM },
  [TYPES.CARE_LOGGED]:       { priority: PRIORITY.MEDIUM },
  [TYPES.MEDICATION_GIVEN]:     { priority: PRIORITY.HIGH   },
  [TYPES.MEDICATION_SKIPPED]:   { priority: PRIORITY.HIGH   },
  [TYPES.MEDICATION_CANCELLED]: { priority: PRIORITY.HIGH   },
  [TYPES.MEDICATION_CORRECTED]: { priority: PRIORITY.HIGH   },
  [TYPES.NEW_MEMORY]:        { priority: PRIORITY.MEDIUM },
  [TYPES.NEW_ACTIVITY]:      { priority: PRIORITY.MEDIUM },
  [TYPES.NEW_OBSERVATION]:   { priority: PRIORITY.MEDIUM },
  [TYPES.NEW_ARTWORK]:       { priority: PRIORITY.LOW    },
  [TYPES.MILESTONE_ACHIEVED]:{ priority: PRIORITY.HIGH   },
  [TYPES.ANNUAL_BOOK_READY]: { priority: PRIORITY.MEDIUM },
  [TYPES.HOLIDAY_ANNOUNCED]: { priority: PRIORITY.LOW    },
  [TYPES.CIRCULAR_PUBLISHED]:{ priority: PRIORITY.LOW    },
  [TYPES.ANNOUNCEMENT]:      { priority: PRIORITY.LOW    },
  [TYPES.CHAT_MESSAGE]:      { priority: PRIORITY.HIGH   },
  [TYPES.EMERGENCY_CLOSURE]: { priority: PRIORITY.HIGH   },
  [TYPES.EVENT_CREATED]:     { priority: PRIORITY.MEDIUM },
  [TYPES.EVENT_UPDATED]:     { priority: PRIORITY.LOW    },
  [TYPES.EVENT_REMINDER]:    { priority: PRIORITY.MEDIUM },
  [TYPES.INCIDENT_REPORTED]:    { priority: PRIORITY.HIGH   },
  [TYPES.INCIDENT_UPDATED]:     { priority: PRIORITY.MEDIUM },
  [TYPES.INCIDENT_ACKNOWLEDGED]:{ priority: PRIORITY.LOW    },
  [TYPES.CRITICAL_INCIDENT]:    { priority: PRIORITY.HIGH   },
  [TYPES.PICKUP_REQUEST]:       { priority: PRIORITY.HIGH   },
  [TYPES.PTM_CREATED]:       { priority: PRIORITY.MEDIUM },
  [TYPES.PTM_BOOKED]:        { priority: PRIORITY.MEDIUM },
  [TYPES.PTM_RESCHEDULED]:   { priority: PRIORITY.MEDIUM },
  [TYPES.PTM_CANCELLED]:     { priority: PRIORITY.MEDIUM },
  [TYPES.PTM_REMINDER]:      { priority: PRIORITY.HIGH   },
  [TYPES.FEE_INVOICE]:       { priority: PRIORITY.MEDIUM },
  [TYPES.FEE_PAYMENT]:       { priority: PRIORITY.MEDIUM },
  [TYPES.FEE_INVOICE_VOID]:  { priority: PRIORITY.MEDIUM },
  [TYPES.FEE_PAYMENT_REVERSED]: { priority: PRIORITY.HIGH },
  [TYPES.FEE_REMINDER]:      { priority: PRIORITY.LOW    },
  [TYPES.FEE_DUE_TODAY]:     { priority: PRIORITY.MEDIUM },
  [TYPES.FEE_OVERDUE]:       { priority: PRIORITY.HIGH   },
  [TYPES.CONSENT_REQUESTED]: { priority: PRIORITY.HIGH   },
  [TYPES.CONSENT_REMINDER]:  { priority: PRIORITY.HIGH   },
  [TYPES.CONSENT_RECORDED]:  { priority: PRIORITY.MEDIUM },
  [TYPES.LESSON_PLAN_SHARED]: { priority: PRIORITY.LOW  },
  [TYPES.PROGRESS_REPORT_PUBLISHED]: { priority: PRIORITY.MEDIUM },
  [TYPES.TRANSPORT_BOARDED]:   { priority: PRIORITY.HIGH },
  [TYPES.TRANSPORT_DROPPED]:   { priority: PRIORITY.HIGH },
  [TYPES.TRANSPORT_NEAR_STOP]: { priority: PRIORITY.HIGH },
  [TYPES.VACCINE_DUE]:             { priority: PRIORITY.HIGH },
  [TYPES.VACCINE_OVERDUE]:         { priority: PRIORITY.HIGH },
  [TYPES.VACCINE_RECORD_RETURNED]: { priority: PRIORITY.MEDIUM },
  [TYPES.VACCINE_CARD_REQUEST]:    { priority: PRIORITY.MEDIUM },
  [TYPES.HOME_ACTIVITIES_SENT]:   { priority: PRIORITY.MEDIUM },
  [TYPES.HOME_ACTIVITY_REMINDER]: { priority: PRIORITY.LOW },
  [TYPES.DAYCARE_EXTRA_HOURS]: { priority: PRIORITY.MEDIUM },
};

// Anti-spam: within this window, batch notifications with the same batchKey
const BATCH_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

// ── Collection helper ─────────────────────────────────────────────
const col = () => db.collection("notifications");

// ── Shape a notification doc ──────────────────────────────────────
function buildDoc({ parentId, childId = null, schoolId, type, title, message, deepLink = null, batchKey = null, template = null }) {
  const meta = TYPE_META[type] || { priority: PRIORITY.LOW };
  return {
    parentId,
    childId,
    schoolId,
    type,
    title,
    message,
    // Module 62: re-rendered in each parent's language (notificationText.js).
    ...(template ? { templateKey: template.key, templateParams: template.params || {} } : {}),
    read:       false,
    createdAt:  nowISO(),
    deepLink,
    priority:   meta.priority,
    batchKey,
    batchCount: 1,
  };
}

// ── Resolve parent UIDs for a given student ───────────────────────
// Uses a single array-contains filter (no composite index required).
// schoolId isolation is enforced in-memory after the fetch.
async function getParentsByStudentId(studentId, schoolId = SCHOOL_ID) {
  if (!studentId) return [];
  const snap = await db.collection("parents")
    .where("studentIds", "array-contains", studentId)
    .get();
  return snap.docs
    .map(d => ({ uid: d.id, ...d.data() }))
    .filter(p => p.schoolId === schoolId);
}

// ── Resolve all parents for a school (for school-wide notifications) ──
async function getAllParents(schoolId = SCHOOL_ID) {
  const snap = await db.collection("parents")
    .where("schoolId", "==", schoolId)
    .get();
  return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
}

// ── Each parent's language (module 62) ───────────────────────────
// Their own choice if the school still offers it, else the school default.
// One read per school and one batched read of preferences, so a school-wide
// alert costs two reads however many parents it reaches. Never throws: a
// parent whose language cannot be read gets English.
async function languagesFor(parents) {
  const out = new Map(parents.map(p => [p.uid, "en"]));
  try {
    const schoolIds = [...new Set(parents.map(p => p.schoolId).filter(Boolean))];
    const schools = new Map(await Promise.all(schoolIds.map(async id => [id, await languageSvc.getSchoolLanguages(id)])));
    // Nothing to look up while every school offers English only.
    if (![...schools.values()].some(s => s.enabled.length > 1)) return out;
    const refs = parents.map(p => db.collection("languagePreferences").doc(p.uid));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    snaps.forEach((snap, i) => {
      const p = parents[i];
      const preferred = snap.exists ? snap.data().language : null;
      out.set(p.uid, languageSvc.effectiveLanguage(preferred, schools.get(p.schoolId)));
    });
  } catch (e) {
    console.warn(`[notificationService] language lookup failed: ${e.message}`);
  }
  return out;
}

/** One parent's language, for reading their own list. */
async function languageForParent(parent) {
  return (await languagesFor([parent])).get(parent.uid) || "en";
}

// ── A parent's phones ─────────────────────────────────────────────
// parents/{uid}.fcmTokens: newest last, at most MAX_DEVICES. Docs written
// before a parent could have more than one device hold a single `fcmToken`;
// it is still pushed to, and folded into the list by the next storeFcmToken.
const MAX_DEVICES = 5;
const tokensOf = parent =>
  [...new Set([parent.fcmToken, ...(parent.fcmTokens || [])].filter(Boolean))];

// Replaced by tests, which must never reach FCM.
let messaging = () => getMessaging();
function setMessagingForTests(fn) { messaging = fn || (() => getMessaging()); }

/** Forgets one device of a parent, wherever it is stored. */
async function forgetToken(parentId, token) {
  const ref = db.collection("parents").doc(parentId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const { fcmToken, fcmTokens = [] } = snap.data();
    const update = {};
    if (fcmTokens.includes(token)) update.fcmTokens = fcmTokens.filter(t => t !== token);
    if (fcmToken === token) update.fcmToken = FieldValue.delete();
    if (Object.keys(update).length) tx.update(ref, update);
  });
}

// ── Send an FCM push to every device the parent has ──────────────
async function sendPush(parent, payload, lang = "en") {
  const tokens = tokensOf(parent);
  if (!tokens.length || await isDemoSchool(parent.schoolId)) return;
  const { type, deepLink } = payload;
  const { title, message } = payload.template && lang !== "en"
    ? render(lang, payload.template.key, payload.template.params, payload)
    : payload;
  // One device failing must not stop the others.
  await Promise.all(tokens.map(token =>
    pushToDevice(parent, token, { type, title, message, deepLink })));
}

async function pushToDevice(parent, token, { type, title, message, deepLink }) {
  // Data-only: the service worker shows it once (see pushMessage.js).
  const pushId = newPushId();
  try {
    await messaging().send({ token, ...webPushMessage({ type, title, message, deepLink, pushId }) });
    console.log(`[push] sent id=${pushId} to=parent type=${type || "-"} accepted=1`);
  } catch (e) {
    // A token FCM calls dead is cleared so we stop trying. Logged, because
    // it is the only trace of a push that never left: usually the phone
    // signed out of this account and its browser now pushes for another.
    if (DEAD_TOKEN.has(e.code)) {
      console.warn(`[push] dropped id=${pushId} to=parent parent=${parent.uid} type=${type || "-"} ` +
        `reason=${e.code} tokenSavedAt=${parent.fcmTokenUpdatedAt || "-"}`);
      await forgetToken(parent.uid, token)
        .catch(err => console.warn(`[push] could not forget a dead device: ${err.message}`));
    } else {
      console.warn(`[push] failed id=${pushId} to=parent parent=${parent.uid} type=${type || "-"} error=${e.code || e.message}`);
    }
  }
}

// ── Anti-spam: check for a recent notification with the same batchKey ──
// Two equality filters (parentId + batchKey) use single-field indexes — no
// composite index required. Time window and ordering are applied in-memory.
async function findBatchable(parentId, batchKey, windowMs = BATCH_WINDOW_MS) {
  if (!batchKey) return null;
  const snap = await col()
    .where("parentId", "==", parentId)
    .where("batchKey", "==", batchKey)
    .get();
  if (snap.empty) return null;
  const cutoff = new Date(Date.now() - windowMs).toISOString();
  const recent = snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(d => (d.createdAt || "") >= cutoff)
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  return recent[0] || null;
}

// ── Create a single notification for one parent ───────────────────
// Respects batchKey dedup: if a recent batched notification exists, updates
// it with an incremented count instead of creating a new document.
// `lang` is the parent's language (languagesFor); English when not given.
// A batched update re-words the stored alert through `batchText(count)`,
// a `text()` result, or the older `batchMessageFn(count)` English string.
async function createOne(parent, payload, lang) {
  const { uid: parentId, schoolId } = parent;

  // Anti-spam check
  if (payload.batchKey) {
    const existing = await findBatchable(parentId, payload.batchKey);
    if (existing) {
      const newCount = (existing.batchCount || 1) + 1;
      const update = { batchCount: newCount };
      if (payload.batchText) {
        const t = payload.batchText(newCount);
        Object.assign(update, { message: t.message, templateKey: t.template.key, templateParams: t.template.params });
      } else {
        update.message = payload.batchMessageFn ? payload.batchMessageFn(newCount) : payload.message;
      }
      await col().doc(existing.id).update(update);
      return { id: existing.id, batched: true, count: newCount };
    }
  }

  const doc  = buildDoc({ parentId, schoolId, ...payload });
  const ref  = await col().add(doc);
  // Fire push in background — don't await so it never blocks
  sendPush(parent, payload, lang || (await languageForParent(parent))).catch(() => {});
  return { id: ref.id, batched: false };
}

// ── Fire a notification for all parents linked to a student ───────
async function fireForStudent(studentId, schoolId, payload) {
  // WhatsApp/SMS uses the numbers on the student record, so it also reaches
  // parents who never signed in and have no parents/{uid} doc.
  parentMessages.fromAlertAsync({ schoolId, studentId, payload });
  const parents = await getParentsByStudentId(studentId, schoolId);
  if (!parents.length) return [];
  const langs = await languagesFor(parents);
  const results = await Promise.all(parents.map(p => createOne(p, payload, langs.get(p.uid))));
  return results;
}

// ── Fire a notification for all parents in a school ───────────────
// Used for holidays, circulars, announcements, emergency closures.
// childId is null; each parent only sees one notification (not one per child).
async function fireForSchool(schoolId, payload) {
  parentMessages.fromAlertAsync({ schoolId, payload });
  const parents = await getAllParents(schoolId);
  if (!parents.length) return [];

  // Deduplicate by uid in case of duplicates in the collection
  const unique = [...new Map(parents.map(p => [p.uid, p])).values()];
  const langs = await languagesFor(unique);
  const results = await Promise.all(unique.map(p => createOne(p, { ...payload, childId: null }, langs.get(p.uid))));
  return results;
}

// ── Fire-and-forget wrapper — call from controllers ───────────────
// Prevents notification failures from breaking primary operations.
function notifyAsync(fn) {
  Promise.resolve().then(fn).catch(e => {
    console.error("[notificationService] async error:", e.message);
  });
}

// ═══════════════════════════════════════════════════════════════════
// READ / MANAGEMENT
// ═══════════════════════════════════════════════════════════════════

// ── List notifications for a parent ──────────────────────────────
// Single equality filter on parentId — no composite index required.
// Sorting, pagination, and type/child filtering are done in-memory.
// `lang`: the reader's language; alerts with a template are re-worded in it.
async function listNotifications({ parentId, childId, type, limit = 50, before, lang = "en" } = {}) {
  const snap = await col()
    .where("parentId", "==", parentId)
    .get();

  let docs = snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

  if (childId) docs = docs.filter(d => !d.childId || d.childId === childId);
  if (type)    docs = docs.filter(d => d.type === type);
  if (before)  docs = docs.filter(d => (d.createdAt || "") < before);

  return docs.slice(0, Number(limit) || 50).map(d => localise(d, lang));
}

// ── Unread count ──────────────────────────────────────────────────
async function getUnreadCount(parentId) {
  const snap = await col()
    .where("parentId", "==", parentId)
    .where("read", "==", false)
    .get();
  return snap.size;
}

// ── Mark one notification as read ────────────────────────────────
async function markRead(notificationId, parentId) {
  const ref  = col().doc(notificationId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  if (snap.data().parentId !== parentId) return null; // ownership check
  await ref.update({ read: true });
  return { id: notificationId, read: true };
}

// ── Mark all notifications as read for a parent ──────────────────
async function markAllRead(parentId) {
  const snap = await col()
    .where("parentId", "==", parentId)
    .where("read", "==", false)
    .get();

  if (snap.empty) return 0;

  const batch = db.batch();
  snap.docs.forEach(d => batch.update(d.ref, { read: true }));
  await batch.commit();
  return snap.size;
}

// ── Store FCM device token for a parent ──────────────────────────
// This device is added to the parent's others (phone, tablet, laptop) and
// taken from any other parent: a phone handed on must not keep getting alerts
// about the previous parent's child.
// Resolves to false, storing nothing, when FCM has already cancelled the token:
// the app must then get a new one (frontend services/pushDevice.js).
async function storeFcmToken(parentId, fcmToken) {
  if (!parentId || !fcmToken) return false;
  if (await isDeadToken(messaging(), fcmToken)) {
    console.warn(`[push] expired registration refused to=parent parent=${parentId}`);
    await forgetToken(parentId, fcmToken);
    return false;
  }
  const parents = db.collection("parents");
  const [inList, single] = await Promise.all([
    parents.where("fcmTokens", "array-contains", fcmToken).get(),
    parents.where("fcmToken", "==", fcmToken).get(),
  ]);
  const others = new Set([...inList.docs, ...single.docs].map(d => d.id).filter(id => id !== parentId));
  await Promise.all([...others].map(id => forgetToken(id, fcmToken)));

  const ref = parents.doc(parentId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error("Parent profile not found.");
    const kept = tokensOf(snap.data()).filter(t => t !== fcmToken);
    tx.update(ref, {
      fcmTokens: [...kept, fcmToken].slice(-MAX_DEVICES),
      fcmToken: FieldValue.delete(),
      fcmTokenUpdatedAt: nowISO(),
    });
  });
  return true;
}

/** Signing out on a device: it gets no more of this parent's alerts. */
async function removeFcmToken(parentId, fcmToken) {
  if (!parentId || !fcmToken) return;
  await forgetToken(parentId, fcmToken);
}

module.exports = {
  TYPES,
  PRIORITY,
  notifyAsync,
  fireForStudent,
  fireForSchool,
  createOne,
  listNotifications,
  getUnreadCount,
  markRead,
  markAllRead,
  storeFcmToken,
  removeFcmToken,
  setMessagingForTests,
  MAX_DEVICES,
  getParentsByStudentId,
  languagesFor,
  languageForParent,
  text,
};
