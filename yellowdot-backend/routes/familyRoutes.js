/**
 * familyRoutes.js — Family & Sibling Management REST API
 * ────────────────────────────────────────────────────────
 * All routes require a valid Firebase ID token + staff account.
 * Mutations require family_management permission.
 *
 * GET    /api/families                          List families (schoolId-scoped)
 * GET    /api/families/count                    Total active families (dashboard)
 * GET    /api/families/search?q=               Search by name / contact / code
 * GET    /api/families/:familyId               Get single family
 * POST   /api/families                          Create family
 * PUT    /api/families/:familyId               Update family
 * DELETE /api/families/:familyId               Delete family (unlinks all students)
 * POST   /api/families/:familyId/students/:studentId   Link student to family
 * DELETE /api/families/:familyId/students/:studentId   Unlink student from family
 * GET    /api/students/:studentId/family        Get the family linked to a student
 *
 * V2 — Notes
 * GET    /api/families/:familyId/notes          List notes
 * POST   /api/families/:familyId/notes          Add note
 * DELETE /api/families/:familyId/notes/:noteId  Delete note
 *
 * V2 — Documents (files live in privateFileStore; never a public link)
 * GET    /api/families/:familyId/documents               List documents
 * POST   /api/families/:familyId/documents               The file itself as the body;
 *                                                        X-Document-Type, X-File-Name headers (URI-encoded)
 * GET    /api/families/:familyId/documents/:docId/file   Download
 * DELETE /api/families/:familyId/documents/:docId        Delete document and its file
 *
 * V2 — Timeline
 * GET    /api/families/:familyId/timeline        Activity timeline
 *
 * Suggestions — children who share a parent phone/email
 * GET    /api/families/suggestions                       List
 * POST   /api/families/suggestions/apply   { key }       Create / join the family and link
 * POST   /api/families/suggestions/dismiss { key }       Never suggest this group again
 *
 * Fees — billing's collect tier only (COLLECT_ROLES), like /api/billing reads
 * GET    /api/families/:familyId/fees            Bills across the children + sibling discount
 *
 * Sibling discount percentages are edited only in Fee Adjustments
 * (/api/fee-adjustments/sibling-rules); the old /api/sibling-discount-rules
 * editor here let anyone holding Families change fee discounts, and is gone.
 */

const express = require("express");
const router  = express.Router();
const svc     = require("../services/familyService");
const { authenticate, authorizeRoute, staffOnly } = require("../middleware/authMiddleware");
const { checkTenantAccess } = require("../middleware/tenantRecordAccess");
const { isBypassRole } = require("../config/permissionsBackend");
const { COLLECT_ROLES } = require("../services/financialCapabilities");
const insights = require("../services/familyInsightsService");

const ROUTE_KEY   = "families";
const canView     = [authenticate, staffOnly, authorizeRoute(ROUTE_KEY)];
const canMutate   = [authenticate, staffOnly, authorizeRoute(ROUTE_KEY)];

/** A FamilyError carries its own status and a message for the person. */
function fail(res, err, where, fallback) {
  if (err && err.name === "FamilyError") {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
  console.error(`[${where}]`, err?.message);
  return res.status(500).json({ success: false, error: fallback });
}

const canSeeFees = user => isBypassRole(user.role) || COLLECT_ROLES.includes(user.role);

// ── Tenant guard for every :familyId route ─────────────────────────
// Fetches the family once, verifies it belongs to the caller's school,
// and stashes it on req.family so handlers don't need to re-fetch.
async function requireFamilyTenant(req, res, next) {
  try {
    const family = await svc.getOne(req.params.familyId);
    if (!family || !checkTenantAccess(req, family).allowed) {
      return res.status(404).json({ success: false, error: "Family not found." });
    }
    req.family = family;
    next();
  } catch (err) {
    console.error("[requireFamilyTenant]", err.message);
    res.status(500).json({ success: false, error: "Failed to verify family access." });
  }
}

// ── GET /api/families ──────────────────────────────────────────────

router.get("/api/families", ...canView, async (req, res) => {
  try {
    const { centerId, active } = req.query;
    const families = await svc.getAll({
      schoolId: req.user.schoolId,
      centerId,
      active,
    });
    res.json({ success: true, families });
  } catch (err) {
    console.error("[GET /api/families]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch families." });
  }
});

// ── GET /api/families/count ────────────────────────────────────────

router.get("/api/families/count", ...canView, async (req, res) => {
  try {
    const total = await svc.count(req.user.schoolId);
    res.json({ success: true, total });
  } catch (err) {
    console.error("[GET /api/families/count]", err.message);
    res.status(500).json({ success: false, error: "Failed to count families." });
  }
});

// ── GET /api/families/search ───────────────────────────────────────

router.get("/api/families/search", ...canView, async (req, res) => {
  try {
    const families = await svc.search(req.query.q, { schoolId: req.user.schoolId });
    res.json({ success: true, families });
  } catch (err) {
    console.error("[GET /api/families/search]", err.message);
    res.status(500).json({ success: false, error: "Failed to search families." });
  }
});

