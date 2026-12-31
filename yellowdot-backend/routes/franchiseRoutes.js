/**
 * franchiseRoutes.js — Franchise Management
 *
 * Head office (a login with no school; authMiddleware 1d lets it reach only these)
 *   GET  /api/franchise-hq/franchises                    the register
 *   POST /api/franchise-hq/franchises                    add a linked school
 *   PUT  /api/franchise-hq/franchises/:id
 *   POST /api/franchise-hq/franchises/:id/agreement      the file itself as the body
 *   GET  /api/franchise-hq/franchises/:id/agreement
 *   GET  /api/franchise-hq/overview?month=YYYY-MM        totals per school
 *   GET  /api/franchise-hq/statements?period=YYYY-MM
 *   POST /api/franchise-hq/statements/prepare            { period }
 *   POST /api/franchise-hq/statements/:id/issue          { preparedAt }
 *   POST /api/franchise-hq/statements/:id/paid           { paidOn, paidMode, paidReference }
 *   POST /api/franchise-hq/statements/:id/unpaid
 *   GET / PUT  /api/franchise-hq/audit-template          the checklist
 *   GET / POST /api/franchise-hq/audits                  { schoolId, visitDate }
 *   GET / DELETE /api/franchise-hq/audits/:id            only a draft can be deleted
 *   PUT  /api/franchise-hq/audits/:id/points/:pointId    { result, note, dueDate }
 *   PUT  /api/franchise-hq/audits/:id/summary            { summary }
 *   POST /api/franchise-hq/audits/:id/points/:pointId/photos   the photo as the body
 *   GET / DELETE /api/franchise-hq/audits/:id/photos/:photoId
 *   POST /api/franchise-hq/audits/:id/publish            shows it to the school, makes the fixes
 *   GET  /api/franchise-hq/fixes, /fixes/:id/photos/:photoId
 *   POST /api/franchise-hq/fixes/:id/accept | /return    { reason, dueDate }
 *   /api/franchise-hq/curriculum/*                       the lesson plan API in head office's own space,
 *                                                        plus GET /sent and POST /send { kind, id, schoolIds }
 *   GET / POST /api/franchise-hq/enquiries               people who want a franchise
 *   GET / PUT / DELETE /api/franchise-hq/enquiries/:id   only a closed one can be deleted
 *   POST .../:id/notes { text }, PUT .../:id/next { date, note }
 *   POST .../:id/stage { stage }, /opening { date }, /live { schoolId }, /close { reason, note }, /reopen
 *   POST .../:id/tasks { text, dueDate }, PUT / DELETE .../:id/tasks/:taskId
 *   GET / PUT  /api/franchise-hq/opening-template        the opening checklist
 *
 * Franchise owner (the "my-franchise" page: my_franchise.view, center_owner)
 *   GET  /api/my-franchise
 *   GET  /api/my-franchise/agreement
 *   GET  /api/my-franchise/audits                        published audits and the fixes
 *   GET  /api/my-franchise/audits|fixes/:id/photos/:photoId
 *   POST /api/my-franchise/fixes/:id/photos, DELETE .../photos/:photoId
 *   POST /api/my-franchise/fixes/:id/submit              { note }
 *
 * Anyone at a franchise who can open Lesson Plans
 *   GET  /api/franchise-curriculum                       what head office sent
 *   POST /api/franchise-curriculum/:id/use               { classIds, period, replace }
 *
 * Platform console (super_admin / developer)
 *   GET / POST /api/franchise-orgs, PUT /api/franchise-orgs/:id
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const orgs = require("../services/franchiseOrgService");
const svc  = require("../services/franchiseService");
const audits  = require("../services/franchiseAuditService");
const shared  = require("../services/franchiseCurriculumService");
const enquiries = require("../services/franchiseEnquiryService");
const lessons = require("../services/lessonPlanService");
const alerts  = require("../services/staffNotificationService");
const { isBypassRole } = require("../config/permissionsBackend");

const HQ = "/api/franchise-hq";

// No bypass role here: a developer has no head office, so there is nothing to
// show one. req.user.franchiseOrg exists only when authMiddleware found it.
const hqOnly = (req, res, next) => (req.user?.role === orgs.ROLE && req.user.franchiseOrg
  ? next()
  : res.status(403).json({ success: false, error: "This is for franchise head offices only.", code: "FORBIDDEN" }));

router.use(HQ, authenticate, hqOnly);
router.use("/api/my-franchise", authenticate, blockUnknown, staffOnly, authorizeRoute("my-franchise"));
router.use("/api/franchise-curriculum", authenticate, blockUnknown, staffOnly, authorizeRoute("lesson-plans"));
router.use("/api/franchise-orgs", authenticate, authorize("super_admin", "developer"));

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json({ success: true, ...out });
  } catch (e) {
    if (e instanceof orgs.FranchiseError || e instanceof lessons.LessonPlanError) return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ success: false, error: "Could not complete the request. Please try again." });
  }
};
const org = req => req.user.franchiseOrg;
const text = v => (typeof v === "string" ? v : undefined);
const actorId = req => req.user.accountId || req.user.userId || "system";

function sendFile(res, { buffer, contentType, fileName }) {
  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(buffer);
}

const rawFile = express.raw({ type: () => true, limit: svc.MAX_AGREEMENT_BYTES });
const file = (req, res, next) => rawFile(req, res, err => {
  if (!err) return next();
  const big = err.type === "entity.too.large";
  res.status(big ? 413 : 400).json({ success: false, error: big ? "The file is too large. The limit is 10 MB." : "The file did not arrive in full. Please try again." });
});
const headerText = (req, name) => { try { return decodeURIComponent(req.get(name) || ""); } catch { return ""; } };

const photo = file;   // the same 10 MB limit
function sendPhoto(res, { buffer, contentType }) {
  res.set({ "Content-Type": contentType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
  res.end(buffer);
}

// ── Head office ──────────────────────────────────────────────────────────────

router.get(`${HQ}/franchises`, handle("GET franchises", req => svc.register(org(req))));
router.post(`${HQ}/franchises`, handle("POST franchises", async (req, res) => {
  const franchise = await svc.createFranchise(org(req), req.body || {}, req.user);
  res.status(201);
  return { franchise };
}));
router.put(`${HQ}/franchises/:id`, handle("PUT franchises", async req => ({
  franchise: await svc.updateFranchise(org(req), req.params.id, req.body || {}, req.user),
})));
router.post(`${HQ}/franchises/:id/agreement`, file, handle("POST agreement", async req => ({
  agreement: await svc.saveAgreement(org(req), req.params.id, { buffer: req.body, fileName: headerText(req, "X-File-Name") }, req.user),
})));
router.get(`${HQ}/franchises/:id/agreement`, handle("GET agreement", async (req, res) => {
  sendFile(res, await svc.openAgreement(org(req), req.params.id));
}));

router.get(`${HQ}/overview`, handle("GET overview", req => svc.overview(org(req), text(req.query.month))));

router.get(`${HQ}/statements`, handle("GET statements", req => svc.listStatements(org(req), { period: text(req.query.period) })));
router.post(`${HQ}/statements/prepare`, handle("POST prepare", req => svc.prepare(org(req), req.body?.period, req.user)));
router.post(`${HQ}/statements/:id/issue`, handle("POST issue", async req => ({
  statement: await svc.issue(org(req), req.params.id, { preparedAt: req.body?.preparedAt }, req.user),
})));
router.post(`${HQ}/statements/:id/paid`, handle("POST paid", async req => ({
  statement: await svc.setPaid(org(req), req.params.id, true, req.body || {}, req.user),
})));
router.post(`${HQ}/statements/:id/unpaid`, handle("POST unpaid", async req => ({
  statement: await svc.setPaid(org(req), req.params.id, false, {}, req.user),
})));

// Brand audits
router.get(`${HQ}/audit-template`, handle("GET audit template", req => audits.getTemplate(org(req))));
router.put(`${HQ}/audit-template`, handle("PUT audit template", req => audits.saveTemplate(org(req), req.body, req.user)));
router.get(`${HQ}/audits`, handle("GET audits", req => audits.listAudits(org(req))));
router.post(`${HQ}/audits`, handle("POST audits", async (req, res) => {
  const audit = await audits.startAudit(org(req), req.body, req.user);
  res.status(201);
  return { audit };
}));
router.get(`${HQ}/audits/:id`, handle("GET audit", async req => ({ audit: await audits.getAudit(org(req), req.params.id) })));
router.delete(`${HQ}/audits/:id`, handle("DELETE audit", req => audits.deleteDraft(org(req), req.params.id, req.user)));
router.put(`${HQ}/audits/:id/points/:pointId`, handle("PUT audit point", req => audits.savePoint(org(req), req.params.id, req.params.pointId, req.body)));
router.put(`${HQ}/audits/:id/summary`, handle("PUT audit summary", req => audits.saveSummary(org(req), req.params.id, req.body?.summary)));
router.post(`${HQ}/audits/:id/points/:pointId/photos`, photo, handle("POST audit photo", req => audits.addPhoto(org(req), req.params.id, req.params.pointId, req.body)));
router.get(`${HQ}/audits/:id/photos/:photoId`, handle("GET audit photo", async (req, res) => {
  sendPhoto(res, await audits.openAuditPhoto(org(req), req.params.id, req.params.photoId));
}));
router.delete(`${HQ}/audits/:id/photos/:photoId`, handle("DELETE audit photo", req => audits.removePhoto(org(req), req.params.id, req.params.photoId)));
router.post(`${HQ}/audits/:id/publish`, handle("POST publish audit", async req => {
  const { audit, fixes, schoolId, score } = await audits.publish(org(req), req.params.id, req.user);
  alerts.franchiseAudit({ schoolId, score: score ?? 0, count: fixes });
  return { audit, fixes };
}));
router.get(`${HQ}/fixes`, handle("GET fixes", req => audits.listFixes(org(req))));
router.get(`${HQ}/fixes/:id/photos/:photoId`, handle("GET fix photo", async (req, res) => {
  sendPhoto(res, await audits.openFixPhoto(org(req), req.params.id, req.params.photoId));
}));
router.post(`${HQ}/fixes/:id/accept`, handle("POST accept fix", req => audits.acceptFix(org(req), req.params.id, req.user)));
router.post(`${HQ}/fixes/:id/return`, handle("POST return fix", async req => {
  const { fix, schoolId, text: title, dueDate } = await audits.returnFix(org(req), req.params.id, req.body, req.user);
  alerts.franchiseFixReturned({ schoolId, title, dueDate });
  return { fix };
}));

// Enquiries and opening a centre
const ENQ = `${HQ}/enquiries`;
router.get(`${HQ}/opening-template`, handle("GET opening template", req => enquiries.getTemplate(org(req))));
router.put(`${HQ}/opening-template`, handle("PUT opening template", req => enquiries.saveTemplate(org(req), req.body, req.user)));
router.get(ENQ, handle("GET enquiries", req => enquiries.list(org(req))));
router.post(ENQ, handle("POST enquiry", async (req, res) => {
  const enquiry = await enquiries.create(org(req), req.body, req.user);
  res.status(201);
  return { enquiry };
}));
router.get(`${ENQ}/:id`, handle("GET enquiry", req => enquiries.get(org(req), req.params.id)));
router.delete(`${ENQ}/:id`, handle("DELETE enquiry", req => enquiries.remove(org(req), req.params.id, req.user)));
router.delete(`${ENQ}/:id/tasks/:taskId`, handle("DELETE opening task", async req => ({
  enquiry: await enquiries.removeTask(org(req), req.params.id, req.params.taskId),
})));
router.put(`${ENQ}/:id/tasks/:taskId`, handle("PUT opening task", async req => ({
  enquiry: await enquiries.saveTask(org(req), req.params.id, req.params.taskId, req.body),
})));
// Each of these is (org, id, body, actor) and answers with the enquiry as it now is.
for (const [method, path, fn] of [
  ["put", "", enquiries.update], ["post", "/notes", enquiries.addNote], ["put", "/next", enquiries.setNext],
  ["post", "/stage", enquiries.setStage], ["post", "/opening", enquiries.setOpening], ["post", "/tasks", enquiries.addTask],
  ["post", "/live", enquiries.goLive], ["post", "/close", enquiries.close], ["post", "/reopen", enquiries.reopen],
]) {
  router[method](`${ENQ}/:id${path}`, handle(`${method.toUpperCase()} enquiry${path}`, async req => ({
    enquiry: await fn(org(req), req.params.id, req.body, req.user),
  })));
}

// Shared curriculum: answers in the shapes /api/lesson-plans uses, so the same page can edit it.
const CUR = `${HQ}/curriculum`;
const space = req => shared.ctxOf(org(req), req.user);
router.get(`${CUR}/meta`, handle("GET curriculum meta", async () => shared.meta()));
router.get(`${CUR}/sent`, handle("GET curriculum sent", req => shared.sentList(org(req))));
router.post(`${CUR}/send`, handle("POST curriculum send", async req => {
  const { sent, schoolIds, title } = await shared.send(org(req), req.body || {}, req.user);
  schoolIds.forEach(schoolId => alerts.franchisePlanSent({ schoolId, title }));
  return { sent };
}));
router.get(`${CUR}/activities`, handle("GET curriculum activities", async req => ({ activities: await lessons.listActivities(space(req).schoolId) })));
router.post(`${CUR}/activities`, handle("POST curriculum activity", async req => ({ activity: await lessons.createActivity(req.body, space(req)) })));
router.put(`${CUR}/activities/:id`, handle("PUT curriculum activity", async req => ({ activity: await lessons.updateActivity(req.params.id, req.body, space(req)) })));
router.delete(`${CUR}/activities/:id`, handle("DELETE curriculum activity", req => lessons.removeActivity(req.params.id, space(req))));
router.get(`${CUR}/plans`, handle("GET curriculum plans", req => lessons.listPlans(space(req).schoolId, { level: req.query.level, period: req.query.period })));
router.put(`${CUR}/plans`, handle("PUT curriculum plan", async req => ({ plan: await lessons.savePlan(req.body, space(req)) })));
router.delete(`${CUR}/plans/:id`, handle("DELETE curriculum plan", req => lessons.removePlan(req.params.id, space(req))));
router.post(`${CUR}/plans/:id/copy`, handle("POST curriculum copy", req => lessons.copyWeek(req.params.id, req.body, space(req))));

// ── Franchise owner ──────────────────────────────────────────────────────────

router.get("/api/my-franchise", handle("GET my-franchise", req => svc.mine(req.user.schoolId)));
router.get("/api/my-franchise/agreement", handle("GET my agreement", async (req, res) => {
  sendFile(res, await svc.openMyAgreement(req.user.schoolId));
}));

router.get("/api/my-franchise/audits", handle("GET my audits", req => audits.mine(req.user.schoolId)));
router.get("/api/my-franchise/audits/:id/photos/:photoId", handle("GET my audit photo", async (req, res) => {
  sendPhoto(res, await audits.openMyAuditPhoto(req.user.schoolId, req.params.id, req.params.photoId));
}));
router.get("/api/my-franchise/fixes/:id/photos/:photoId", handle("GET my fix photo", async (req, res) => {
  sendPhoto(res, await audits.openMyFixPhoto(req.user.schoolId, req.params.id, req.params.photoId));
}));
router.post("/api/my-franchise/fixes/:id/photos", photo, handle("POST proof photo", req => audits.addProofPhoto(req.user.schoolId, req.params.id, req.body)));
router.delete("/api/my-franchise/fixes/:id/photos/:photoId", handle("DELETE proof photo", req => audits.removeProofPhoto(req.user.schoolId, req.params.id, req.params.photoId)));
router.post("/api/my-franchise/fixes/:id/submit", handle("POST proof", req => audits.submitProof(req.user.schoolId, req.params.id, req.body, req.user)));

// ── Lesson Plans at a franchise ──────────────────────────────────────────────

const MANAGE_ROLES = ["admin", "center_admin", "center_owner"];   // as in lessonPlanRoutes
router.get("/api/franchise-curriculum", handle("GET from head office", req => shared.inbox(req.user.schoolId)));
router.post("/api/franchise-curriculum/:id/use", handle("POST use plan", req => shared.use(req.params.id, req.body, {
  schoolId: req.user.schoolId, centerId: req.user.centerId || "", actor: { id: actorId(req), name: req.user.name || "" },
  canManage: MANAGE_ROLES.includes(req.user.role) || isBypassRole(req.user.role),
})));

// ── Platform console ─────────────────────────────────────────────────────────

router.get("/api/franchise-orgs", handle("GET franchise-orgs", async () => ({ orgs: await orgs.list() })));
router.post("/api/franchise-orgs", handle("POST franchise-orgs", async (req, res) => {
  const created = await orgs.create(req.body || {}, { actorId: actorId(req) });
  res.status(201);
  return { org: created };
}));
router.put("/api/franchise-orgs/:id", handle("PUT franchise-orgs", async req => ({
  org: await orgs.update(req.params.id, req.body || {}, { actorId: actorId(req) }),
})));

module.exports = router;
