/**
 * chatService.js — Parent Chat
 * ─────────────────────────────────────────────────────────────────────
 * Each child has one conversation with the centre. The child's parents
 * write on one side; on the other, every staff member holding the
 * "parent_chat" module (teachers and the admin tier) reads and replies,
 * and each reply carries its writer's name.
 *
 * There is no teacher-to-class record on the server yet, so a message goes
 * to the centre rather than to "the class teacher".
 *
 * Collections
 *   chatThreads/{schoolId}__{studentId}
 *     The id is deterministic: one conversation per child per school, found
 *     without a query and never duplicated by two first messages at once.
 *     schoolId, centerId, studentId, studentName, class,
 *     lastMessageAt, lastText, lastSide ("parent" | "school"),
 *     lastSenderId, lastSenderName,
 *     readBy        { [userId]: ISO }  each reader's own unread marker
 *     parentReadAt  latest time any parent opened it  ("Seen" for staff)
 *     staffReadAt   latest time any staff opened it   ("Seen" for parents)
 *     createdAt, updatedAt
 *
 *   chatMessages/{id}
 *     threadId, schoolId, studentId,
 *     side ("parent" | "school"), senderId, senderName, senderRole,
 *     text, hasPhoto, createdAt
 *     Read newest-first by (threadId ==, createdAt desc): composite index
 *     in firestore.indexes.json.
 *
 *   chatPhotos/{messageId}
 *     photo (inline base64, same size rule as gate photos), threadId, schoolId
 *     Kept apart so loading a conversation never ships the pictures.
 *
 * firestore.rules has no rule for these, so browsers are refused: API only.
 */

const { db } = require("../firebaseAdmin");
const { photoTooLarge } = require("../utils/photo");

const threads  = () => db.collection("chatThreads");
const messages = () => db.collection("chatMessages");
const photos   = () => db.collection("chatPhotos");
const nowISO = () => new Date().toISOString();

const MAX_TEXT   = 2000;
const PAGE_SIZE  = 50;
const PREVIEW    = 120;
const SIDES      = ["parent", "school"];

class ChatError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "ChatError";
    this.status = status;
    this.code = code;
  }
}

const threadId = (schoolId, studentId) => `${schoolId}__${studentId}`;

function preview(message) {
  if (message.text) return message.text.length > PREVIEW ? `${message.text.slice(0, PREVIEW - 1)}…` : message.text;
  return message.hasPhoto ? "📷 Photo" : "";
}

/**
 * `side` is the viewer's side when known. Staff pass "school": a colleague's
 * reply is not something waiting for them, only a parent's message is, so the
 * inbox's dot means a parent is waiting (matches the Home "Parent messages"
 * card). Parents' views leave it out and keep per-person unread.
 */
function shapeThread(snap, viewerId, side = "") {
  const d = snap.data ? snap.data() : snap;
  const readAt = (d.readBy || {})[viewerId] || "";
  const lastAt = d.lastMessageAt || "";
  return {
    id:             snap.id || d.id,
    schoolId:       d.schoolId || "",
    centerId:       d.centerId || "",
    studentId:      d.studentId || "",
    studentName:    d.studentName || "",
    class:          d.class || "",
    lastMessageAt:  lastAt,
    lastText:       d.lastText || "",
    lastSide:       d.lastSide || "",
    lastSenderName: d.lastSenderName || "",
    parentReadAt:   d.parentReadAt || "",
    staffReadAt:    d.staffReadAt || "",
    // Unread for this viewer: something newer than their last look that they did not write.
    unread:         !!lastAt && lastAt > readAt && d.lastSenderId !== viewerId
                    && (!side || d.lastSide !== side),
  };
}

function shapeMessage(snap) {
  const d = snap.data ? snap.data() : snap;
  return {
    id:         snap.id || d.id,
    side:       d.side || "",
    senderId:   d.senderId || "",
    senderName: d.senderName || "",
    senderRole: d.senderRole || "",
    text:       d.text || "",
    hasPhoto:   !!d.hasPhoto,
    createdAt:  d.createdAt || "",
  };
}

async function getThread(schoolId, studentId, viewerId) {
  if (!schoolId || !studentId) return null;
  const snap = await threads().doc(threadId(schoolId, studentId)).get();
  return snap.exists ? shapeThread(snap, viewerId) : null;
}

/** Every conversation in a school, most recent first: the staff inbox. */
async function listThreads(schoolId, viewerId) {
  const snap = await threads().where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => shapeThread(d, viewerId, "school"))
    .filter(t => t.lastMessageAt)
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
}

/** Conversations for some children (a parent's), keyed by studentId. */
async function threadsForStudents(schoolId, studentIds, viewerId) {
  const found = await Promise.all((studentIds || []).map(id => getThread(schoolId, id, viewerId)));
  return found.filter(Boolean);
}