// ── Dues per family, for the list (before /:familyId) ─────────────

router.get("/api/families/dues", ...canView, async (req, res) => {
  if (!canSeeFees(req.user)) {
    return res.status(403).json({ success: false, error: "Your role cannot see fees.", code: "NO_FEES_ACCESS" });
  }
  try {
    res.json({ success: true, dues: await insights.dues(req.user.schoolId) });
  } catch (err) { fail(res, err, "GET /api/families/dues", "Failed to load family dues."); }
});

// ── Suggestions (before /:familyId, which would match "suggestions") ─

router.get("/api/families/suggestions", ...canView, async (req, res) => {
  try {
    res.json({ success: true, suggestions: await insights.suggestions(req.user.schoolId) });
  } catch (err) { fail(res, err, "GET /api/families/suggestions", "Failed to find family suggestions."); }
});

router.post("/api/families/suggestions/apply", ...canMutate, async (req, res) => {
  try {
    const key = req.body?.key;
    if (typeof key !== "string" || !key) return res.status(400).json({ success: false, error: "Suggestion key is required." });
    const result = await insights.applySuggestion(key, { schoolId: req.user.schoolId, actorUserId: req.user.userId });
    res.json({ success: true, ...result });
  } catch (err) { fail(res, err, "POST /api/families/suggestions/apply", "Failed to create the family."); }
});

router.post("/api/families/suggestions/dismiss", ...canMutate, async (req, res) => {
  try {
    await insights.dismiss(req.body?.key, { schoolId: req.user.schoolId, actorUserId: req.user.userId });
    res.json({ success: true });
  } catch (err) { fail(res, err, "POST /api/families/suggestions/dismiss", "Failed to dismiss the suggestion."); }
});

// ── GET /api/families/:familyId ────────────────────────────────────

router.get("/api/families/:familyId", ...canView, requireFamilyTenant, async (req, res) => {
  try {
    res.json({ success: true, family: req.family });
  } catch (err) {
    console.error("[GET /api/families/:familyId]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch family." });
  }
});

// ── POST /api/families ─────────────────────────────────────────────

router.post("/api/families", ...canMutate, async (req, res) => {
  try {
    const result = await svc.create(req.body, {
      schoolId:    req.user.schoolId,
      actorUserId: req.user.userId,
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) { fail(res, err, "POST /api/families", "Failed to create family."); }
});

// ── PUT /api/families/:familyId ────────────────────────────────────

router.put("/api/families/:familyId", ...canMutate, requireFamilyTenant, async (req, res) => {
  try {
    const result = await svc.update(req.params.familyId, req.body, {
      actorUserId: req.user.userId,
    });
    if (!result) return res.status(404).json({ success: false, error: "Family not found." });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error("[PUT /api/families/:familyId]", err.message);
    res.status(500).json({ success: false, error: "Failed to update family." });
  }
});

// ── DELETE /api/families/:familyId ────────────────────────────────

router.delete("/api/families/:familyId", ...canMutate, requireFamilyTenant, async (req, res) => {
  try {
    const deleted = await svc.remove(req.params.familyId);
    if (!deleted) return res.status(404).json({ success: false, error: "Family not found." });
    res.json({ success: true, message: "Family deleted successfully." });
  } catch (err) {
    console.error("[DELETE /api/families/:familyId]", err.message);
    res.status(500).json({ success: false, error: "Failed to delete family." });
  }
});

// ── POST /api/families/:familyId/students/:studentId ──────────────

router.post("/api/families/:familyId/students/:studentId", ...canMutate, requireFamilyTenant, async (req, res) => {
  try {
    const result = await svc.addStudent(
      req.params.familyId,
      req.params.studentId,
      { schoolId: req.user.schoolId, actorUserId: req.user.userId },
    );
    if (!result) return res.status(404).json({ success: false, error: "Family not found." });

    res.json({ success: true, ...result });
  } catch (err) { fail(res, err, "POST family student", "Failed to link student to family."); }
});

// ── DELETE /api/families/:familyId/students/:studentId ────────────

router.delete("/api/families/:familyId/students/:studentId", ...canMutate, requireFamilyTenant, async (req, res) => {
  try {
    const result = await svc.removeStudent(
      req.params.familyId,
      req.params.studentId,
      { schoolId: req.user.schoolId, actorUserId: req.user.userId },
    );
    if (!result) return res.status(404).json({ success: false, error: "Family not found." });
    res.json({ success: true, ...result });
  } catch (err) { fail(res, err, "DELETE family student", "Failed to unlink student from family."); }
});

// ── GET /api/students/:studentId/family ───────────────────────────

router.get("/api/students/:studentId/family", ...canView, async (req, res) => {
  try {
    const family = await svc.getByStudentId(req.params.studentId, { schoolId: req.user.schoolId });
    if (!family || !checkTenantAccess(req, family).allowed) return res.json({ success: true, family: null });
    res.json({ success: true, family });
  } catch (err) {
    console.error("[GET /api/students/:studentId/family]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch family for student." });
  }
});

// ══════════════════════════════════════════════════════════════════
// V2 — NOTES
// ══════════════════════════════════════════════════════════════════

router.get("/api/families/:familyId/notes", ...canView, requireFamilyTenant, async (req, res) => {
  try {
    const notes = await svc.getNotes(req.params.familyId);
    res.json({ success: true, notes });
  } catch (err) {
    console.error("[GET notes]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch notes." });
  }
});

