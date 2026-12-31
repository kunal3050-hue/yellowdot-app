/**
 * tenantService.js — Multi-tenant preschool registry
 *
 * Each tenant === one preschool, keyed by tenantId === schoolId.
 * This preserves full backwards-compatibility: existing data in every
 * collection continues to work because schoolId values are unchanged.
 *
 * Tenant document schema:
 * {
 *   tenantId:         string   (= schoolId, e.g. "yd-main", "abc-preschool")
 *   schoolName:       string
 *   slug:             string   (URL-safe identifier, unique)
 *   logo:             string   (storage URL or base64 data URI)
 *   subscriptionPlan: "trial" | "starter" | "professional" | "enterprise" | "camera"
 *   planVersion:      number | null  (null = predates plans: full access, no limits)
 *   cameraAllowance:  number | null  (cameras sold; null = what the plan includes)
 *   features:         { FEATURE_KEY: boolean }  (true = an extra module on top of the plan)
 *   camerasNeedingConversion: number (of those, how many cannot send H.264)
 *   status:           "trial" | "active" | "suspended" | "cancelled"
 *   trialEndsAt:      ISO string (null when not on a trial)
 *   trialTerms:       { startsOn, endsOn, price, priceBasis } | null  (an agreed, charged trial)
 *   signupId:         the sign-up link this school came through, or ""
 *   branches:         [{ branchId, name, address, phone, centerId }]
 *   adminUsers:       [{ userId, email, name, role }]
 *   academicYears:    [{ yearId, label, startDate, endDate, current }]
 *   contactEmail:     string
 *   contactPhone:     string
 *   address:          string
 *   city:             string
 *   country:          string
 *   timezone:         string
 *   currency:         string
 *   maxStudents:      number  (0 = unlimited; enforced for schools on a plan)
 *   maxStaff:         number  (0 = unlimited)
 *   createdAt:        ISO string
 *   updatedAt:        ISO string
 *   createdBy:        userId (super_admin who created this tenant)
 * }
 */

const { db } = require("../firebaseAdmin");
const { PLAN_ORDER, PLAN_VERSION, planLabel } = require("../platform/features/plans");
const { ACCESS } = require("../platform/features/planAccess");
const { BY_KEY } = require("../platform/features/catalog");
const packages = require("./packageService");

const TENANTS_COL = "tenants";
const AUDIT_COL   = "tenantAuditLogs";

const tenantCol = () => db.collection(TENANTS_COL);
const auditCol  = () => db.collection(AUDIT_COL);

// ── Helpers ────────────────────────────────────────────────────────────────────

function docToTenant(snap) {
  return { id: snap.id, ...snap.data() };
}

/** Reject plan fields that would leave a school on a plan that does not exist. */
function _checkPlanFields(data) {
  if (data.subscriptionPlan !== undefined && !PLAN_ORDER.includes(data.subscriptionPlan)) {
    throw new Error(`Unknown subscription plan '${data.subscriptionPlan}'`);
  }
  if (data.planVersion !== undefined && ![null, PLAN_VERSION].includes(data.planVersion)) {
    throw new Error(`Unknown plan version '${data.planVersion}'`);
  }
  for (const field of ["maxStudents", "cameraAllowance", "camerasNeedingConversion"]) {
    const v = data[field];
    if (v != null && !(Number.isInteger(v) && v >= 0)) throw new Error(`${field} must be a whole number`);
  }
  if (data.features !== undefined) {
    const f = data.features;
    if (!f || typeof f !== "object" || Array.isArray(f)) throw new Error("features must be a list of modules");
    for (const [key, value] of Object.entries(f)) {
      if (!BY_KEY[key])               throw new Error(`Unknown module '${key}'`);
      if (typeof value !== "boolean") throw new Error(`${BY_KEY[key].label} must be on or off`);
    }
  }
}

/** The modules a school has been given on top of its plan, by name. */
const _extras = tenant => Object.keys(tenant.features || {})
  .filter(k => ACCESS[k] && tenant.features[k] === true)
  .map(k => BY_KEY[k].label)
  .sort();

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function _logAudit(action, { tenantId, actorUserId, actorEmail, meta = {} } = {}) {
  await auditCol().add({
    tenantId,
    action,
    actorUserId: actorUserId || "system",
    actorEmail:  actorEmail  || "",
    meta,
    createdAt: new Date().toISOString(),
  });
}

// ── Reads ──────────────────────────────────────────────────────────────────────

async function getAll({ status, plan, search } = {}) {
  await packages.refresh();
  const snap = await tenantCol().orderBy("createdAt", "desc").get();
  let tenants = snap.docs.map(docToTenant);

  if (status) tenants = tenants.filter(t => t.status === status);
  // "full" = schools that are not on a plan; a plan's name matches only those on it.
  if (plan)   tenants = tenants.filter(t =>
    plan === "full" ? t.planVersion == null : t.planVersion != null && t.subscriptionPlan === plan);
  if (search) {
    const q = search.toLowerCase();
    tenants = tenants.filter(t =>
      t.schoolName?.toLowerCase().includes(q) ||
      t.tenantId?.toLowerCase().includes(q)   ||
      t.contactEmail?.toLowerCase().includes(q),
    );
  }
  return tenants;
}

