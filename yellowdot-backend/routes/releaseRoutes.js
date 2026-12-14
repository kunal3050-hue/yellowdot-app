/**
 * releaseRoutes.js — Staged Release Dashboard API
 *
 * All routes require authentication. developer and super_admin may READ
 * release state. Only developer may CHANGE it (promote / rollback).
 *
 * Promoting or rolling back a module changes what every tenant on the
 * platform runs, not just one school. `authorize` lets every bypass role
 * through whatever list it is given, so authorize('developer') would still
 * admit super_admin. Hence the explicit developerOnly guard on the writes.
 *
 * GET  /api/releases/modules        — list all modules with current status
 * POST /api/releases/promote        — promote a module to production  (developer only)
 * POST /api/releases/rollback       — roll a module back to testing   (developer only)
 * GET  /api/releases/audit          — fetch release audit log
 */

const express    = require('express');
const router     = express.Router();
const { authenticate, authorize } = require('../middleware/authMiddleware');
const releaseSvc = require('../services/releaseService');

/** Exactly the developer role. No bypass: super_admin is refused here. */
function developerOnly(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
  if (req.user.role !== 'developer') {
    return res.status(403).json({ error: 'Only a developer can promote or roll back modules.' });
  }
  next();
}

// GET /api/releases/modules
router.get(
  '/api/releases/modules',
  authenticate,
  authorize('developer', 'super_admin'),
  async (req, res) => {
    try {
      const modules = await releaseSvc.getModules();
      res.json({ modules });
    } catch (err) {
      console.error('[releases] getModules error:', err.message);
      res.status(500).json({ error: err.message });
    }
  },
);

// POST /api/releases/promote
router.post(
  '/api/releases/promote',
  authenticate,
  developerOnly,
  async (req, res) => {
    const { moduleKey, releaseNote, version } = req.body;
    if (!moduleKey) return res.status(400).json({ error: 'moduleKey is required' });

    try {
      const result = await releaseSvc.promoteModule({
        moduleKey,
        releaseNote:     releaseNote || '',
        version:         version     || undefined,
        performedBy:     req.user.userId,
        performedByName: req.user.name  || '',
        performedByEmail: req.user.email || '',
      });
      res.json(result);
    } catch (err) {
      console.error('[releases] promote error:', err.message);
      res.status(400).json({ error: err.message });
    }
  },
);

// POST /api/releases/rollback
router.post(
  '/api/releases/rollback',
  authenticate,
  developerOnly,
  async (req, res) => {
    const { moduleKey, reason } = req.body;
    if (!moduleKey) return res.status(400).json({ error: 'moduleKey is required' });

    try {
      const result = await releaseSvc.rollbackModule({
        moduleKey,
        reason:           reason || '',
        performedBy:      req.user.userId,
        performedByName:  req.user.name  || '',
        performedByEmail: req.user.email || '',
      });
      res.json(result);
    } catch (err) {
      console.error('[releases] rollback error:', err.message);
      res.status(400).json({ error: err.message });
    }
  },
);

// GET /api/releases/audit
router.get(
  '/api/releases/audit',
  authenticate,
  authorize('developer', 'super_admin'),
  async (req, res) => {
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 200);
    try {
      const log = await releaseSvc.getAuditLog({ limit });
      res.json({ log });
    } catch (err) {
      console.error('[releases] getAuditLog error:', err.message);
      res.status(500).json({ error: err.message });
    }
  },
);

module.exports = router;
module.exports.developerOnly = developerOnly;