router.post("/api/families/:familyId/notes", ...canMutate, requireFamilyTenant, async (req, res) => {
  try {
    const result = await svc.addNote(req.params.familyId, {
      content:    req.body.content,
      authorName: req.user.name || req.user.email || "Staff",
      authorId:   req.user.userId,
    });
    res.status(201).json(result);
  } catch (err) {
    console.error("[POST notes]", err.message);
    res.status(400).json({ success: false, error: err.message || "Failed to add note." });
  }
});

router.delete("/api/families/:familyId/notes/:noteId", ...canMutate, requireFamilyTenant, async (req, res) => {
  try {
    await svc.deleteNote(req.params.familyId, req.params.noteId);
    res.json({ success: true });
  } catch (err) {
    console.error("[DELETE note]", err.message);
    res.status(500).json({ success: false, error: "Failed to delete note." });
  }
});

// ══════════════════════════════════════════════════════════════════
// V2 — DOCUMENTS
// ══════════════════════════════════════════════════════════════════

router.get("/api/families/:familyId/documents", ...canView, requireFamilyTenant, async (req, res) => {
  try {
    const documents = await svc.getDocuments(req.params.familyId);
    res.json({ success: true, documents });
  } catch (err) {
    console.error("[GET documents]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch documents." });
  }
});

// Runs after the access and tenant checks, so a stranger's upload is never read in.
const rawFile = express.raw({ type: () => true, limit: svc.DOC_MAX_BYTES });
const fileBody = (req, res, next) => rawFile(req, res, err => {
  if (!err) return next();
  const big = err.type === "entity.too.large";
  res.status(big ? 413 : 400).json({ success: false, error: big ? "The file is too large. The limit is 10 MB." : "The file did not arrive in full. Please try again." });
});
function header(req, name) {
  try { return decodeURIComponent(req.get(name) || ""); } catch { return ""; }
}

router.post("/api/families/:familyId/documents", ...canMutate, requireFamilyTenant, fileBody, async (req, res) => {
  try {
    const result = await svc.addDocument(req.family.familyId, {
      type:           header(req, "X-Document-Type"),
      fileName:       header(req, "X-File-Name"),
      buffer:         Buffer.isBuffer(req.body) ? req.body : null,
      uploadedBy:     req.user.userId,
      uploadedByName: req.user.name || req.user.email || "Staff",
    });
    res.status(201).json(result);
  } catch (err) { fail(res, err, "POST family document", "Failed to save the document."); }
});

router.get("/api/families/:familyId/documents/:docId/file", ...canView, requireFamilyTenant, async (req, res) => {
  try {
    const { buffer, contentType, fileName } = await svc.openDocument(req.family.familyId, req.params.docId);
    res.set({
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(buffer);
  } catch (err) { fail(res, err, "GET family document file", "Failed to open the document."); }
});

router.delete("/api/families/:familyId/documents/:docId", ...canMutate, requireFamilyTenant, async (req, res) => {
  try {
    await svc.deleteDocument(req.family.familyId, req.params.docId);
    res.json({ success: true });
  } catch (err) { fail(res, err, "DELETE family document", "Failed to delete document."); }
});

// ══════════════════════════════════════════════════════════════════
// V2 — TIMELINE
// ══════════════════════════════════════════════════════════════════

router.get("/api/families/:familyId/timeline", ...canView, requireFamilyTenant, async (req, res) => {
  try {
    const events = await svc.getTimeline(req.params.familyId);
    res.json({ success: true, events });
  } catch (err) {
    console.error("[GET timeline]", err.message);
    res.status(500).json({ success: false, error: "Failed to fetch timeline." });
  }
});

// ══════════════════════════════════════════════════════════════════
// FEES — the family's bills across all its children
// ══════════════════════════════════════════════════════════════════

router.get("/api/families/:familyId/fees", ...canView, requireFamilyTenant, async (req, res) => {
  if (!canSeeFees(req.user)) {
    return res.status(403).json({ success: false, error: "Your role cannot see fees.", code: "NO_FEES_ACCESS" });
  }
  try {
    res.json({ success: true, ...(await insights.fees(req.family)) });
  } catch (err) { fail(res, err, "GET family fees", "Failed to load the family's fees."); }
});

module.exports = router;
