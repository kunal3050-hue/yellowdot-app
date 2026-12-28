/**
 * franchiseOrgService.js — Franchise head offices · who they are, which schools are theirs
 * ─────────────────────────────────────────────────────────────────────────────
 * A head office is a login with NO school. It lives here and not in users/{uid}
 * for the same reasons platformUsers does (see authMiddleware 1c), plus one:
 * route code that asks for a school falls back to SCHOOL_ID, so a head office
 * must never reach that code at all. `isAllowedPath` is that gate, and
 * authenticate() applies it to every request.
 *
 *   franchiseOrgs/{orgId}
 *     name          "Yellow Dot"
 *     status        active | inactive     inactive = nobody can sign in to it
 *     memberEmails  ["hq@brand.com"]      lower-cased; each belongs to one org
 *     schoolIds     ["ydnerul"]           schools it may see totals for; each belongs to one org
 *
 * Only the platform (super_admin / developer) writes this collection. The
 * schoolIds list is the ONLY thing that lets a head office read a school's
 * totals, and it is read again on every request.
 */

const { db } = require("../firebaseAdmin");

const COL = "franchiseOrgs";
const ROLE = "franchise_hq";
const MAX_SCHOOLS = 200;
const MAX_MEMBERS = 20;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class FranchiseError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "FranchiseError";
    this.status = status;
    this.code = code;
  }
}

const col = () => db.collection(COL);
const uniq = list => [...new Set(list)];
const lower = v => String(v || "").trim().toLowerCase();

const shape = (id, d) => ({
  orgId: id,
  name: d.name || "",
  status: d.status === "inactive" ? "inactive" : "active",
  memberEmails: Array.isArray(d.memberEmails) ? d.memberEmails : [],
  schoolIds: Array.isArray(d.schoolIds) ? d.schoolIds : [],
  createdAt: d.createdAt || "", updatedAt: d.updatedAt || "",
});

// ── What a head office login may reach ───────────────────────────────────────

const AUTH_PATHS = new Set([
  "/api/auth/me", "/api/auth/sync-user", "/api/auth/logout",
  "/api/auth/accept-policies", "/api/auth/refresh-permissions",
]);

/**
 * Everything not listed is refused, including routes that do not exist yet.
 * An odd spelling of an allowed path (capitals, a trailing slash) is refused
 * too: that fails safe, and our own client never sends one.
 */
function isAllowedPath(path) {
  const p = String(path || "");
  return AUTH_PATHS.has(p) || p === "/api/franchise-hq" || p.startsWith("/api/franchise-hq/");
}

/** The head office this verified email belongs to, or null. Inactive ones are returned: the caller refuses them. */
async function findByEmail(email) {
  const value = lower(email);
  if (!value) return null;
  const snap = await col().where("memberEmails", "array-contains", value).limit(1).get();
  return snap.empty ? null : shape(snap.docs[0].id, snap.docs[0].data());
}

// ── Platform console ─────────────────────────────────────────────────────────

function clean(input = {}) {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
  if (!name) throw new FranchiseError("Give the head office a name.");
  const strings = (list, fn) => uniq((Array.isArray(list) ? list : []).map(v => (typeof v === "string" ? fn(v) : "")).filter(Boolean));

  const memberEmails = strings(input.memberEmails, lower);
  const badEmail = memberEmails.find(e => !EMAIL_RE.test(e));
  if (badEmail) throw new FranchiseError(`"${badEmail}" is not an email address.`);
  if (!memberEmails.length) throw new FranchiseError("Add at least one person's email.");
  if (memberEmails.length > MAX_MEMBERS) throw new FranchiseError(`A head office can have up to ${MAX_MEMBERS} people.`);

  const schoolIds = strings(input.schoolIds, s => s.trim());
  const badId = schoolIds.find(s => !ID_RE.test(s));
  if (badId) throw new FranchiseError(`"${badId}" is not a school id.`);
  if (schoolIds.length > MAX_SCHOOLS) throw new FranchiseError(`A head office can have up to ${MAX_SCHOOLS} schools.`);

  return { name, memberEmails, schoolIds, status: input.status === "inactive" ? "inactive" : "active" };
}

/**
 * An email that already signs in as something else is refused. School staff
 * and platform operators would win over the head office at sign-in, so the
 * login would silently never work; a parent would lose their child's app.
 */
async function checkEmails(emails) {
  for (const email of emails) {
    const [user, operator, father, mother] = await Promise.all([
      db.collection("users").where("email", "==", email).limit(1).get(),
      db.collection("platformUsers").where("email", "==", email).limit(1).get(),
      db.collection("students").where("fatherEmail", "==", email).limit(1).get(),
      db.collection("students").where("motherEmail", "==", email).limit(1).get(),
    ]);
    const as = !user.empty ? "a school login" : !operator.empty ? "a platform login"
      : (!father.empty || !mother.empty) ? "a parent login" : "";
    if (as) throw new FranchiseError(`${email} is already ${as}. Use a separate email for head office.`, 409, "EMAIL_IN_USE");
  }
}

async function check(data, orgId = null) {
  const snaps = await Promise.all(data.schoolIds.map(id => db.collection("tenants").doc(id).get()));
  const missing = data.schoolIds.filter((_, i) => !snaps[i].exists);
  if (missing.length) throw new FranchiseError(`No school with id ${missing.join(", ")}.`, 400, "UNKNOWN_SCHOOL");

  const others = (await list()).filter(o => o.orgId !== orgId);
  for (const o of others) {
    const email = data.memberEmails.find(e => o.memberEmails.includes(e));
    if (email) throw new FranchiseError(`${email} already belongs to ${o.name}.`, 409, "EMAIL_IN_USE");
    const school = data.schoolIds.find(s => o.schoolIds.includes(s));
    if (school) throw new FranchiseError(`School ${school} already belongs to ${o.name}.`, 409, "SCHOOL_IN_USE");
  }
  await checkEmails(data.memberEmails);
}

async function list() {
  const snap = await col().get();
  return snap.docs.map(d => shape(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
}

async function get(orgId) {
  const snap = ID_RE.test(String(orgId || "")) ? await col().doc(orgId).get() : null;
  if (!snap || !snap.exists) throw new FranchiseError("Head office not found.", 404, "NOT_FOUND");
  return shape(snap.id, snap.data());
}

async function create(input, { actorId = "system" } = {}) {
  const data = clean(input);
  await check(data);
  const now = new Date().toISOString();
  const ref = col().doc();
  await ref.set({ ...data, createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId });
  return shape(ref.id, { ...data, createdAt: now, updatedAt: now });
}

/** Unlinking a school stops its totals and new statements; its register entry and issued statements stay. */
async function update(orgId, input, { actorId = "system" } = {}) {
  const before = await get(orgId);
  const data = clean(input);
  await check(data, orgId);
  const now = new Date().toISOString();
  await col().doc(orgId).update({ ...data, updatedAt: now, updatedBy: actorId });
  return { ...before, ...data, updatedAt: now };
}

module.exports = { ROLE, COL, FranchiseError, isAllowedPath, findByEmail, clean, list, get, create, update };
