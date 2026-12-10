/**
 * staffLoginLinks — decide which employee records can be linked to which
 * logins, and report everything else that is out of step between them.
 *
 * Pure: takes plain arrays, returns a plan. scripts/linkStaffToLogins.js does
 * the reading and writing; test/staffLoginLinks.test.js covers the rules.
 *
 * An employee (staff/{id}) and a login (users/{uid}) are the same person only
 * when staff.linkedUserId says so. Self-service (my payslips, my leave, ...)
 * and the Employees → login role sync both depend on that link, and the only
 * ways to make it were Invite and Link user, one record at a time. So
 * schools that created employees and logins separately have neither.
 *
 * Rules for proposing a link — all must hold, otherwise it is reported and
 * left for a person:
 *   • the employee is not deleted and has no linkedUserId yet;
 *   • it has an email, and exactly one login in the SAME school has that email;
 *   • that login is a real profile (not a Google mirror — those have aliasOf
 *     and no email), not a parent, and not developer / super_admin;
 *   • no other employee already links to it, or is proposed for it.
 */

const BYPASS = new Set(["developer", "super_admin"]);
const norm   = e => String(e || "").trim().toLowerCase();

function planLinks({ staff = [], users = [] }) {
  const live    = staff.filter(s => !s.deletedAt);
  const userById = new Map(users.map(u => [u.id, u]));
  const linkedTo = new Map();                     // uid -> [staffId]
  for (const s of live) if (s.linkedUserId) {
    linkedTo.set(s.linkedUserId, [...(linkedTo.get(s.linkedUserId) || []), s.id]);
  }

  // Logins eligible to be linked, indexed by school + email.
  const byKey = new Map();
  for (const u of users) {
    const email = norm(u.email);
    if (!email || u.aliasOf) continue;
    const key = `${u.schoolId}|${email}`;
    byKey.set(key, [...(byKey.get(key) || []), u]);
  }

  const proposed = [];
  const ambiguous = [];
  const blocked = [];
  const noLogin = [];

  for (const s of live.filter(s => !s.linkedUserId)) {
    const email = norm(s.email);
    const label = { staffId: s.id, name: s.name || s.displayName || "", email };
    if (!email) { noLogin.push({ ...label, why: "employee has no email" }); continue; }

    const candidates = byKey.get(`${s.schoolId}|${email}`) || [];
    if (candidates.length === 0) { noLogin.push({ ...label, why: "no login with this email in this school" }); continue; }
    if (candidates.length > 1) {
      ambiguous.push({ ...label, why: `${candidates.length} logins share this email`, uids: candidates.map(u => u.id) });
      continue;
    }
    const u = candidates[0];
    if (u.role === "parent")   { blocked.push({ ...label, uid: u.id, why: "that login is a parent account" }); continue; }
    if (BYPASS.has(u.role))    { blocked.push({ ...label, uid: u.id, why: `that login is ${u.role}; link it by hand if wanted` }); continue; }
    if (linkedTo.has(u.id))    { blocked.push({ ...label, uid: u.id, why: `login already linked to employee ${linkedTo.get(u.id).join(", ")}` }); continue; }
    proposed.push({ ...label, uid: u.id, loginRole: u.role || "", staffRole: s.role || "" });
  }

  // Two employees proposing the same login: neither is safe.
  const count = new Map();
  for (const p of proposed) count.set(p.uid, (count.get(p.uid) || 0) + 1);
  const links = [];
  for (const p of proposed) {
    if (count.get(p.uid) > 1) ambiguous.push({ ...p, why: "more than one employee has this login's email" });
    else links.push(p);
  }

  // Problems with links that already exist — reported, never changed here.
  const brokenLinks = [];
  for (const s of live.filter(s => s.linkedUserId)) {
    const u = userById.get(s.linkedUserId);
    const base = { staffId: s.id, name: s.name || s.displayName || "", uid: s.linkedUserId };
    if (!u) brokenLinks.push({ ...base, why: "linked login does not exist" });
    else if (u.aliasOf) brokenLinks.push({ ...base, why: `linked to a Google mirror; the original login is ${u.aliasOf}` });
    else if (u.schoolId !== s.schoolId) brokenLinks.push({ ...base, why: `login belongs to school ${u.schoolId}` });
  }
  for (const [uid, ids] of linkedTo) if (ids.length > 1) {
    brokenLinks.push({ staffId: ids.join(", "), name: "", uid, why: "one login linked to several employees" });
  }

  // Role differences — after linking, saving the employee would push its role
  // to the login, so these are worth a look before anyone edits them.
  const roleMismatches = [];
  const willLink = new Map(links.map(l => [l.staffId, l.uid]));
  for (const s of live) {
    const uid = s.linkedUserId || willLink.get(s.id);
    const u = uid && userById.get(uid);
    if (!u || BYPASS.has(u.role)) continue;
    if ((s.role || "") !== (u.role || "")) {
      roleMismatches.push({ staffId: s.id, name: s.name || s.displayName || "", staffRole: s.role || "", loginRole: u.role || "" });
    }
  }

  // Logins nobody is (or will be) linked to.
  const linkedUids = new Set([...linkedTo.keys(), ...links.map(l => l.uid)]);
  const loginsWithoutEmployee = users
    .filter(u => !u.aliasOf && u.role !== "parent" && !linkedUids.has(u.id))
    .map(u => ({ uid: u.id, email: norm(u.email), role: u.role || "", schoolId: u.schoolId || "" }));

  return { links, ambiguous, blocked, noLogin, brokenLinks, roleMismatches, loginsWithoutEmployee };
}

module.exports = { planLinks };
