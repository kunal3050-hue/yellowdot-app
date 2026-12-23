/**
 * reelService.js — Reel Maker API client (owners/admins)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 * Reel files are private: every read goes through the API, never a link.
 */
import { api } from "./authService";

const BASE = "/api/reels";

const reelService = {
  /** { reels, can: { create, edit, delete }, limits } */
  list: () => api.get(BASE).then(r => r.data),

  /** The school logo as a Blob, or null when there is none. */
  async logo() {
    try {
      const res = await api.get(`${BASE}/logo`, { responseType: "blob", timeout: 15_000 });
      return res.status === 200 && res.data?.size ? res.data : null;
    } catch {
      return null;
    }
  },

  /**
   * Save a finished reel: details first, then the file, then the cover.
   * onProgress(0–1) follows the video upload, which is most of the bytes.
   */
  async save(details, video, poster, onProgress) {
    const { reel } = (await api.post(BASE, details)).data;
    await api.put(`${BASE}/${reel.id}/video`, video, {
      headers: { "Content-Type": video.type || "application/octet-stream" },
      timeout: 10 * 60_000,
      onUploadProgress: e => onProgress?.(e.total ? e.loaded / e.total : 0),
    });
    if (poster) {
      await api.put(`${BASE}/${reel.id}/poster`, poster, {
        headers: { "Content-Type": poster.type || "image/jpeg" }, timeout: 60_000,
      }).catch(() => {});   // a reel without a cover still plays
    }
    return reel.id;
  },

  /** The reel file as a Blob. */
  video: id => api.get(`${BASE}/${id}/video`, { responseType: "blob", timeout: 10 * 60_000 }).then(r => r.data),
  poster: id => api.get(`${BASE}/${id}/poster`, { responseType: "blob", timeout: 30_000 }).then(r => r.data),

  update: (id, data) => api.patch(`${BASE}/${id}`, data).then(r => r.data.reel),
  remove: id => api.delete(`${BASE}/${id}`).then(r => r.data),
};

/** Hand a Blob to the browser as a download. */
export function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** A file name from a reel title, with the extension the format needs. */
export function reelFileName(title, type) {
  const base = String(title || "reel").replace(/[^\p{L}\p{N} _-]+/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) || "reel";
  return `${base}.${/mp4/.test(type || "") ? "mp4" : "webm"}`;
}

export default reelService;
