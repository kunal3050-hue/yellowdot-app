/**
 * packageService.js — the operator's subscription packages
 *
 * platform/features/plans.js holds the default names, prices and module split.
 * This stores what an operator changed on the console's Packages page and puts
 * it in force:
 *
 *   platformSettings/packages {
 *     plans:   { starter: { label, monthly, students, extraStudent, cameras }, … }
 *     modules: { TRANSPORT: "enterprise", … }   lowest plan that includes it
 *     updatedAt, updatedBy
 *   }
 *
 * tenantService refreshes this whenever it reads a school, because every plan
 * decision starts from a school. If the document cannot be read, the packages
 * already in force stay: a database problem must not move modules around.
 */

const { db } = require("../firebaseAdmin");
const { FEATURES, BY_KEY } = require("../platform/features/catalog");
const { ACCESS } = require("../platform/features/planAccess");
const {
  PLAN_ORDER, planRank, livePlans, minPlanOf, applyPackages, planLabel,
  TRIAL_SERVED_AS, EXTRA_CAMERA, CONVERTED_EXTRA,
} = require("../platform/features/plans");

const TTL_MS = 60_000;
const PAID   = PLAN_ORDER.filter(id => id !== "trial");
const ref    = () => db.collection("platformSettings").doc("packages");

/** The modules an operator may move. The others are in every package. */
const SOLD = FEATURES.filter(f => ACCESS[f.key]);

let expiresAt = 0;
let loading   = null;

async function refresh() {
  if (Date.now() < expiresAt) return;
  loading ||= (async () => {
    try {
      const snap = await ref().get();
      applyPackages(snap.exists ? snap.data() : {});
    } catch (err) {
      console.error("[packages] could not be read, keeping the ones in force:", err.message);
    } finally {
      expiresAt = Date.now() + TTL_MS;
      loading = null;
    }
  })();
  await loading;
}

/** Everything the console needs to show, price and edit the packages. */
async function describe() {
  await refresh();
  return {
    plans:          livePlans(),
    modules:        SOLD.map(f => ({ key: f.key, label: f.label, minPlan: minPlanOf(f) })),
    trialServedAs:  TRIAL_SERVED_AS,
    extraCamera:    EXTRA_CAMERA,
    convertedExtra: CONVERTED_EXTRA,
  };
}

class PackageError extends Error {}

const LIMITS = { monthly: [0, 1_000_000], students: [1, 100_000], extraStudent: [0, 100_000], cameras: [0, 1000] };
const FIELD_NAMES = { monthly: "price", students: "number of students", extraStudent: "extra student price", cameras: "number of cameras" };

/** Check a whole set of packages and return exactly what to store. */
function clean({ plans, modules } = {}) {
  if (!plans || typeof plans !== "object" || !modules || typeof modules !== "object") {
    throw new PackageError("Send both the packages and their modules.");
  }

  const outPlans = {};
  const names = new Set(["trial", "full access"]);
  for (const id of PAID) {
    const p = plans[id];
    if (!p) throw new PackageError(`The ${planLabel(id)} package is missing.`);
    const label = String(p.label || "").trim();
    if (!label || label.length > 24) throw new PackageError("Every package needs a name of up to 24 characters.");
    if (names.has(label.toLowerCase())) throw new PackageError(`"${label}" is already in use. Give each package its own name.`);
    names.add(label.toLowerCase());

    outPlans[id] = { label };
    for (const [field, [min, max]] of Object.entries(LIMITS)) {
      if (!Number.isInteger(p[field]) || p[field] < min || p[field] > max) {
        throw new PackageError(`${label}: the ${FIELD_NAMES[field]} must be a whole number of ${min} or more.`);
      }
      outPlans[id][field] = p[field];
    }
  }

  const outModules = {};
  for (const [key, plan] of Object.entries(modules)) {
    if (!BY_KEY[key] || !ACCESS[key]) throw new PackageError(`${BY_KEY[key]?.label || key} is in every package and cannot be moved.`);
    if (!PAID.includes(plan)) throw new PackageError(`Choose a package for ${BY_KEY[key].label}.`);
    outModules[key] = plan;
  }
  for (const f of SOLD) if (!outModules[f.key]) throw new PackageError(`Choose a package for ${f.label}.`);

  // CCTV without a camera number is a module nobody can use, and cameras
  // without CCTV are a promise the package does not keep.
  for (const id of PAID) {
    const hasCctv = planRank(id) >= planRank(outModules.CCTV);
    if (hasCctv && !outPlans[id].cameras) throw new PackageError(`${outPlans[id].label} includes CCTV, so set how many cameras it covers.`);
    if (!hasCctv && outPlans[id].cameras) throw new PackageError(`${outPlans[id].label} does not include CCTV, so its cameras must be 0.`);
  }
  return { plans: outPlans, modules: outModules };
}

async function save(input, { actorUserId, actorEmail } = {}) {
  await refresh();
  const next   = clean(input);
  const before = {
    plans:   Object.fromEntries(livePlans().map(p => [p.id, p])),
    modules: Object.fromEntries(SOLD.map(f => [f.key, minPlanOf(f)])),
  };
  const now = new Date().toISOString();
  await ref().set({ ...next, updatedAt: now, updatedBy: actorUserId || "system" });
  applyPackages(next);
  expiresAt = Date.now() + TTL_MS;

  const changes = [];
  for (const id of PAID) {
    for (const [field, value] of Object.entries(next.plans[id])) {
      if (value !== before.plans[id][field]) changes.push(`${next.plans[id].label} ${field}: ${before.plans[id][field]} → ${value}`);
    }
  }
  for (const [key, plan] of Object.entries(next.modules)) {
    if (plan !== before.modules[key]) changes.push(`${BY_KEY[key].label}: ${before.plans[before.modules[key]].label} → ${next.plans[plan].label}`);
  }
  if (changes.length) {
    await db.collection("tenantAuditLogs").add({
      tenantId: null, action: "platform.packages_changed",
      actorUserId: actorUserId || "system", actorEmail: actorEmail || "",
      meta: { changes }, createdAt: now,
    });
  }
  return describe();
}

/** Forget what was loaded. Tests only. */
function _reset() {
  expiresAt = 0;
  applyPackages();
}

module.exports = { refresh, describe, save, clean, PackageError, SOLD, _reset };
