/**
 * languageRoutes.js — app language (module 62)
 * ──────────────────────────────────────────────
 *   PUT /api/languages/me      — change my own language { language }
 *   GET /api/languages/school  — the languages my school offers
 *   PUT /api/languages/school  — change them { enabled: [...], default }
 *
 * Anyone signed in to a school (parent or staff) may pick their own language
 * from the ones their school offers. Choosing which languages the school
 * offers speaks for the whole school, so it is kept to the admin tier.
 * Everyone already gets their language in /api/auth/me, so there is no GET
 * for "mine".
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const svc = require("../services/languageService");
const { LANGUAGES } = require("../config/languages");

const MANAGE_ROLES = ["admin", "center_admin", "center_owner"];

router.use("/api/languages", authenticate, blockUnknown);

const handle = (where, fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    if (e && e.name === "LanguageError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not save the language. Please try again." });
  }
};

router.put("/api/languages/me", handle("PUT /api/languages/me",
  req => svc.setPreference(req.user, req.body?.language)));

router.get("/api/languages/school", staffOnly, authorize(...MANAGE_ROLES), handle("GET /api/languages/school",
  async req => ({ languages: LANGUAGES, school: await svc.getSchoolLanguages(req.user.schoolId) })));

router.put("/api/languages/school", staffOnly, authorize(...MANAGE_ROLES), handle("PUT /api/languages/school",
  async req => ({
    languages: LANGUAGES,
    school: await svc.saveSchoolLanguages(req.user.schoolId, req.body, { id: req.user.accountId || req.user.userId }),
  })));

module.exports = router;
