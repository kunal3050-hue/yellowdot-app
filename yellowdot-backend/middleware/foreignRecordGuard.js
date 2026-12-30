/**
 * foreignRecordGuard.js — a request may not name another school's child or employee
 * ─────────────────────────────────────────────────────────────────────────────
 * Handlers check the record in the address, but many take a studentId or
 * staffId in the body and used it as given: marking attendance for another
 * school's child overwrote that school's row, and saving a salary for another
 * school's employee put them on this school's payroll.
 *
 * authenticate() runs this for every signed-in request that changes something.
 * It looks up each child and employee the request names and answers "not found"
 * if one belongs to a different school. An id that matches nobody is left for
 * the handler to deal with.
 */
const { db } = require("../firebaseAdmin");

const CHILD    = new Set(["studentId", "studentIds", "childId", "childIds"]);
const EMPLOYEE = new Set(["staffId", "staffIds", "employeeId", "teacherId", "teacherIds", "assignedTeacherId"]);
const ID       = /^[^/\s]{1,128}$/;
const WRITES   = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const MAX_IDS  = 500;

/** Document paths of the children and employees a request names. */
function recordsNamed(body, urlPath = "") {
  const found = new Set();
  const add = (col, v) => { if (typeof v === "string" && ID.test(v) && v !== "." && v !== "..") found.add(`${col}/${v}`); };
  const walk = (v, depth) => {
    if (!v || typeof v !== "object" || depth > 6) return;
    for (const [key, x] of Object.entries(v)) {
      const col = CHILD.has(key) ? "students" : EMPLOYEE.has(key) ? "staff" : null;
      if (col) for (const id of [].concat(x)) add(col, id);
      if (x && typeof x === "object") walk(x, depth + 1);
    }
  };
  walk(body, 0);
  // /api/<area>/<id>/… : an id in the address may be a child or an employee.
  for (const part of urlPath.split("/").slice(3)) {
    let id; try { id = decodeURIComponent(part); } catch { continue; }
    add("students", id); add("staff", id);
  }
  return [...found];
}

async function foreignRecordGuard(req, res, next) {
  const { schoolId, role } = req.user || {};
  if (!WRITES.has(req.method) || !schoolId || req.user.isPlatform || role === "franchise_hq") return next();
  const paths = recordsNamed(req.body, (req.baseUrl || "") + (req.path || ""));
  if (!paths.length) return next();
  if (paths.length > MAX_IDS) return res.status(400).json({ success: false, error: "Too many children or employees in one request." });
  try {
    const snaps = await db.getAll(...paths.map(p => db.doc(p)));
    const foreign = snaps.find(s => s.exists && s.data().schoolId && s.data().schoolId !== schoolId);
    if (!foreign) return next();
    console.warn(`[foreign-record] ${req.method} ${req.path} by ${req.user.userId} (${schoolId}) named ${foreign.ref.path}`);
    return res.status(404).json({ success: false, error: "Not found." });
  } catch (err) { return next(err); }
}

module.exports = { foreignRecordGuard, recordsNamed };
