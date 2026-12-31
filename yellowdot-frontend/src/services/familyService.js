/**
 * familyService.js — Front-end API client for Families (list, profile,
 * suggestions, fees, documents).
 *
 * Documents are private files: there is no link to one, so opening a document
 * means fetching it through the API with the signed-in person's own access.
 * Sibling-discount percentages are edited in Fee Adjustments only; the family
 * page reads them, with each child's position, from fees().
 */

import { api } from "./authService";

export const DOC_TYPES = ["Address Proof", "ID Proof", "Agreement", "Fee Receipt", "Medical", "Photo", "Other"];
export const DOC_ACCEPT = "image/*,.pdf,.doc,.docx";
export const DOC_MAX_BYTES = 10 * 1024 * 1024;

/** What went wrong, in words for the person. */
export const familyError = (e, fallback) => e?.response?.data?.error || e?.userMessage || fallback;

const enc = encodeURIComponent;
const fam = (familyId, rest = "") => `/api/families/${enc(familyId)}${rest}`;

const familyService = {
  // ── List & search ──────────────────────────────────────────────────
  getAll(params = {}) {
    return api.get("/api/families", { params }).then(r => r.data);
  },
  count() {
    return api.get("/api/families/count").then(r => r.data);
  },

  // ── Single family ──────────────────────────────────────────────────
  getOne(familyId) {
    return api.get(fam(familyId)).then(r => r.data);
  },
  getFamilyForStudent(studentId) {
    return api.get(`/api/students/${enc(studentId)}/family`).then(r => r.data);
  },
  create(data) {
    return api.post("/api/families", data).then(r => r.data);
  },
  update(familyId, data) {
    return api.put(fam(familyId), data).then(r => r.data);
  },
  remove(familyId) {
    return api.delete(fam(familyId)).then(r => r.data);
  },

  // ── Children ───────────────────────────────────────────────────────
  linkStudent(familyId, studentId) {
    return api.post(fam(familyId, `/students/${enc(studentId)}`)).then(r => r.data);
  },
  unlinkStudent(familyId, studentId) {
    return api.delete(fam(familyId, `/students/${enc(studentId)}`)).then(r => r.data);
  },

  /** { [familyId]: { outstanding, overdue } } — 403 NO_FEES_ACCESS for roles that cannot see fees. */
  dues() {
    return api.get("/api/families/dues").then(r => r.data.dues || {});
  },

  // ── Suggestions ────────────────────────────────────────────────────
  suggestions() {
    return api.get("/api/families/suggestions").then(r => r.data.suggestions || []);
  },
  applySuggestion(key) {
    return api.post("/api/families/suggestions/apply", { key }).then(r => r.data);
  },
  dismissSuggestion(key) {
    return api.post("/api/families/suggestions/dismiss", { key }).then(r => r.data);
  },

  // ── Fees (billing's collect tier only; 403 NO_FEES_ACCESS otherwise) ──
  fees(familyId) {
    return api.get(fam(familyId, "/fees")).then(r => r.data);
  },

  // ── Notes ──────────────────────────────────────────────────────────
  getNotes(familyId) {
    return api.get(fam(familyId, "/notes")).then(r => r.data);
  },
  addNote(familyId, content) {
    return api.post(fam(familyId, "/notes"), { content }).then(r => r.data);
  },
  deleteNote(familyId, noteId) {
    return api.delete(fam(familyId, `/notes/${enc(noteId)}`)).then(r => r.data);
  },

  // ── Documents ──────────────────────────────────────────────────────
  getDocuments(familyId) {
    return api.get(fam(familyId, "/documents")).then(r => r.data);
  },
  async uploadDocument(familyId, file, type) {
    if (file.size > DOC_MAX_BYTES) {
      throw Object.assign(new Error("too large"), { userMessage: "The file is too large. The limit is 10 MB." });
    }
    const { data } = await api.post(fam(familyId, "/documents"), file, {
      timeout: 120_000,
      headers: {
        "Content-Type":    "application/octet-stream",
        "X-Document-Type": enc(type),
        "X-File-Name":     enc(file.name || ""),
      },
    });
    return data.document;
  },
  documentFile(familyId, docId) {
    return api.get(fam(familyId, `/documents/${enc(docId)}/file`), { responseType: "blob", timeout: 120_000 }).then(r => r.data);
  },
  deleteDocument(familyId, docId) {
    return api.delete(fam(familyId, `/documents/${enc(docId)}`)).then(r => r.data);
  },

  // ── Timeline ───────────────────────────────────────────────────────
  getTimeline(familyId) {
    return api.get(fam(familyId, "/timeline")).then(r => r.data);
  },
};

export default familyService;
