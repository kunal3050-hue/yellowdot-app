/**
 * studentDocumentService.js — a child's papers (birth certificate, proofs …)
 * ─────────────────────────────────────────────────────────────────────
 * The file lives in privateFileStore; what it is lives in
 *   studentDocuments/{id}
 *     schoolId, studentId, type, fileName, contentType, size,
 *     sharedWithParents, uploadedBy, uploadedByName, fromParent, createdAt, path
 * firestore.rules has no rule for the collection, so browsers are refused: API
 * only. Every function takes schoolId AND studentId and matches both, so an id
 * from another child or school finds nothing.
 *
 * Callers must have checked access first (see routes/studentDocumentRoutes.js).
 */
const { randomUUID } = require("crypto");
const { db }  = require("../firebaseAdmin");
const store   = require("./privateFileStore");

const TYPES = [
  "Birth Certificate", "Address Proof", "Vaccination Card", "Aadhaar Card",
  "Passport Photo", "Medical Record", "Transfer Certificate", "Other",
];
/** Reported as missing until there is one. The three the admission form asks for. */
const EXPECTED = ["Birth Certificate", "Address Proof", "Vaccination Card"];

const MAX_BYTES     = 10 * 1024 * 1024;
const MAX_PER_CHILD = 50;

const col = () => db.collection("studentDocuments");

class DocumentError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/**
 * What the file really is, from its first bytes. The browser's word for it is
 * never trusted: the answer decides how the file is later served.
 */
function sniff(buf) {
  const starts = (...bytes) => bytes.every((b, i) => buf[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46))       return { contentType: "application/pdf", ext: "pdf" };
  if (starts(0xff, 0xd8, 0xff))             return { contentType: "image/jpeg", ext: "jpg" };
  if (starts(0x89, 0x50, 0x4e, 0x47))       return { contentType: "image/png",  ext: "png" };
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP")
    return { contentType: "image/webp", ext: "webp" };
  if (starts(0xd0, 0xcf, 0x11, 0xe0))       return { contentType: "application/msword", ext: "doc" };
  if (starts(0x50, 0x4b, 0x03, 0x04) && buf.includes("word/"))
    return { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  return null;
}

/** Safe to show and to use as a download name, with the ending the content calls for. */
function cleanName(name, type, ext) {
  const base = String(name || "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩<>:"/\\|?*]/g, " ")
    .replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/\s+/g, " ").trim().slice(0, 100);
  return `${base || type}.${ext}`;
}

const toPublic = (id, d) => ({
  id, type: d.type, fileName: d.fileName, contentType: d.contentType, size: d.size,
  sharedWithParents: d.sharedWithParents === true, fromParent: d.fromParent === true,
  uploadedByName: d.uploadedByName || "", createdAt: d.createdAt,
});

async function docsOf({ schoolId, studentId }) {
  const snap = await col().where("schoolId", "==", schoolId).where("studentId", "==", studentId).get();
  return snap.docs.map(d => ({ id: d.id, data: d.data() }));
}

/** Newest first. `parentView` leaves out what the school has not shared. */
async function list({ schoolId, studentId, parentView = false }) {
  const all = (await docsOf({ schoolId, studentId }))
    .map(d => toPublic(d.id, d.data))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const have = new Set(all.map(d => d.type));
  return {
    documents: parentView ? all.filter(d => d.sharedWithParents) : all,
    missing:   EXPECTED.filter(t => !have.has(t)),
    types:     TYPES,
  };
}

async function find({ schoolId, studentId, id, parentView = false }) {
  const snap = await col().doc(id).get();
  const d = snap.exists ? snap.data() : null;
  const visible = d && d.schoolId === schoolId && d.studentId === studentId && (!parentView || d.sharedWithParents === true);
  if (!visible) throw new DocumentError("Document not found.", 404);
  return d;
}

async function add({ schoolId, studentId, type, fileName, buffer, sharedWithParents = false, fromParent = false, actor = {} }) {
  if (!TYPES.includes(type)) throw new DocumentError("Choose what kind of document this is.");
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new DocumentError("The file is empty.");
  if (buffer.length > MAX_BYTES) throw new DocumentError("The file is too large. The limit is 10 MB.", 413);
  const kind = sniff(buffer);
  if (!kind) throw new DocumentError("This kind of file can't be saved. Use a PDF, Word file or a JPG, PNG or WebP photo.", 415);
  if ((await docsOf({ schoolId, studentId })).length >= MAX_PER_CHILD) {
    throw new DocumentError(`This child already has ${MAX_PER_CHILD} documents. Remove some first.`, 409);
  }

  const id  = randomUUID();
  const doc = {
    schoolId, studentId, type,
    fileName:    cleanName(fileName, type, kind.ext),
    contentType: kind.contentType,
    size:        buffer.length,
    path:        `student-documents/${schoolId}/${studentId}/${id}.${kind.ext}`,
    sharedWithParents: sharedWithParents === true,
    fromParent:        fromParent === true,
    uploadedBy:     actor.accountId || actor.userId || "",
    uploadedByName: actor.name || actor.email || "",
    createdAt:      new Date().toISOString(),
  };
  await store.save(doc.path, buffer, kind.contentType);
  try {
    await col().doc(id).set(doc);
  } catch (e) {
    await store.remove(doc.path).catch(() => {});   // never leave a file nobody can see
    throw e;
  }
  return toPublic(id, doc);
}

async function open(ref) {
  const d = await find(ref);
  return { fileName: d.fileName, contentType: d.contentType, buffer: await store.read(d.path) };
}

async function setShared({ shared, ...ref }) {
  const d = await find(ref);
  await col().doc(ref.id).update({ sharedWithParents: shared });
  return toPublic(ref.id, { ...d, sharedWithParents: shared });
}

/** File first: if that fails the entry stays, so it can be tried again. */
async function remove(ref) {
  const d = await find(ref);
  await store.remove(d.path);
  await col().doc(ref.id).delete();
}

/** When the child's record is deleted, their papers go with it. */
async function removeAllFor({ schoolId, studentId }) {
  for (const { id, data } of await docsOf({ schoolId, studentId })) {
    await store.remove(data.path);
    await col().doc(id).delete();
  }
}

// sniff and cleanName are shared with family documents (familyService.js).
module.exports = { TYPES, EXPECTED, MAX_BYTES, DocumentError, list, add, open, setShared, remove, removeAllFor, sniff, cleanName };
