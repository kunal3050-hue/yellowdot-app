/**
 * familyService.js — Firestore-backed family/sibling management
 * ──────────────────────────────────────────────────────────────
 * Collection: families/{familyId}
 * Subcollections: notes, documents, timeline
 *
 * Isolation:
 *   schoolId — stored on every doc; all reads scope to schoolId
 *   centerId — stored and optionally used as a read filter
 *
 * Timestamps: createdAt (on create), updatedAt (on every write)
 * ID format:  FAM001, FAM002, … (atomic counter in _counters/families)
 */

const { randomUUID } = require("crypto");
const { db } = require("../firebaseAdmin");
const store     = require("./privateFileStore");
const { sniff, cleanName } = require("./studentDocumentService");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const col       = () => db.collection("families");
const nowISO    = () => new Date().toISOString();

// ── Document mapper ────────────────────────────────────────────────

function docToFamily(snap) {
  const d  = snap.data ? snap.data() : snap;
  const id = snap.id   || d.familyId || "";
  return {
    familyId:         d.familyId         || id,
    familyCode:       d.familyCode       || "",
    guardian1Name:    d.guardian1Name    || d.fatherName  || "",
    guardian2Name:    d.guardian2Name    || d.motherName  || "",
    // Legacy aliases kept for backwards-compat reads
    fatherName:       d.guardian1Name    || d.fatherName  || "",
    motherName:       d.guardian2Name    || d.motherName  || "",
    primaryContact:   d.primaryContact   || "",
    alternateContact: d.alternateContact || "",
    email:            d.email            || "",
    address:          d.address          || "",
    centerId:         d.centerId         || "",
    schoolId:         d.schoolId         || SCHOOL_ID,
    studentIds:       Array.isArray(d.studentIds) ? d.studentIds : [],
    billingPreference:d.billingPreference|| "separate",
    active:           d.active !== false,
    createdAt:        d.createdAt        || "",
    updatedAt:        d.updatedAt        || "",
    createdBy:        d.createdBy        || "",
  };
}

// ── Atomic ID generation ──────────────────────────────────────────

async function _nextFamilyId() {
  const counterRef = db.collection("_counters").doc("families");
  let nextNum = 1;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    nextNum = snap.exists ? (snap.data().count || 0) + 1 : 1;
    tx.set(counterRef, { count: nextNum }, { merge: true });
  });
  const id   = `FAM${String(nextNum).padStart(3, "0")}`;
  const code = `YD-FAM-${String(nextNum).padStart(3, "0")}`;
  return { id, code };
}

// ── Timeline helper ────────────────────────────────────────────────

async function _logEvent(familyId, { type, description, actorUserId = "system", metadata = {} }) {
  try {
    const ref = col().doc(familyId).collection("timeline").doc();
    await ref.set({
      eventId:     ref.id,
      type,
      description,
      actorUserId,
      metadata,
      createdAt:   nowISO(),
    });
  } catch {
    // Timeline failures must never block the primary operation
  }
}

// ── Read ───────────────────────────────────────────────────────────

async function getAll({ schoolId = SCHOOL_ID, centerId, active } = {}) {
  let q = col().where("schoolId", "==", schoolId);
  const snap = await q.get();
  let families = snap.docs.map(docToFamily);

  if (centerId)             families = families.filter(f => f.centerId === centerId);
  if (active !== undefined) families = families.filter(f => f.active === (active !== "false" && active !== false));

  families.sort((a, b) => {
    const nameA = a.guardian1Name || a.guardian2Name || "";
    const nameB = b.guardian1Name || b.guardian2Name || "";
    return nameA.localeCompare(nameB);
  });
  return families;
}

async function getOne(familyId) {
  const ref  = col().doc(familyId);
  const snap = await ref.get();
  if (snap.exists) return docToFamily(snap);

  const q = await col().where("familyId", "==", familyId).limit(1).get();
  if (q.empty) return null;
  return docToFamily(q.docs[0]);
}

async function getByStudentId(studentId, { schoolId } = {}) {
  const q = await col().where("studentIds", "array-contains", studentId).get();
  const hit = q.docs.map(docToFamily).find(f => !schoolId || f.schoolId === schoolId);
  return hit || null;
}

