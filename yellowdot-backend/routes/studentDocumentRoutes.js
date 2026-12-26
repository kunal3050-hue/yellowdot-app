/**
 * studentDocumentRoutes.js — a child's documents, for staff and for parents
 *
 *   GET    /api/students/:studentId/documents            list, what is missing, what I may do
 *   POST   /api/students/:studentId/documents            the file itself as the body
 *   GET    /api/students/:studentId/documents/:id/file
 *   PATCH  /api/students/:studentId/documents/:id        { sharedWithParents }
 *   DELETE /api/students/:studentId/documents/:id
 *
 *   GET    /api/parent/child/:studentId/documents        only what the school shared
 *   POST   /api/parent/child/:studentId/documents
 *   GET    /api/parent/child/:studentId/documents/:id/file
 *
 * An upload names itself in headers (X-Document-Type, X-File-Name, both
 * URI-encoded) and not in the address, which ends up in server logs.
 *
 * Staff access follows the "Documents" row of Roles & Permissions. Whoever can
 * edit the child's record may also see and add papers.
 */
const express = require("express");
const router  = express.Router();
const { authenticate, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const studentSvc  = require("../services/studentService");
const parentSvc   = require("../services/parentProfileService");
const staffNotif  = require("../services/staffNotificationService");
const svc         = require("../services/studentDocumentService");

const STAFF  = "/api/students/:studentId/documents";
const PARENT = "/api/parent/child/:studentId/documents";

function abilities(user) {
  if (isBypassRole(user.role)) return { view: true, upload: true, remove: true };
  const docs  = user.roleMatrix?.documents || {};
  const edits = user.roleMatrix?.students?.edit === true;
  // The roles screen saves "upload"; built-in roles were seeded with "create".
  const upload = edits || (docs.upload ?? docs.create) === true;
  return { view: edits || docs.view === true, upload, remove: docs.delete === true };
}

const handle = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e instanceof svc.DocumentError) return res.status(e.status).json({ error: e.message });
    console.error(`[${req.method} student documents]`, e.message);
    res.status(500).json({ error: "Something went wrong with this document. Please try again." });
  }
};

/** Puts the child on the request, or answers for it. Another school's child is "not found". */
const staffFor = ability => [authenticate, staffOnly, async (req, res, next) => {
  try {
    req.can = abilities(req.user);
    if (!req.can[ability]) return res.status(403).json({ error: "Your role does not allow this. Ask an admin to change it in Roles & Permissions." });
    const student = await studentSvc.getOne(req.params.studentId);
    if (!student || student.schoolId !== req.user.schoolId) return res.status(404).json({ error: "Student not found." });
    req.child = { schoolId: student.schoolId, studentId: student.studentId };
    next();
  } catch (e) {
    console.error("[student documents]", e.message);
    res.status(500).json({ error: "Could not check this student." });
  }
}];

const parentFor = [authenticate, blockUnknown, async (req, res, next) => {
  try {
    if (req.user.role !== "parent") return res.status(403).json({ error: "This endpoint is for parents only.", code: "PARENT_ONLY" });
    const parent  = await parentSvc.getOrCreateParent(req.user, { sync: true });   // an unlinked parent loses access at once
    const own     = parent?.studentIds?.includes(req.params.studentId);
    const student = own ? await studentSvc.getOne(req.params.studentId) : null;
    if (!student || student.schoolId !== parent.schoolId) return res.status(404).json({ error: "Child not found or not linked to this account." });
    req.child   = { schoolId: student.schoolId, studentId: student.studentId };
    req.student = student;
    next();
  } catch (e) {
    console.error("[parent documents]", e.message);
    res.status(500).json({ error: "Could not check this child." });
  }
}];

// Runs after the access check, so a stranger's upload is never read in.
const rawFile = express.raw({ type: () => true, limit: svc.MAX_BYTES });
const body = (req, res, next) => rawFile(req, res, err => {
  if (!err) return next();
  const big = err.type === "entity.too.large";
  res.status(big ? 413 : 400).json({ error: big ? "The file is too large. The limit is 10 MB." : "The file did not arrive in full. Please try again." });
});

function header(req, name) {
  try { return decodeURIComponent(req.get(name) || ""); } catch { return ""; }
}
const uploaded = req => ({
  ...req.child, type: header(req, "X-Document-Type"), fileName: header(req, "X-File-Name"), buffer: req.body, actor: req.user,
});

function sendFile(res, { buffer, contentType, fileName }) {
  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(buffer);
}

// ── Staff ────────────────────────────────────────────────────────────
router.get(STAFF, staffFor("view"), handle(async (req, res) => {
  res.json({ ...(await svc.list(req.child)), can: req.can });
}));

router.post(STAFF, staffFor("upload"), body, handle(async (req, res) => {
  res.status(201).json({ document: await svc.add(uploaded(req)) });
}));

router.get(`${STAFF}/:id/file`, staffFor("view"), handle(async (req, res) => {
  sendFile(res, await svc.open({ ...req.child, id: req.params.id }));
}));

router.patch(`${STAFF}/:id`, staffFor("upload"), handle(async (req, res) => {
  const shared = req.body?.sharedWithParents;
  if (typeof shared !== "boolean") return res.status(400).json({ error: "sharedWithParents must be true or false." });
  res.json({ document: await svc.setShared({ ...req.child, id: req.params.id, shared }) });
}));

router.delete(`${STAFF}/:id`, staffFor("remove"), handle(async (req, res) => {
  await svc.remove({ ...req.child, id: req.params.id });
  res.json({ success: true });
}));

// ── Parents ──────────────────────────────────────────────────────────
router.get(PARENT, parentFor, handle(async (req, res) => {
  res.json(await svc.list({ ...req.child, parentView: true }));
}));

router.post(PARENT, parentFor, body, handle(async (req, res) => {
  const document = await svc.add({ ...uploaded(req), sharedWithParents: true, fromParent: true });
  staffNotif.documentReceived(document, { student: req.student });
  res.status(201).json({ document });
}));

router.get(`${PARENT}/:id/file`, parentFor, handle(async (req, res) => {
  sendFile(res, await svc.open({ ...req.child, id: req.params.id, parentView: true }));
}));

module.exports = router;