// Reading a school also brings the packages up to date (at most once a
// minute), so whoever asks what this school may open gets today's answer.
async function getById(tenantId) {
  const [snap] = await Promise.all([tenantCol().doc(tenantId).get(), packages.refresh()]);
  if (!snap.exists) return null;
  return docToTenant(snap);
}

async function getBySlug(slug) {
  const snap = await tenantCol().where("slug", "==", slug).limit(1).get();
  if (snap.empty) return null;
  return docToTenant(snap.docs[0]);
}

// ── Writes ─────────────────────────────────────────────────────────────────────

async function create(data, { actorUserId, actorEmail } = {}) {
  const {
    schoolName,
    tenantId: providedId,
    subscriptionPlan = "trial",
    contactEmail,
    contactPhone,
    address,
    city,
    country    = "India",
    timezone   = "Asia/Kolkata",
    currency   = "INR",
    maxStudents = 0,
    maxStaff    = 0,
    planVersion = PLAN_VERSION,
    cameraAllowance = null,
    camerasNeedingConversion = 0,
    logo        = "",
    branches    = [],
    adminUsers  = [],
    academicYears = [],
    trialTerms    = null,
    signupId      = "",
  } = data;

  if (!schoolName) throw new Error("schoolName is required");
  _checkPlanFields(data);

  const slug     = data.slug || slugify(schoolName);
  const tenantId = providedId || slug;

  // Prevent duplicates
  const existing = await tenantCol().doc(tenantId).get();
  if (existing.exists) throw new Error(`Tenant '${tenantId}' already exists`);

  const slugSnap = await tenantCol().where("slug", "==", slug).limit(1).get();
  if (!slugSnap.empty && slugSnap.docs[0].id !== tenantId) {
    throw new Error(`A tenant with slug '${slug}' already exists`);
  }

  const now = new Date().toISOString();
  // A trial can also be of a named package, with its own last day.
  const trialEndsAt = data.trialEndsAt || (subscriptionPlan === "trial"
    ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    : null);

  const doc = {
    tenantId,
    schoolName,
    slug,
    logo,
    subscriptionPlan,
    planVersion,
    cameraAllowance,
    camerasNeedingConversion,
    status:       trialEndsAt ? "trial" : "active",
    trialEndsAt,
    trialTerms,
    signupId,
    branches,
    adminUsers,
    academicYears,
    contactEmail:  contactEmail || "",
    contactPhone:  contactPhone || "",
    address:       address || "",
    city:          city    || "",
    country,
    timezone,
    currency,
    maxStudents,
    maxStaff,
    createdAt:     now,
    updatedAt:     now,
    createdBy:     actorUserId || "system",
  };

  await tenantCol().doc(tenantId).set(doc);
  await _logAudit("tenant.created", { tenantId, actorUserId, actorEmail, meta: { schoolName, subscriptionPlan } });

  return doc;
}