async function count(schoolId = SCHOOL_ID) {
  const snap = await col().where("schoolId", "==", schoolId).where("active", "==", true).get();
  return snap.size;
}

// ── Write ──────────────────────────────────────────────────────────

async function create(data, { schoolId = SCHOOL_ID, actorUserId = "system" } = {}) {
  const { id: familyId, code: familyCode } = await _nextFamilyId();

  // Accept both new guardian1/2 and legacy father/mother keys
  const g1 = (data.guardian1Name || data.fatherName || "").trim();
  const g2 = (data.guardian2Name || data.motherName || "").trim();

  const doc = {
    familyId,
    familyCode,
    guardian1Name:     g1,
    guardian2Name:     g2,
    // Write legacy aliases so older readers still work
    fatherName:        g1,
    motherName:        g2,
    primaryContact:    (data.primaryContact    || "").trim(),
    alternateContact:  (data.alternateContact  || "").trim(),
    email:             (data.email             || "").toLowerCase().trim(),
    address:           (data.address           || "").trim(),
    centerId:          data.centerId           || "",
    schoolId,
    // Children are linked one by one below, so each student doc gets its
    // familyId and siblingOrder — billing reads those, not this array.
    studentIds:        [],
    billingPreference: data.billingPreference  || "separate",
    active:            true,
    createdAt:         nowISO(),
    updatedAt:         nowISO(),
    createdBy:         actorUserId,
  };

  await col().doc(familyId).set(doc);
  await _logEvent(familyId, {
    type:        "FAMILY_CREATED",
    description: `Family ${familyCode} created`,
    actorUserId,
  });
  const toLink = Array.isArray(data.studentIds) ? [...new Set(data.studentIds.map(String))] : [];
  for (const studentId of toLink) {
    await addStudent(familyId, studentId, { schoolId, actorUserId });
  }
  return { success: true, familyId, familyCode };
}

async function update(familyId, data, { actorUserId = "system" } = {}) {
  let ref  = col().doc(familyId);
  let snap = await ref.get();
  if (!snap.exists) {
    const q = await col().where("familyId", "==", familyId).limit(1).get();
    if (q.empty) return null;
    ref  = q.docs[0].ref;
    snap = q.docs[0];
  }

  const updates = { updatedAt: nowISO(), updatedBy: actorUserId };

  // Accept both naming conventions
  const g1 = data.guardian1Name !== undefined ? data.guardian1Name : data.fatherName;
  const g2 = data.guardian2Name !== undefined ? data.guardian2Name : data.motherName;

  if (g1 !== undefined) { updates.guardian1Name = g1.trim(); updates.fatherName = g1.trim(); }
  if (g2 !== undefined) { updates.guardian2Name = g2.trim(); updates.motherName = g2.trim(); }

  if (data.primaryContact    !== undefined) updates.primaryContact    = data.primaryContact.trim();
  if (data.alternateContact  !== undefined) updates.alternateContact  = data.alternateContact.trim();
  if (data.email             !== undefined) updates.email             = data.email.toLowerCase().trim();
  if (data.address           !== undefined) updates.address           = data.address.trim();
  if (data.centerId          !== undefined) updates.centerId          = data.centerId;
  if (data.active            !== undefined) updates.active            = Boolean(data.active);
  if (data.billingPreference !== undefined) updates.billingPreference = data.billingPreference;
  // studentIds is deliberately not editable here: linking goes through
  // addStudent/removeStudent so the student docs stay in step with it.

  await ref.update(updates);
  return { success: true, message: "Family updated successfully" };
}

// ── Student linking ────────────────────────────────────────────────

class FamilyError extends Error {
  constructor(message, status = 400) { super(message); this.name = "FamilyError"; this.status = status; }
}

const studentName = d => d?.studentName || d?.Student_Name || "";

/**
 * A date of birth as "YYYY-MM-DD", or "". Most are stored that way, but the
 * Add Student form has also written DD/MM/YYYY (Indian order); compared as
 * text, "21/12/2022" would sort before "08/01/2023" and before any ISO date.
 */
