/**
 * reelRoutes.js — Reel Maker (owners/admins)
 * ─────────────────────────────────────────────────────────────────────
 *   GET    /api/reels                 — the school's finished reels, newest first
 *   GET    /api/reels/logo            — the school logo as an image, for drawing on a reel
 *   GET    /api/reels/suggestions     — ready-made ideas from Child Journey photos   (create)
 *   GET    /api/reels/media?url=      — one Child Journey photo/video for the canvas (create)
 *                                        only when every child in it has social media consent
 *   POST   /api/reels                 — start saving a reel (details only)       (create)
 *   PUT    /api/reels/:id/video       — the rendered file (raw MP4/WebM body)     (create)
 *   PUT    /api/reels/:id/poster      — a cover still (raw JPG/PNG/WebP body)     (create)
 *   GET    /api/reels/:id/video       — the reel file (?download=1 to save it)
 *   GET    /api/reels/:id/poster      — the cover still
 *   PATCH  /api/reels/:id             — { title, description }                    (edit)
 *   DELETE /api/reels/:id             — the reel and its files                    (delete)
 *
 * Every route needs a staff account holding the "reel-maker" page
 * (reels.view: admin, center_owner, center_admin). Each write also checks its
 * action on the role's `reels` module. Every lookup is school-scoped.
 *
 * The reel is rendered in the browser; nothing here processes video.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc = require("../services/reelService");
const ideas = require("../services/reelSuggestionService");

router.use("/api/reels", authenticate, blockUnknown, staffOnly, authorizeRoute("reel-maker"));

const MODULE = "reels";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;

const WORDS = { create: "make reels", edit: "edit reels", delete: "delete reels" };
function need(req, action) {
  if (!can(req, action)) throw new svc.ReelError(`Your role cannot ${WORDS[action]}.`, 403, "FORBIDDEN");
}
const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.status(out.__status || 200).json(out.body ?? out);
  } catch (e) {
    if (e && (e.name === "ReelError" || e.name === "SuggestionError")) {
      return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    }
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ success: false, error: "Could not complete the request. Please try again." });
  }
};

/** Raw body, read only after the permission check, so a caller who may not
 *  upload never has their file read in. */
function rawBody(limit, tooBig) {
  const parse = express.raw({ type: () => true, limit });
  return (req, res, next) => {
    if (!can(req, "create")) {
      return res.status(403).json({ success: false, error: "Your role cannot make reels.", code: "FORBIDDEN" });
    }
    parse(req, res, err => {
      if (!err) return next();
      const big = err.type === "entity.too.large";
      res.status(big ? 413 : 400).json({
        success: false,
        error: big ? tooBig : "The file did not arrive in full. Please try again.",
      });
    });
  };
}

function sendFile(res, file, { download = false } = {}) {
  res.setHeader("Content-Type", file.contentType);
  const safe = file.fileName.replace(/["\\\r\n]/g, "");
  const ascii = safe.replace(/[^\x20-\x7e]/g, "_");
  res.setHeader("Content-Disposition",
    `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.send(file.buffer);
}

router.get("/api/reels", handle("GET reels", async req => ({
  success: true,
  reels: await svc.list(req.user.schoolId),
  schoolName: await svc.schoolName(req.user.schoolId),
  can: { create: can(req, "create"), edit: can(req, "edit"), delete: can(req, "delete") },
  limits: { maxItems: svc.MAX_ITEMS, maxDurationSec: svc.MAX_DURATION_SEC, titleMax: svc.TITLE_MAX, descriptionMax: svc.DESCRIPTION_MAX },
})));

router.get("/api/reels/logo", handle("GET reels/logo", async (req, res) => {
  const img = await svc.logo(req.user.schoolId);
  if (!img) { res.status(204).end(); return; }
  res.setHeader("Content-Type", img.contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, max-age=300");
  res.send(img.buffer);
}));

router.get("/api/reels/suggestions", handle("GET reels/suggestions", async req => {
  need(req, "create");
  return { success: true, ...(await ideas.suggestions(req.user.schoolId, { schoolName: await svc.schoolName(req.user.schoolId) })) };
}));

router.get("/api/reels/media", handle("GET reels/media", async (req, res) => {
  need(req, "create");
  const file = await ideas.openMedia(req.user.schoolId, typeof req.query.url === "string" ? req.query.url : "");
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, max-age=600");
  res.send(file.buffer);
}));

router.post("/api/reels", handle("POST reels", async req => {
  need(req, "create");
  return { __status: 201, body: { success: true, reel: await svc.create(req.user.schoolId, req.body || {}, { actor: actorOf(req) }) } };
}));

router.put("/api/reels/:id/video",
  rawBody(svc.MAX_VIDEO_BYTES, "The reel file is too large. Try a shorter reel."),
  handle("PUT reel video", async req => ({ success: true, reel: await svc.attachVideo(req.user.schoolId, req.params.id, req.body) })));

router.put("/api/reels/:id/poster",
  rawBody(svc.MAX_POSTER_BYTES, "The cover image is too large."),
  handle("PUT reel poster", async req => ({ success: true, reel: await svc.attachPoster(req.user.schoolId, req.params.id, req.body) })));

router.get("/api/reels/:id/video", handle("GET reel video", async (req, res) => {
  sendFile(res, await svc.openFile(req.user.schoolId, req.params.id, "video"), { download: req.query.download === "1" });
}));

router.get("/api/reels/:id/poster", handle("GET reel poster", async (req, res) => {
  sendFile(res, await svc.openFile(req.user.schoolId, req.params.id, "poster"));
}));

router.patch("/api/reels/:id", handle("PATCH reel", async req => {
  need(req, "edit");
  return { success: true, reel: await svc.update(req.user.schoolId, req.params.id, req.body || {}) };
}));

router.delete("/api/reels/:id", handle("DELETE reel", async req => {
  need(req, "delete");
  await svc.remove(req.user.schoolId, req.params.id);
  return { success: true };
}));

module.exports = router;
