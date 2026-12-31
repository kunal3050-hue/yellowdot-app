/**
 * centreGroupService.js — Multi-branch dashboard · which centres belong together
 * ─────────────────────────────────────────────────────────────────────────────
 * Each centre is its own school (its own schoolId); nothing inside a school is
 * tagged with a branch. A centre group says "these schools are run by the same
 * owners":
 *
 *   centreGroups/{groupId}
 *     name          "Yellow Dot Navi Mumbai"
 *     schoolIds     ["ydseawoods", "ydnerul"]       2–20 schools
 *     ownerEmails   ["owner@example.com"]           lower-cased, 1–20
 *     createdAt / createdBy / updatedAt / updatedBy
 *
 * Only the platform (super_admin / developer) writes groups — routes enforce
 * that. A group is the ONLY thing that lets anyone read another school's
 * figures, so the rule for using one is deliberately narrow (`schoolsFor`):
 * the caller's signed-in, Google-verified email must be one of the group's
 * owners AND the school they are signed in to must be one of its schools.
 * Being linked as an owner of a group you are not signed in to a member of
 * grants nothing.
 */

const { db } = require("../firebaseAdmin");

const COL = "centreGroups";
const MAX_SCHOOLS = 20;
const MAX_OWNERS = 20;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class CentreGroupError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "CentreGroupError";
    this.status = status;
    this.code = code;
  }
}

const col = () => db.collection(COL);
const uniq = list => [...new Set(list)];

const shape = (id, d) => ({
  groupId: id,
  name: d.name || "",
  schoolIds: Array.isArray(d.schoolIds) ? d.schoolIds : [],
  ownerEmails: Array.isArray(d.ownerEmails) ? d.ownerEmails : [],
  createdAt: d.createdAt || "", updatedAt: d.updatedAt || "",
});

/** Validate what the console sends. Throws CentreGroupError. */
function clean(input = {}) {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
  if (!name) throw new CentreGroupError("Give the group a name.");

  const schoolIds = uniq((Array.isArray(input.schoolIds) ? input.schoolIds : [])
    .map(s => (typeof s === "string" ? s.trim() : "")).filter(Boolean));
  const badId = schoolIds.find(s => !ID_RE.test(s));
  if (badId) throw new CentreGroupError(`"${badId}" is not a school id.`);
  if (schoolIds.length < 2) throw new CentreGroupError("A group needs at least two centres.");
  if (schoolIds.length > MAX_SCHOOLS) throw new CentreGroupError(`A group can hold up to ${MAX_SCHOOLS} centres.`);

  const ownerEmails = uniq((Array.isArray(input.ownerEmails) ? input.ownerEmails : [])
    .map(e => (typeof e === "string" ? e.trim().toLowerCase() : "")).filter(Boolean));
  const badEmail = ownerEmails.find(e => !EMAIL_RE.test(e));
  if (badEmail) throw new CentreGroupError(`"${badEmail}" is not an email address.`);
  if (ownerEmails.length < 1) throw new CentreGroupError("Add at least one owner's email.");
  if (ownerEmails.length > MAX_OWNERS) throw new CentreGroupError(`A group can have up to ${MAX_OWNERS} owners.`);

  return { name, schoolIds, ownerEmails };
}

/** Every school id must be a real tenant: a typo would otherwise sit silently in a group. */
async function checkSchoolsExist(schoolIds) {
  const snaps = await Promise.all(schoolIds.map(id => db.collection("tenants").doc(id).get()));
  const missing = schoolIds.filter((id, i) => !snaps[i].exists);
  if (missing.length) throw new CentreGroupError(`No school with id ${missing.join(", ")}.`, 400, "UNKNOWN_SCHOOL");
}

async function list() {
  const snap = await col().get();
  return snap.docs.map(d => shape(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
}

async function get(groupId) {
  if (!ID_RE.test(String(groupId || ""))) throw new CentreGroupError("Group not found.", 404, "NOT_FOUND");
  const snap = await col().doc(groupId).get();
  if (!snap.exists) throw new CentreGroupError("Group not found.", 404, "NOT_FOUND");
  return shape(snap.id, snap.data());
}

async function create(input, { actorId = "system" } = {}) {
  const data = clean(input);
  await checkSchoolsExist(data.schoolIds);
  const now = new Date().toISOString();
  const ref = col().doc();
  await ref.set({ ...data, createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId });
  return shape(ref.id, { ...data, createdAt: now, updatedAt: now });
}

async function update(groupId, input, { actorId = "system" } = {}) {
  const before = await get(groupId);
  const data = clean(input);
  await checkSchoolsExist(data.schoolIds);
  const now = new Date().toISOString();
  await col().doc(groupId).update({ ...data, updatedAt: now, updatedBy: actorId });
  return { ...before, ...data, updatedAt: now };
}

async function remove(groupId) {
  await get(groupId);
  await col().doc(groupId).delete();
  return { removed: groupId };
}

/**
 * The schools this caller may compare, their own first. Always contains the
 * school they are signed in to, so an owner with one centre still gets a
 * (one-column) dashboard. Other schools come only from a group that lists
 * both the caller's email and their current school.
 */
async function schoolsFor(user) {
  const home = user.schoolId;
  const email = String(user.email || "").trim().toLowerCase();
  if (!email) return { schoolIds: [home], groups: [] };

  const snap = await col().where("ownerEmails", "array-contains", email).get();
  const groups = snap.docs
    .map(d => shape(d.id, d.data()))
    .filter(g => g.schoolIds.includes(home));

  const others = uniq(groups.flatMap(g => g.schoolIds)).filter(id => id !== home).sort();
  return {
    schoolIds: [home, ...others],
    groups: groups.map(g => ({ groupId: g.groupId, name: g.name })),
  };
}

module.exports = { CentreGroupError, MAX_SCHOOLS, MAX_OWNERS, clean, list, get, create, update, remove, schoolsFor };