/**
 * Up to PAGE_SIZE messages, oldest first. `before` (an ISO time) pages back
 * from there; `hasMore` says whether older ones remain.
 */
async function listMessages(schoolId, studentId, { before } = {}) {
  let q = messages().where("threadId", "==", threadId(schoolId, studentId));
  if (before) q = q.where("createdAt", "<", before);
  const snap = await q.orderBy("createdAt", "desc").limit(PAGE_SIZE + 1).get();
  const docs = snap.docs.slice(0, PAGE_SIZE);
  return { messages: docs.map(shapeMessage).reverse(), hasMore: snap.docs.length > PAGE_SIZE };
}

/**
 * Write one message and bring the conversation up to date, creating it on
 * the first message. The writer has read everything up to their own message.
 *
 *   student: { schoolId, centerId, studentId, studentName, class }
 *   sender:  { userId, name, role, side }
 */
async function postMessage({ text, photo }, { student, sender }) {
  const body = typeof text === "string" ? text.trim() : "";
  const pic = typeof photo === "string" && photo.startsWith("data:image/") ? photo : "";

  if (!SIDES.includes(sender.side)) throw new ChatError("Unknown sender.", 500, "BAD_SIDE");
  if (!body && !pic) throw new ChatError("Write a message or add a photo.", 400, "EMPTY");
  if (body.length > MAX_TEXT) throw new ChatError(`A message can be at most ${MAX_TEXT} characters.`, 400, "TOO_LONG");
  if (photoTooLarge(pic)) throw new ChatError("The photo is too large.", 413, "PHOTO_TOO_LARGE");

  const tid = threadId(student.schoolId, student.studentId);
  const now = nowISO();
  const ref = messages().doc();
  const message = {
    id:         ref.id,
    threadId:   tid,
    schoolId:   student.schoolId,
    studentId:  student.studentId,
    side:       sender.side,
    senderId:   sender.userId || "",
    senderName: sender.name || "",
    senderRole: sender.role || "",
    text:       body,
    hasPhoto:   !!pic,
    createdAt:  now,
  };

  await ref.set(message);
  if (pic) {
    await photos().doc(ref.id).set({ messageId: ref.id, threadId: tid, schoolId: student.schoolId, photo: pic, createdAt: now });
  }

  const threadRef = threads().doc(tid);
  const existing = await threadRef.get();
  const update = {
    schoolId:       student.schoolId,
    centerId:       student.centerId || "",
    studentId:      student.studentId,
    studentName:    student.studentName || "",
    class:          student.class || "",
    lastMessageAt:  now,
    lastText:       preview(message),
    lastSide:       message.side,
    lastSenderId:   message.senderId,
    lastSenderName: message.senderName,
    [`readBy.${message.senderId}`]: now,
    [message.side === "parent" ? "parentReadAt" : "staffReadAt"]: now,
    updatedAt:      now,
  };
  if (existing.exists) {
    await threadRef.update(update);
  } else {
    const { [`readBy.${message.senderId}`]: _, ...rest } = update;
    await threadRef.set({ ...rest, readBy: { [message.senderId]: now }, parentReadAt: rest.parentReadAt || "",
      staffReadAt: rest.staffReadAt || "", createdAt: now });
  }

  return { message: shapeMessage(message), thread: { id: tid, ...update } };
}

/**
 * The viewer has seen the conversation up to now. Writes only when there is
 * something new, so a screen polling for messages does not write every time.
 */
async function markRead(schoolId, studentId, { userId, side }) {
  const ref = threads().doc(threadId(schoolId, studentId));
  const snap = await ref.get();
  if (!snap.exists || !userId) return false;
  const d = snap.data();
  if ((d.readBy || {})[userId] >= (d.lastMessageAt || "")) return false;
  const now = nowISO();
  await ref.update({
    [`readBy.${userId}`]: now,
    [side === "parent" ? "parentReadAt" : "staffReadAt"]: now,
  });
  return true;
}

/** A message's photo, if the message belongs to this school (and child, when given). */
async function getPhoto(messageId, { schoolId, studentIds } = {}) {
  if (!messageId) return null;
  const snap = await messages().doc(messageId).get();
  if (!snap.exists) return null;
  const m = snap.data();
  if (m.schoolId !== schoolId) return null;
  if (studentIds && !studentIds.includes(m.studentId)) return null;
  if (!m.hasPhoto) return "";
  const p = await photos().doc(messageId).get();
  return p.exists ? p.data().photo || "" : "";
}

module.exports = {
  ChatError, MAX_TEXT, PAGE_SIZE,
  threadId, getThread, listThreads, threadsForStudents, listMessages, postMessage, markRead, getPhoto,
};