async function update(tenantId, updates, { actorUserId, actorEmail } = {}) {
  const ref = tenantCol().doc(tenantId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error(`Tenant '${tenantId}' not found`);

  // Strip immutable fields
  const { tenantId: _1, createdAt: _2, createdBy: _3, ...safeUpdates } = updates;

  _checkPlanFields(safeUpdates);
  const before   = snap.data();
  const fromPlan = before.subscriptionPlan;
  const toPlan   = safeUpdates.subscriptionPlan ?? fromPlan;
  const planChanged = toPlan !== fromPlan;

  if (planChanged && toPlan === "trial") {
    throw new Error("A trial can only be given when the school is created");
  }
  // Buying a plan ends the trial. Without this the school would still be
  // locked out on the day its trial was due to expire.
  if (planChanged && before.status === "trial" && safeUpdates.status === undefined) {
    safeUpdates.status = "active";
    safeUpdates.trialEndsAt = null;
  }

  const payload = { ...safeUpdates, updatedAt: new Date().toISOString() };
  await ref.update(payload);

  const wasEnrolled = before.planVersion != null;
  const nowEnrolled = (safeUpdates.planVersion === undefined ? before.planVersion : safeUpdates.planVersion) != null;
  if (planChanged || wasEnrolled !== nowEnrolled) {
    const name = (plan, enrolled) => (enrolled ? planLabel(plan) : "Full access");
    await _logAudit("tenant.plan_changed", {
      tenantId, actorUserId, actorEmail,
      meta: { from: name(fromPlan, wasEnrolled), to: name(toPlan, nowEnrolled) },
    });
  }

  if (safeUpdates.features !== undefined) {
    const from = _extras(before), to = _extras(safeUpdates);
    if (from.join() !== to.join()) {
      await _logAudit("tenant.extras_changed", { tenantId, actorUserId, actorEmail, meta: { from, to } });
    }
  }

  await _logAudit("tenant.updated", { tenantId, actorUserId, actorEmail, meta: Object.keys(safeUpdates) });
  return { ...snap.data(), ...payload };
}

async function setStatus(tenantId, status, { actorUserId, actorEmail, reason } = {}) {
  const allowed = ["trial", "active", "suspended", "cancelled"];
  if (!allowed.includes(status)) throw new Error(`Invalid status '${status}'`);

  await update(tenantId, { status }, { actorUserId, actorEmail });
  await _logAudit(`tenant.${status}`, { tenantId, actorUserId, actorEmail, meta: { reason } });
  return getById(tenantId);
}

async function remove(tenantId, { actorUserId, actorEmail } = {}) {
  const snap = await tenantCol().doc(tenantId).get();
  if (!snap.exists) throw new Error(`Tenant '${tenantId}' not found`);

  // Soft-delete: mark cancelled rather than hard-delete to preserve audit trail
  await update(tenantId, { status: "cancelled", deletedAt: new Date().toISOString(), deletedBy: actorUserId }, { actorUserId, actorEmail });
  await _logAudit("tenant.deleted", { tenantId, actorUserId, actorEmail });
}

// ── Branches ───────────────────────────────────────────────────────────────────

async function addBranch(tenantId, branch, { actorUserId, actorEmail } = {}) {
  const tenant = await getById(tenantId);
  if (!tenant) throw new Error(`Tenant '${tenantId}' not found`);

  const branchId = branch.branchId || `${tenantId}-branch-${Date.now()}`;
  const newBranch = { branchId, ...branch, createdAt: new Date().toISOString() };
  const branches = [...(tenant.branches || []), newBranch];

  await update(tenantId, { branches }, { actorUserId, actorEmail });
  await _logAudit("tenant.branch.added", { tenantId, actorUserId, actorEmail, meta: { branchId } });
  return newBranch;
}

async function removeBranch(tenantId, branchId, { actorUserId, actorEmail } = {}) {
  const tenant = await getById(tenantId);
  if (!tenant) throw new Error(`Tenant '${tenantId}' not found`);

  const branches = (tenant.branches || []).filter(b => b.branchId !== branchId);
  await update(tenantId, { branches }, { actorUserId, actorEmail });
  await _logAudit("tenant.branch.removed", { tenantId, actorUserId, actorEmail, meta: { branchId } });
}

// ── Academic Years ─────────────────────────────────────────────────────────────

async function upsertAcademicYear(tenantId, year, { actorUserId, actorEmail } = {}) {
  const tenant = await getById(tenantId);
  if (!tenant) throw new Error(`Tenant '${tenantId}' not found`);

  const yearId  = year.yearId || `ay-${Date.now()}`;
  const existing = (tenant.academicYears || []).filter(y => y.yearId !== yearId);

  // If setting this year as current, unset others
  let updated = existing;
  if (year.current) updated = updated.map(y => ({ ...y, current: false }));

  updated = [...updated, { yearId, ...year }];
  await update(tenantId, { academicYears: updated }, { actorUserId, actorEmail });
  return { yearId, ...year };
}

// ── Analytics (aggregate across all tenants) ──────────────────────────────────

async function getAnalytics() {
  const tenants = await getAll();

  const byStatus = tenants.reduce((acc, t) => {
    acc[t.status] = (acc[t.status] || 0) + 1;
    return acc;
  }, {});

  const byPlan = tenants.reduce((acc, t) => {
    const name = t.planVersion == null ? "Full access" : planLabel(t.subscriptionPlan);
    acc[name] = (acc[name] || 0) + 1;
    return acc;
  }, {});

  return {
    total:    tenants.length,
    byStatus,
    byPlan,
    newest:   tenants.slice(0, 5),
  };
}

// ── Audit log ─────────────────────────────────────────────────────────────────

async function getAuditLogs({ tenantId, limit = 50 } = {}) {
  let q = auditCol().orderBy("createdAt", "desc").limit(limit);
  if (tenantId) q = auditCol().where("tenantId", "==", tenantId).orderBy("createdAt", "desc").limit(limit);
  const snap = await q.get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ── Impersonation (audit-logged) ──────────────────────────────────────────────

async function logImpersonation(tenantId, { actorUserId, actorEmail, targetSchoolId } = {}) {
  await _logAudit("tenant.impersonated", {
    tenantId,
    actorUserId,
    actorEmail,
    meta: { targetSchoolId, timestamp: new Date().toISOString() },
  });
}

module.exports = {
  slugify,
  getAll,
  getById,
  getBySlug,
  create,
  update,
  setStatus,
  remove,
  addBranch,
  removeBranch,
  upsertAcademicYear,
  getAnalytics,
  getAuditLogs,
  logImpersonation,
};
