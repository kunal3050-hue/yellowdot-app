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

/** A finished reel as a File, for the phone's share sheet. */
function asFile(blob, title, type) {
  return new File([blob], reelFileName(title, type), { type: (type || blob.type || "video/mp4").split(";")[0] });
}

/** True when this device can hand a video file to WhatsApp, Instagram and the like. */
export function canShareReel(blob, title, type) {
  try {
    return !!(blob && navigator.canShare && navigator.share && navigator.canShare({ files: [asFile(blob, title, type)] }));
  } catch {
    return false;
  }
}

/**
 * Open the share sheet with the reel. Resolves true when shared, false when
 * the person closed the sheet.
 */
export async function shareReel(blob, title, text, type) {
  try {
    await navigator.share({ files: [asFile(blob, title, type)], title: title || "Our reel", text: text || "" });
    return true;
  } catch (e) {
    if (e?.name === "AbortError") return false;
    throw e;
  }
}

/** Ready-made reel ideas from Child Journey photos the parents agreed to share. */
export const suggestions = () => api.get(`${BASE}/suggestions`).then(r => r.data);

/** One Child Journey photo or video as a File the reel can use. */
export async function suggestionFile(item, n) {
  const blob = await api.get(`${BASE}/media`, { params: { url: item.mediaUrl }, responseType: "blob", timeout: 2 * 60_000 }).then(r => r.data);
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm" }[blob.type] || (item.kind === "video" ? "mp4" : "jpg");
  return new File([blob], `journey-${String(n + 1).padStart(2, "0")}.${ext}`, { type: blob.type });
}

export default reelService;
