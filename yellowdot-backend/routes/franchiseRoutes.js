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
 *
 * Franchise owner (the "my-franchise" page: my_franchise.view, center_owner)
 *   GET  /api/my-franchise
 *   GET  /api/my-franchise/agreement
 *
 * Platform console (super_admin / developer)
 *   GET / POST /api/franchise-orgs, PUT /api/franchise-orgs/:id
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const orgs = require("../services/franchiseOrgService");
const svc  = require("../services/franchiseService");

const HQ = "/api/franchise-hq";

// No bypass role here: a developer has no head office, so there is nothing to
// show one. req.user.franchiseOrg exists only when authMiddleware found it.
const hqOnly = (req, res, next) => (req.user?.role === orgs.ROLE && req.user.franchiseOrg
  ? next()
  : res.status(403).json({ success: false, error: "This is for franchise head offices only.", code: "FORBIDDEN" }));

router.use(HQ, authenticate, hqOnly);
router.use("/api/my-franchise", authenticate, blockUnknown, staffOnly, authorizeRoute("my-franchise"));
router.use("/api/franchise-orgs", authenticate, authorize("super_admin", "developer"));

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json({ success: true, ...out });
  } catch (e) {
    if (e instanceof orgs.FranchiseError) return res.status(e.status).json({ success: false, error: e.message, code: e.code });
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

// ── Franchise owner ──────────────────────────────────────────────────────────

router.get("/api/my-franchise", handle("GET my-franchise", req => svc.mine(req.user.schoolId)));
router.get("/api/my-franchise/agreement", handle("GET my agreement", async (req, res) => {
  sendFile(res, await svc.openMyAgreement(req.user.schoolId));
}));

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
