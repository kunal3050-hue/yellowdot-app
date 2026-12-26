/**
 * roleAuditBackfill.js — the rules for reconstructing unlogged role history.
 *
 * Pure: no Firestore, no credentials, no I/O. It takes role documents and
 * returns the audit entries they evidence, so the same rules can be unit
 * tested and run over an exported copy of production without pointing a local
 * process at the live project.
 *
 * The one rule that matters: never assert more than the data supports. A role
 * document proves WHEN it was last written and BY WHOM, and nothing about the
 * writes before that — those are gone. A module is named in `changes` only
 * when the document (or a backup) still shows it.
 */

// Scripts that wrote role docs without logging, and what each one touched.
const KNOWN_ACTORS = {
  "billing-rbac-grant": { module: "billing", action: "PERMISSIONS_UPDATED" },
  "cctv-rbac-align":    { module: "cctv",    action: "PERMISSIONS_UPDATED" },
};

const isUid = v => /^[A-Za-z0-9]{20,}$/.test(v || "");

// Whole-word match, done by splitting rather than by a regex: the first cut
// of this used a template literal, where a backslash-b escape is a backspace
// character and not a word boundary, so it silently credited no module.
function mentions(text, word) {
  const w = String(word).toLowerCase();
  return String(text || "").toLowerCase().split(/[^a-z0-9_]+/).includes(w);
}

/** One entry per role, from what its own document still records. */
function fromRoleDoc(doc, schoolId) {
  const { roleId, updatedAt, updatedBy, permissions = {}, isActive } = doc || {};
  if (!roleId || !updatedAt) return null;

  const known  = KNOWN_ACTORS[updatedBy];
  const action = known && isActive === false ? "ROLE_UPDATED"
               : known ? known.action
               : "PERMISSIONS_UPDATED";

  const changes = [];
  // Name a module only when the document still shows it present. A removal
  // (parent losing cctv, say) leaves nothing to point at, so the entry records
  // that a change happened without claiming to know which key moved.
  if (known && permissions[known.module]) changes.push(known.module);
  if (isActive === false && updatedBy === "cctv-rbac-align") changes.push("isActive");

  // An ad-hoc write names its own subject in updatedBy ("ops: grant teacher
  // observations …"); credit a module only if the doc actually holds that key.
  if (!known) {
    for (const key of Object.keys(permissions)) {
      if (mentions(updatedBy, key)) changes.push(key);
    }
  }

  return {
    roleId,
    schoolId,
    action,
    actorId:    updatedBy || "unknown",
    timestamp:  updatedAt,
    changes:    [...new Set(changes)].sort(),
    backfilled: true,
    source:     "role-document",
    note:       isUid(updatedBy)
      ? "Reconstructed from the role document; actor recorded as a user id only."
      : "Reconstructed from the role document's updatedAt/updatedBy.",
  };
}

/** Entries evidenced by a pre-write backup, for writes later runs overwrote. */
function fromBackup(data, file, schoolId) {
  if (!data || data.schoolId !== schoolId || !data.takenAt || !data.roles) return [];
  const module = data.module || "cctv";
  return Object.entries(data.roles)
    .filter(([, before]) => Boolean(before))
    .map(([roleId]) => ({
      roleId,
      schoolId,
      action:     "PERMISSIONS_UPDATED",
      actorId:    file.includes("billing") ? "billing-rbac-grant" : "cctv-rbac-align",
      timestamp:  data.takenAt,
      changes:    [module],
      backfilled: true,
      source:     `backup:${file}`,
      note:       "Reconstructed from a pre-write backup taken by the script that made the change.",
    }));
}

/**
 * Drop anything already recorded, and anything this run would duplicate.
 * `logged` maps roleId → Set of timestamps already in permissionAuditLogs.
 */
function plan(entries, logged = {}) {
  const seen = {};
  const keep = [], skip = [];
  for (const e of entries) {
    const have = seen[e.roleId] || (seen[e.roleId] = new Set(logged[e.roleId] || []));
    if (have.has(e.timestamp)) { skip.push(e); continue; }
    have.add(e.timestamp);
    keep.push(e);
  }
  keep.sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
  return { keep, skip };
}

module.exports = { fromRoleDoc, fromBackup, plan, KNOWN_ACTORS };