function isoDob(dob) {
  const v = String(dob || "").trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

/**
 * Number the family's children eldest first (by date of birth; a child with
 * no date goes after those with one, in the order they were linked). Billing
 * gives the sibling discount by this siblingOrder among ACTIVE children, so
 * the eldest pays full fee whatever order the children were linked in.
 */
async function _reorder(studentIds) {
  const snaps = await Promise.all(studentIds.map(id => db.collection("students").doc(id).get()));
  const kids = snaps
    .map((snap, i) => ({ id: studentIds[i], dob: snap.exists ? isoDob(snap.data().dob) : "", i, exists: snap.exists }))
    .filter(k => k.exists);
  kids.sort((a, b) => {
    if (a.dob && b.dob && a.dob !== b.dob) return a.dob.localeCompare(b.dob);
    if (a.dob && !b.dob) return -1;
    if (!a.dob && b.dob) return 1;
    return a.i - b.i;
  });
  const sibling = kids.length > 1;
  await Promise.all(kids.map((k, n) => db.collection("students").doc(k.id).update({
    siblingOrder: n + 1,
    isSibling:    sibling,
    updatedAt:    nowISO(),
  })));
}

/**
 * Link a child. The child must be in the family's own school; a child who is
 * already in another family is moved (taken out of that one first), because
 * billing can only read one familyId per child.
 */
async function addStudent(familyId, studentId, { schoolId, actorUserId = "system" } = {}) {
  const family = await getOne(familyId);
  if (!family) return null;
  const scope = schoolId || family.schoolId;
  if (family.schoolId !== scope) return null;

  const studentSnap = await db.collection("students").doc(studentId).get();
  if (!studentSnap.exists || studentSnap.data().schoolId !== scope) {
    throw new FamilyError("Child not found.", 404);
  }
  const name = studentName(studentSnap.data()) || studentId;

  if (family.studentIds.includes(studentId)) {
    return { success: true, message: "Student already linked to this family" };
  }

  const previous = studentSnap.data().familyId;
  if (previous && previous !== family.familyId) {
    const old = await getOne(previous);
    if (old && old.schoolId === scope) {
      await removeStudent(old.familyId, studentId, { schoolId: scope, actorUserId, movedTo: family.familyCode });
    }
  }

  const newIds = [...family.studentIds, studentId];
  await col().doc(family.familyId).update({
    studentIds: newIds,
    updatedAt:  nowISO(),
    updatedBy:  actorUserId,
  });
  await db.collection("students").doc(studentId).update({ familyId: family.familyId, updatedAt: nowISO() });
  await _reorder(newIds);

  await _logEvent(family.familyId, {
    type:        "CHILD_LINKED",
    description: `${name} linked to family`,
    actorUserId,
    metadata:    { studentId, studentName: name },
  });

  return { success: true, message: "Student linked to family" };
}

async function removeStudent(familyId, studentId, { schoolId, actorUserId = "system", movedTo = "" } = {}) {
  const family = await getOne(familyId);
  if (!family) return null;
  if (schoolId && family.schoolId !== schoolId) return null;
  if (!family.studentIds.includes(studentId)) {
    throw new FamilyError("This child is not in this family.", 404);
  }

  const newIds = family.studentIds.filter(id => id !== studentId);
  await col().doc(family.familyId).update({
    studentIds: newIds,
    updatedAt:  nowISO(),
    updatedBy:  actorUserId,
  });

  const studentSnap = await db.collection("students").doc(studentId).get().catch(() => null);
  if (studentSnap?.exists && studentSnap.data().familyId === family.familyId) {
    await db.collection("students").doc(studentId).update({
      familyId:     null,
      isSibling:    false,
      siblingOrder: null,
      updatedAt:    nowISO(),
    });
  }
  await _reorder(newIds);

  const name = studentName(studentSnap?.exists ? studentSnap.data() : null) || studentId;
  await _logEvent(family.familyId, {
    type:        "CHILD_UNLINKED",
    description: movedTo ? `${name} moved to family ${movedTo}` : `${name} removed from family`,
    actorUserId,
    metadata:    { studentId, studentName: name },
  });

  return { success: true, message: "Student removed from family" };
}

async function remove(familyId) {
  const family = await getOne(familyId);
  if (!family) return false;

  // Clear familyId from all linked students
  await Promise.all(
    family.studentIds.map(id =>
      db.collection("students").doc(id).update({
        familyId:     null,
        isSibling:    false,
        siblingOrder: null,
        updatedAt:    nowISO(),
      }).catch(() => {}),
    ),
  );

  // Uploaded files first, so none is left behind with no entry pointing at it.
  const docs = await col().doc(family.familyId).collection("documents").get();
  for (const d of docs.docs) {
    if (d.data().path) await store.remove(d.data().path);
  }
  for (const sub of ["documents", "notes", "timeline"]) {
    const snap = await col().doc(family.familyId).collection(sub).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
  await col().doc(family.familyId).delete();
  return true;
}

// ── Search ─────────────────────────────────────────────────────────

async function search(query, { schoolId = SCHOOL_ID } = {}) {
  if (!query) return getAll({ schoolId });

  const q   = query.toLowerCase().trim();
  const all = await getAll({ schoolId });

  return all.filter(f =>
    f.guardian1Name.toLowerCase().includes(q)     ||
    f.guardian2Name.toLowerCase().includes(q)     ||
    f.primaryContact.includes(q)                  ||
    f.alternateContact.includes(q)                ||
    f.email.toLowerCase().includes(q)             ||
    f.familyCode.toLowerCase().includes(q),
  );
}

// ── Notes ──────────────────────────────────────────────────────────

async function getNotes(familyId) {
  const snap = await col().doc(familyId).collection("notes")
    .orderBy("createdAt", "desc").get();
  return snap.docs.map(d => ({ noteId: d.id, ...d.data() }));
}

async function addNote(familyId, { content, authorName, authorId } = {}) {
  if (!content?.trim()) throw new Error("Note content is required.");
  const ref  = col().doc(familyId).collection("notes").doc();
  const note = {
    noteId:     ref.id,
    content:    content.trim(),
    authorName: authorName || "Staff",
    authorId:   authorId   || "system",
    createdAt:  nowISO(),
  };
  await ref.set(note);
  await _logEvent(familyId, {
    type:        "NOTE_ADDED",
    description: `Note added by ${authorName || "Staff"}`,
    actorUserId: authorId,
    metadata:    { noteId: ref.id, preview: content.slice(0, 80) },
  });
  return { success: true, note };
}

async function deleteNote(familyId, noteId) {
  await col().doc(familyId).collection("notes").doc(noteId).delete();
  return { success: true };
}

// ── Documents ──────────────────────────────────────────────────────
//
// families/{id}/documents/{docId}: an uploaded file lives in privateFileStore
// (path) and is only ever served through the API after the family's tenant
// check. Entries from before uploads existed carry a pasted url instead and
// are still listed, as links.

const DOC_TYPES      = ["Address Proof", "ID Proof", "Agreement", "Fee Receipt", "Medical", "Photo", "Other"];
const DOC_MAX_BYTES  = 10 * 1024 * 1024;
const DOC_MAX_FAMILY = 30;

const toPublicDoc = (id, d) => ({
  docId:          id,
  name:           d.name || d.fileName || "Document",
  type:           d.type || "Other",
  url:            d.path ? "" : (d.url || ""),
  hasFile:        Boolean(d.path),
  contentType:    d.contentType || "",
  size:           Number(d.size) || 0,
  uploadedByName: d.uploadedByName || "",
  createdAt:      d.createdAt || "",
});

async function getDocuments(familyId) {
  const snap = await col().doc(familyId).collection("documents")
    .orderBy("createdAt", "desc").get();
  return snap.docs.map(d => toPublicDoc(d.id, d.data()));
}

async function addDocument(familyId, { type, fileName, buffer, uploadedBy, uploadedByName } = {}) {
  const kind = DOC_TYPES.includes(type) ? type : null;
  if (!kind) throw new FamilyError("Choose what kind of document this is.");
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new FamilyError("The file is empty.");
  if (buffer.length > DOC_MAX_BYTES) throw new FamilyError("The file is too large. The limit is 10 MB.", 413);
  const sniffed = sniff(buffer);
  if (!sniffed) throw new FamilyError("This kind of file can't be saved. Use a PDF, Word file or a JPG, PNG or WebP photo.", 415);
  const existing = await col().doc(familyId).collection("documents").get();
  if (existing.size >= DOC_MAX_FAMILY) {
    throw new FamilyError(`This family already has ${DOC_MAX_FAMILY} documents. Remove some first.`, 409);
  }

  const id  = randomUUID();
  const name = cleanName(fileName, kind, sniffed.ext);
  const doc = {
    docId:          id,
    name,
    type:           kind,
    contentType:    sniffed.contentType,
    size:           buffer.length,
    path:           `family-documents/${familyId}/${id}.${sniffed.ext}`,
    uploadedBy:     uploadedBy     || "system",
    uploadedByName: uploadedByName || "Staff",
    createdAt:      nowISO(),
  };
  await store.save(doc.path, buffer, sniffed.contentType);
  try {
    await col().doc(familyId).collection("documents").doc(id).set(doc);
  } catch (e) {
    await store.remove(doc.path).catch(() => {});   // never leave a file nobody can see
    throw e;
  }
  await _logEvent(familyId, {
    type:        "DOCUMENT_ADDED",
    description: `Document "${name}" added by ${uploadedByName || "Staff"}`,
    actorUserId: uploadedBy,
    metadata:    { docId: id, docName: name, docType: kind },
  });
  return { success: true, document: toPublicDoc(id, doc) };
}

async function _findDocument(familyId, docId) {
  const snap = await col().doc(familyId).collection("documents").doc(docId).get();
  if (!snap.exists) throw new FamilyError("Document not found.", 404);
  return snap.data();
}

async function openDocument(familyId, docId) {
  const d = await _findDocument(familyId, docId);
  if (!d.path) throw new FamilyError("This document is a link, not a stored file.", 404);
  return { fileName: d.name, contentType: d.contentType, buffer: await store.read(d.path) };
}

/** File first: if that fails the entry stays, so it can be tried again. */
async function deleteDocument(familyId, docId) {
  const d = await _findDocument(familyId, docId);
  if (d.path) await store.remove(d.path);
  await col().doc(familyId).collection("documents").doc(docId).delete();
  return { success: true };
}

// ── Timeline ───────────────────────────────────────────────────────

async function getTimeline(familyId) {
  const snap = await col().doc(familyId).collection("timeline")
    .orderBy("createdAt", "desc").limit(50).get();
  return snap.docs.map(d => ({ eventId: d.id, ...d.data() }));
}


// ── Sibling discount rules ─────────────────────────────────────────

async function getDiscountRules(schoolId = SCHOOL_ID) {
  const snap = await db.collection("_settings").doc(`siblingDiscounts_${schoolId}`).get();
  if (!snap.exists) {
    return {
      schoolId,
      rules: [
        { siblingOrder: 2, discountPercent: 10, label: "2nd Child" },
        { siblingOrder: 3, discountPercent: 15, label: "3rd Child" },
        { siblingOrder: 4, discountPercent: 20, label: "4th Child+" },
      ],
    };
  }
  const d = snap.data();
  return { rules: d.rules || [], schoolId, updatedAt: d.updatedAt || "", updatedBy: d.updatedBy || "" };
}

async function updateDiscountRules(rules, { schoolId = SCHOOL_ID, actorUserId = "system" } = {}) {
  const normalized = (rules || []).map(r => ({
    siblingOrder:    parseInt(r.siblingOrder, 10),
    discountPercent: parseFloat(r.discountPercent),
    label:           r.label || `${r.siblingOrder}${r.siblingOrder === 2 ? "nd" : r.siblingOrder === 3 ? "rd" : "th"} Child`,
  }));
  await db.collection("_settings").doc(`siblingDiscounts_${schoolId}`).set({
    rules:      normalized,
    schoolId,
    updatedAt:  nowISO(),
    updatedBy:  actorUserId,
  });
  return { success: true };
}

module.exports = {
  // Core CRUD
  getAll, getOne, getByStudentId, count, isoDob,
  create, update, remove,
  addStudent, removeStudent,
  search,
  // V2
  getNotes, addNote, deleteNote,
  getDocuments, addDocument, openDocument, deleteDocument,
  DOC_TYPES, DOC_MAX_BYTES, FamilyError,
  getTimeline,
  getDiscountRules, updateDiscountRules,
};
