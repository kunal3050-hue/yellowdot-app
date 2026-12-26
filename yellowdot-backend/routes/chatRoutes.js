/**
 * chatRoutes.js — Parent Chat · staff API
 *
 *   GET  /api/chat/threads                          — the school's conversations, newest first
 *   GET  /api/chat/threads/:studentId?before=&since= — one child's conversation (marks it read)
 *   POST /api/chat/threads/:studentId/messages      — reply, or start a conversation
 *   GET  /api/chat/messages/:id/photo               — a message's photo
 *
 * Parents write through /api/parent/chat* in parentRoutes.js, never here.
 *
 * Every route needs a staff account holding the "parent_chat" module. A
 * conversation belongs to the centre, not to one teacher: everyone holding
 * the module, the admin tier included, can read and reply to any of them in
 * their school.
 */

const express = require("express");
const router  = express.Router();
const svc        = require("../services/chatService");
const notif      = require("../services/notificationService");
const studentSvc = require("../services/studentService");
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { text } = require("../services/notificationText");

router.use("/api/chat", authenticate, blockUnknown, staffOnly, authorizeRoute("parent-chat"));

const me = req => req.user.accountId || req.user.userId;

function sendError(res, err, where) {
  if (err && err.name === "ChatError") return res.status(err.status).json({ error: err.message, code: err.code });
  console.error(`[${where}]`, err?.message);
  return res.status(500).json({ error: "Could not complete the chat request." });
}

/** The child, if they are in this staff member's school. */
async function studentHere(req) {
  const student = await studentSvc.getOne(req.params.studentId);
  if (!student || student.schoolId !== req.user.schoolId) return null;
  return { ...student, studentId: student.studentId || req.params.studentId };
}

router.get("/api/chat/threads", async (req, res) => {
  try {
    res.json({ threads: await svc.listThreads(req.user.schoolId, me(req)) });
  } catch (e) { sendError(res, e, "GET /api/chat/threads"); }
});

router.get("/api/chat/threads/:studentId", async (req, res) => {
  try {
    const student = await studentHere(req);
    if (!student) return res.status(404).json({ error: "Child not found." });
    const { schoolId } = req.user;
    const thread = await svc.getThread(schoolId, student.studentId, me(req));
    const shown = { studentId: student.studentId, studentName: student.studentName || "", class: student.class || "" };

    // A poll with nothing new since the caller's last look: one read, no writes.
    if (req.query.since && (!thread || thread.lastMessageAt <= req.query.since)) {
      return res.json({ unchanged: true, thread: thread || null, student: shown });
    }
    const page = thread ? await svc.listMessages(schoolId, student.studentId, { before: req.query.before }) : { messages: [], hasMore: false };
    if (thread && !req.query.before) await svc.markRead(schoolId, student.studentId, { userId: me(req), side: "school" });
    res.json({ thread: thread ? { ...thread, unread: false } : null, student: shown, ...page });
  } catch (e) { sendError(res, e, "GET /api/chat/threads/:studentId"); }
});

router.post("/api/chat/threads/:studentId/messages", async (req, res) => {
  try {
    const student = await studentHere(req);
    if (!student) return res.status(404).json({ error: "Child not found." });
    const { message } = await svc.postMessage(req.body || {}, {
      student,
      sender: { userId: me(req), name: req.user.name || "", role: req.user.role || "", side: "school" },
    });

    notif.notifyAsync(() => notif.fireForStudent(student.studentId, req.user.schoolId, {
      type:     notif.TYPES.CHAT_MESSAGE,
      childId:  student.studentId,
      ...text(message.text ? "chatMessage" : "chatPhoto", {
        sender: message.senderName, text: message.text ? message.text.slice(0, 160) : undefined,
        _variant: message.senderName ? undefined : "school",
      }),
      deepLink: `/parent-chat?child=${encodeURIComponent(student.studentId)}`,
    }));

    res.status(201).json({ message });
  } catch (e) { sendError(res, e, "POST /api/chat/threads/:studentId/messages"); }
});

router.get("/api/chat/messages/:id/photo", async (req, res) => {
  try {
    const photo = await svc.getPhoto(req.params.id, { schoolId: req.user.schoolId });
    if (photo === null) return res.status(404).json({ error: "Message not found." });
    res.json({ photo });
  } catch (e) { sendError(res, e, "GET /api/chat/messages/:id/photo"); }
});

module.exports = router;
