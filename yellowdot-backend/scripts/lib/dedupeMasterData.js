/**
 * Plan for merging duplicate departments and designations. Pure, for testing.
 *
 * Departments are duplicates when their names match (case/spacing ignored);
 * designations when name and department name both match. In each group one
 * keeper stays: the copy most referenced, then the oldest, then the lowest id.
 * Everything pointing at a duplicate is moved to its keeper.
 */
const key = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

function _pickKeepers(rows, groupKey, refCount) {
  const groups = new Map();
  for (const r of rows) {
    if (r.mergedInto) continue;
    const k = groupKey(r);
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  const mergeInto = {};
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const [keep, ...dupes] = [...list].sort((a, b) =>
      (refCount(b.id) - refCount(a.id)) ||
      String(a.createdAt || "").localeCompare(String(b.createdAt || "")) ||
      a.id.localeCompare(b.id));
    for (const d of dupes) mergeInto[d.id] = keep.id;
  }
  return mergeInto;
}

function planDedupe({ departments, designations, staff }) {
  const count = (field) => (id) => staff.filter(s => s[field] === id).length;
  const deptRefs = id => count("departmentId")(id) + designations.filter(d => d.departmentId === id).length;

  const deptMerge  = _pickKeepers(departments, d => key(d.name), deptRefs);
  const desigMerge = _pickKeepers(designations, d => `${key(d.name)}|${key(d.departmentName)}`, count("designationId"));

  const designationMoves = designations
    .filter(d => !d.mergedInto && !desigMerge[d.id] && deptMerge[d.departmentId])
    .map(d => ({ id: d.id, departmentId: deptMerge[d.departmentId] }));
  const staffMoves = staff
    .map(s => ({
      id: s.id,
      ...(deptMerge[s.departmentId]   ? { departmentId:  deptMerge[s.departmentId] }   : {}),
      ...(desigMerge[s.designationId] ? { designationId: desigMerge[s.designationId] } : {}),
    }))
    .filter(m => m.departmentId || m.designationId);

  return { deptMerge, desigMerge, designationMoves, staffMoves };
}

module.exports = { planDedupe };
