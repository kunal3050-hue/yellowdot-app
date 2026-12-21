/**
 * consentFormRoutes.js — Digital Forms & Consent · staff API
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/consent-forms                       — every form, with answer counts
 *   GET    /api/consent-forms/meta                  — templates and classes, for the builder
 *   GET    /api/consent-forms/:id                   — a form and every child it asks
 *   GET    /api/consent-forms/:id/signature/:studentId — the drawn signature
 *   POST   /api/consent-forms                       — new draft { templateId } or { copyFrom }
 *   PUT    /api/consent-forms/:id                   — change a draft (or an open form's due date)
 *   DELETE /api/consent-forms/:id                   — delete a draft
 *   POST   /api/consent-forms/:id/publish           — send to parents
 *   POST   /api/consent-forms/:id/close             — stop taking answers
 *   POST   /api/consent-forms/:id/reopen            — take answers again { dueDate }
 *   POST   /api/consent-forms/:id/remind            — nudge parents who have not answered
 *   POST   /api/consent-forms/:id/paper             — record a paper slip { studentId, decision, answers, signedName, slipPhoto }
 *   DELETE /api/consent-forms/:id/paper/:studentId  — take back a paper record made by mistake
 *
 * Parents read and sign through /api/parent/consent-forms* in parentRoutes.js.
 *
 * Every route needs a staff account holding the "consent-forms" page. Reading
 * the tracker and reminding parents is classroom work; writing, sending and
 * closing forms speaks for the school, so it is kept to the admin tier.
 * Recording a paper slip is classroom work too (teachers collect the slips);
 * the record names who entered it, the parent is told, and a paper record is
 * removed only by whoever entered it or the admin tier.
 * Every lookup is school-scoped; another school's form answers 404.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorize, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const svc   = require("../services/consentFormService");
const notif = require("../services/notificationService");
const { isBypassRole } = require("../config/permissionsBackend");

const MANAGE_ROLES = ["admin", "center_admin", "center_owner"];
const manage = authorize(...MANAGE_ROLES);

router.use("/api/consent-forms", authenticate, blockUnknown, staffOnly, authorizeRoute("consent-forms"));

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const ctx = req => ({ schoolId: req.user.schoolId, centerId: req.user.centerId || "", actor: actorOf(req) });
const canManage = req => MANAGE_ROLES.includes(req.user.role) || isBypassRole(req.user.role);

const handle = (where, status, fn) => async (req, res) => {
  try { res.status(status).json(await fn(req)); }
  catch (e) {
    if (e && e.name === "ConsentError") return res.status(e.status).json({ error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ error: "Could not complete the form request." });
  }
};

const fmtDue = d => {
  if (!d) return "";
  const dt = new Date(`${d}T00:00:00Z`);
  return dt.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
};

/** Fire-and-forget: a push that fails must not fail the publish. One per child. */
function askParents(form, children, { reminder }) {
  notif.notifyAsync(async () => {
    for (const child of children) {
      const first = (child.studentName || "your child").split(" ")[0];
      await notif.fireForStudent(child.studentId, form.schoolId || "", {
        type:    reminder ? notif.TYPES.CONSENT_REMINDER : notif.TYPES.CONSENT_REQUESTED,
        childId: child.studentId,
        title:   reminder ? `✍️ Reminder: ${form.title}` : `✍️ Please sign: ${form.title}`,
        message: reminder
          ? `The school is still waiting for your answer for ${first}${form.dueDate ? ` (due ${fmtDue(form.dueDate)})` : ""}.`
          : `The school needs your consent for ${first}${form.dueDate ? ` by ${fmtDue(form.dueDate)}` : ""}. It takes a minute on your phone.`,
        deepLink: `/parent-forms?form=${encodeURIComponent(form.id)}&child=${encodeURIComponent(child.studentId)}`,
      }).catch(() => {});
    }
  });
}

router.get("/api/consent-forms/meta", handle("GET consent-forms/meta", 200, async req => ({
  templates: svc.TEMPLATES,
  classes: await svc.listClasses(req.user.schoolId),
  categories: svc.CATEGORIES,
  questionTypes: svc.QUESTION_TYPES,
  maxQuestions: svc.MAX_QUESTIONS,
  maxOptions: svc.MAX_OPTIONS,
  canManage: canManage(req),
})));

router.get("/api/consent-forms", handle("GET consent-forms", 200, async req => ({
  forms: await svc.list(req.user.schoolId),
  canManage: canManage(req),
})));

router.get("/api/consent-forms/:id", handle("GET consent-forms/:id", 200, async req => ({
  ...(await svc.detail(req.params.id, req.user.schoolId)),
  canManage: canManage(req),
})));

router.get("/api/consent-forms/:id/signature/:studentId", handle("GET consent-forms signature", 200, async req => ({
  signature: await svc.getSignature(req.params.id, req.params.studentId, req.user.schoolId),
})));

router.post("/api/consent-forms", manage, handle("POST consent-forms", 201,
  async req => ({ form: await svc.create(req.body || {}, ctx(req)) })));

router.put("/api/consent-forms/:id", manage, handle("PUT consent-forms", 200,
  async req => ({ form: await svc.update(req.params.id, req.body || {}, ctx(req)) })));

router.delete("/api/consent-forms/:id", manage, handle("DELETE consent-forms", 200,
  async req => svc.remove(req.params.id, ctx(req))));

router.post("/api/consent-forms/:id/publish", manage, handle("POST consent-forms publish", 200, async req => {
  const { form, children } = await svc.publish(req.params.id, ctx(req));
  askParents({ ...form, schoolId: req.user.schoolId }, children, { reminder: false });
  return { form, asked: children.length };
}));

router.post("/api/consent-forms/:id/close", manage, handle("POST consent-forms close", 200,
  async req => ({ form: await svc.close(req.params.id, ctx(req)) })));

router.post("/api/consent-forms/:id/reopen", manage, handle("POST consent-forms reopen", 200,
  async req => ({ form: await svc.reopen(req.params.id, req.body || {}, ctx(req)) })));

router.post("/api/consent-forms/:id/remind", handle("POST consent-forms remind", 200, async req => {
  const { form, pending } = await svc.remind(req.params.id, ctx(req));
  askParents({ ...form, schoolId: req.user.schoolId }, pending, { reminder: true });
  return { form, reminded: pending.length };
}));

router.post("/api/consent-forms/:id/paper", handle("POST consent-forms paper", 200, async req => {
  const { form, child, response, corrected } = await svc.recordPaper(req.params.id, req.body || {}, ctx(req));
  // Fire-and-forget: the parent sees what the school recorded for them.
  notif.notifyAsync(() => notif.fireForStudent(child.studentId, req.user.schoolId, {
    type:    notif.TYPES.CONSENT_RECORDED,
    childId: child.studentId,
    title:   `📝 Paper slip recorded: ${form.title}`,
    message: `The school recorded your paper slip for ${(child.studentName || "your child").split(" ")[0]}: ` +
             `${response.decision === "agreed" ? "you agreed" : "you did not agree"}. You can change it in the app while the form is open.`,
    deepLink: `/parent-forms?form=${encodeURIComponent(form.id)}&child=${encodeURIComponent(child.studentId)}`,
  }).catch(() => {}));
  return { response, corrected };
}));

router.delete("/api/consent-forms/:id/paper/:studentId", handle("DELETE consent-forms paper", 200,
  async req => svc.removePaper(req.params.id, req.params.studentId, { ...ctx(req), canRemoveAny: canManage(req) })));

module.exports = router;
