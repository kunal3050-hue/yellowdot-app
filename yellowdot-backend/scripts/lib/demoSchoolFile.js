/**
 * demoSchoolFile.js — Little Stars as one file, and the rules for loading it
 * ─────────────────────────────────────────────────────────────────────────────
 * exportDemoSchool.js writes the file from the local emulator; loadDemoSchool.js
 * loads it where real schools live. Both sides use checkFile(), so a record that
 * is not clearly Little Stars' own never gets as far as a write.
 */
const { SCHOOL_ID } = require("./demoSchoolRename");

const DEMO_UIDS = ["ls-owner", "ls-principal", "ls-centeradmin", "ls-teacher", "ls-reception", "ls-accountant", "ls-parent"];

// Platform records, shared numbering and logs: never part of a school's copy.
const NEVER = /^(_|platform|franchise|centreGroups|auditLogs|cctv|staffDevices|staffInbox)/;

const pack = v => {
  if (v && typeof v.toDate === "function") return { __time: v.toDate().toISOString() };
  if (v instanceof Date) return { __time: v.toISOString() };
  if (Array.isArray(v)) return v.map(pack);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, pack(x)]));
  return v;
};
const unpack = v => {
  if (Array.isArray(v)) return v.map(unpack);
  if (v && typeof v === "object") return typeof v.__time === "string" ? new Date(v.__time) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
  return v;
};

/** Everything wrong with a file, as sentences. Empty means it may be loaded. */
function checkFile(file) {
  const bad = [];
  if (file?.schoolId !== SCHOOL_ID || !Array.isArray(file.docs) || !Array.isArray(file.logins)) return ["This is not a Little Stars file."];
  const own = new Set(file.docs.filter(d => d.data?.schoolId === SCHOOL_ID).map(d => d.path));
  const seen = new Set();
  for (const { path, data } of file.docs) {
    const parts = String(path).split("/");
    if (parts.length % 2 || parts.some(p => !p || p === "." || p === "..")) { bad.push(`${path}: not a record`); continue; }
    if (seen.has(path)) bad.push(`${path}: twice in the file`);
    seen.add(path);
    if (NEVER.test(parts[0])) bad.push(`${path}: not a school's own record`);
    const belongs = path === `tenants/${SCHOOL_ID}` || own.has(path) || (parts.length === 4 && own.has(parts.slice(0, 2).join("/")));
    if (!belongs) bad.push(`${path}: does not say it is Little Stars'`);
    if (parts[0] === "users" && !DEMO_UIDS.includes(parts[1])) bad.push(`${path}: not a sample login`);
    if (parts[0] === "roles" && !parts[1].startsWith(`${SCHOOL_ID}__`)) bad.push(`${path}: another school's role`);
    if (parts[0] === "tenants" && data.isDemo !== true) bad.push(`${path}: not marked as a sample school`);
    const real = JSON.stringify(data).match(/[^\s@"]+@[^\s@"]+\.[^\s@"]+/g)?.find(e => !e.endsWith(".demo"));
    if (real) bad.push(`${path}: has an email address that is not made up`);
  }
  if (!seen.has(`tenants/${SCHOOL_ID}`)) bad.push("The school itself is missing.");
  for (const l of file.logins) if (!DEMO_UIDS.includes(l.uid) || !/@littlestars\.demo$/.test(l.email)) bad.push(`login ${l.uid}: not a sample login`);
  return bad;
}

module.exports = { DEMO_UIDS, SCHOOL_ID, pack, unpack, checkFile };
