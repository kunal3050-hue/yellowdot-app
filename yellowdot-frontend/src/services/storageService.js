/**
 * storageService.js — Firebase Storage upload utilities
 */

import { ref, uploadBytes, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { storage } from "../firebase/firebase";

/**
 * Upload a single image file to Firebase Storage.
 * Returns the public download URL.
 */
export async function uploadIncidentPhoto(file) {
  const ext      = file.name.split(".").pop();
  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path     = `incidents/${uniqueId}.${ext}`;
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file);
  return getDownloadURL(snapshot.ref);
}

/**
 * Upload multiple photos and return array of download URLs.
 * Resolves in parallel.
 */
export async function uploadIncidentPhotos(files) {
  return Promise.all(Array.from(files).map(f => uploadIncidentPhoto(f)));
}

/**
 * Upload an artwork image to Firebase Storage.
 * Returns the public download URL.
 */
export async function uploadArtwork(file) {
  const ext      = file.name.split(".").pop();
  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path     = `journey/artwork/${uniqueId}.${ext}`;
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file);
  return getDownloadURL(snapshot.ref);
}

/**
 * Upload a journey media file (photo/video) to Firebase Storage.
 * Returns the public download URL.
 */
export async function uploadJourneyMedia(file) {
  const ext      = file.name.split(".").pop();
  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path     = `journey/media/${uniqueId}.${ext}`;
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file);
  return getDownloadURL(snapshot.ref);
}

// ── Child Journey photo/video uploads (several files, with progress) ─────────

export const JOURNEY_MAX_FILES     = 10;
export const JOURNEY_MAX_BYTES     = 50 * 1024 * 1024;   // storage.rules isMediaUpload
export const JOURNEY_VIDEO_SECONDS = 60;
const PHOTO_MAX_EDGE = 1920;

function journeyPath(ext) {
  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `journey/media/${uniqueId}.${ext}`;
}

/** Upload a Blob under journey/media/, reporting 0–1 progress. */
export function uploadJourneyBlob(blob, ext, onProgress) {
  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(ref(storage, journeyPath(ext)), blob, { contentType: blob.type });
    task.on("state_changed",
      snap => onProgress?.(snap.totalBytes ? snap.bytesTransferred / snap.totalBytes : 0),
      reject,
      () => getDownloadURL(task.snapshot.ref).then(resolve, reject));
  });
}

function canvasToJpeg(canvas, quality = 0.85) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error("encode failed"))), "image/jpeg", quality));
}

/** A phone photo is often 4–8 MB; parents see it at screen size. Shrink the
 *  longest edge to 1920 px as JPEG. Anything the browser cannot decode (or a
 *  GIF, which would lose its animation) is uploaded as it is. */
export async function shrinkPhoto(file) {
  if (file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) { bmp.close?.(); return file; }
    const canvas = document.createElement("canvas");
    canvas.width  = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const out = await canvasToJpeg(canvas);
    return out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

/** Read a video's length and grab a poster frame (JPEG) from about 1 s in.
 *  The poster is null when the browser cannot decode the video. */
export function inspectVideo(file) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    let settled = false;
    const done = (res) => { if (settled) return; settled = true; URL.revokeObjectURL(url); resolve(res); };
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = () => {
      const duration = Number.isFinite(v.duration) ? v.duration : 0;
      v.currentTime = Math.min(1, duration / 2 || 0);
      v.onseeked = async () => {
        try {
          const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight || 1));
          const c = document.createElement("canvas");
          c.width = Math.round(v.videoWidth * scale);
          c.height = Math.round(v.videoHeight * scale);
          c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
          done({ duration, poster: c.width ? await canvasToJpeg(c, 0.8) : null });
        } catch {
          done({ duration, poster: null });
        }
      };
    };
    v.onerror = () => done({ duration: 0, poster: null });
    setTimeout(() => done({ duration: v.duration || 0, poster: null }), 8000);
    v.src = url;
  });
}
