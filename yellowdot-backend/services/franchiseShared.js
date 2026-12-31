/** franchiseShared.js — helpers shared by the franchise services. */
const { db } = require("../firebaseAdmin");
const { FranchiseError } = require("./franchiseOrgService");
const { isISODate } = require("./billingMoney");

const nowISO = () => new Date().toISOString();
const notFound = what => new FranchiseError(`${what} not found.`, 404, "NOT_FOUND");
const notLinked = () => new FranchiseError("That school is not linked to your head office. Ask KUE BOXS Care to link it.", 403, "NOT_LINKED");
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** isISODate checks the shape; this also refuses 31 February. */
const isRealDate = s => isISODate(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

async function audit(action, { orgId, schoolId = "", actor, details = {} }) {
  try {
    await db.collection("franchiseAuditLog").add({
      orgId, schoolId, action, actorId: actor?.userId || "", actorEmail: actor?.email || "", details, createdAt: nowISO(),
    });
  } catch (e) { console.warn(`[franchise] audit write failed (${action}):`, e.message); }
}

async function schoolNames(schoolIds) {
  const snaps = await Promise.all(schoolIds.map(id => db.collection("tenants").doc(id).get()));
  return new Map(schoolIds.map((id, i) => {
    const t = snaps[i].exists ? snaps[i].data() : {};
    return [id, { name: t.schoolName || t.name || id, city: t.city || "" }];
  }));
}

/** The head office a school is linked to now, or null. */
async function orgOfSchool(schoolId) {
  if (!schoolId) return null;
  const snap = await db.collection("franchiseOrgs").where("schoolIds", "array-contains", schoolId).limit(1).get();
  return snap.empty ? null : { orgId: snap.docs[0].id, name: snap.docs[0].data().name || "" };
}

module.exports = { FranchiseError, nowISO, notFound, notLinked, str, isRealDate, audit, schoolNames, orgOfSchool };
