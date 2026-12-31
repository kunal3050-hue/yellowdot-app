/** Records with no schoolId, and filling it in. Used by reportMissingSchool.js. */
async function withoutSchool(db, collection) {
  // A missing field cannot be queried for, so read them all.
  const snap = await db.collection(collection).get();
  return snap.docs.map(d => ({ id: d.id, data: d.data() })).filter(r => !r.data.schoolId);
}

async function fillSchool(db, collection, rows, schoolId) {
  if (!schoolId) throw new Error("schoolId is required");
  let n = 0;
  for (const r of rows) {
    if (r.data.schoolId) continue;
    await db.collection(collection).doc(r.id).set({ schoolId, updatedAt: new Date().toISOString() }, { merge: true });
    n++;
  }
  return n;
}

module.exports = { withoutSchool, fillSchool };
