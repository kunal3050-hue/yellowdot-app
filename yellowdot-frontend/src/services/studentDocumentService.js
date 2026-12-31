/**
 * studentDocumentService.js — a child's documents (staff and parent app)
 *
 * Files are private: there is no link to one, so opening a document means
 * fetching it through the API with the signed-in person's own access.
 */
import { api } from "./authService";

export const ACCEPT    = "image/*,.pdf,.doc,.docx";
export const MAX_BYTES = 10 * 1024 * 1024;

const LONG_SIDE = 2400;             // still sharp enough to read and print
const SMALL     = 1.5 * 1024 * 1024;

/** A phone photo of a paper is often over 10 MB; make it lighter, never crop it. */
export async function lighten(file) {
  if (!file.type.startsWith("image/") || file.size <= SMALL) return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, LONG_SIDE / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width  = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";         // a transparent PNG would turn black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;                    // a format this browser can't read: the server answers for it
  }
}

/** What went wrong, in words for the person. */
export const reason = (e, fallback) => e?.response?.data?.error || e?.userMessage || fallback;

function client(base) {
  const path = (studentId, id) =>
    `${base}/${encodeURIComponent(studentId)}/documents${id ? `/${encodeURIComponent(id)}` : ""}`;
  return {
    list: studentId => api.get(path(studentId)).then(r => r.data),

    async upload(studentId, file, type, name = file.name) {
      const body = await lighten(file);
      if (body.size > MAX_BYTES) {
        throw Object.assign(new Error("too large"), { userMessage: "The file is too large. The limit is 10 MB." });
      }
      const { data } = await api.post(path(studentId), body, {
        timeout: 120_000,
        headers: {
          "Content-Type":    "application/octet-stream",
          "X-Document-Type": encodeURIComponent(type),
          "X-File-Name":     encodeURIComponent(name || ""),
        },
      });
      return data.document;
    },

    file:      (studentId, id) => api.get(`${path(studentId, id)}/file`, { responseType: "blob", timeout: 120_000 }).then(r => r.data),
    setShared: (studentId, id, sharedWithParents) => api.patch(path(studentId, id), { sharedWithParents }).then(r => r.data.document),
    remove:    (studentId, id) => api.delete(path(studentId, id)),
  };
}

export const staffDocuments  = client("/api/students");
export const parentDocuments = client("/api/parent/child");

export function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function fileSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const onDate = iso => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
