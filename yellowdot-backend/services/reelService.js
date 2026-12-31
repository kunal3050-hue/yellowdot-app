/**
 * reelService.js — Reel Maker (owners/admins)
 * ─────────────────────────────────────────────────────────────────────
 * An owner picks photos and videos, writes a title and a short description,
 * chooses a look and music, and the BROWSER turns them into a 9:16 video
 * (canvas + MediaRecorder). This service only keeps the finished reels: a
 * library the school can watch again and download for Instagram or WhatsApp.
 * The source photos and videos never leave the owner's computer.
 *
 * A reel is saved in three calls, so a dropped connection never leaves a
 * half-written file that looks finished:
 *   create()       → { status: "uploading" }      the details
 *   attachVideo()  → { status: "ready" }          the rendered file
 *   attachPoster()                                a still for the library card
 * The library lists ready reels only.
 *
 * Files live in privateFileStore under reels/{schoolId}/: no browser can read
 * them directly; every read goes through a route that has checked the caller.
 *
 * Collection: reels { schoolId, title, description, template, musicName,
 *   durationSec, itemCount, width, height, status, video{path,contentType,size},
 *   poster{path,contentType,size}, createdBy, createdByName, createdAt, updatedAt }
 */

const { db } = require("../firebaseAdmin");
const store = require("./privateFileStore");
const settingsSvc = require("./settingsService");
const { directImageUrl } = require("../utils/directImageUrl");

const COLLECTION = "reels";
const col = () => db.collection(COLLECTION);

const TEMPLATES = ["playful", "elegant", "festive", "minimal", "diwali", "christmas", "admissions", "graduation"];
const MAX_VIDEO_BYTES  = 120 * 1024 * 1024;   // 90 s at 1080×1920 is ~60 MB at the bitrate the page asks for
const MAX_POSTER_BYTES = 3 * 1024 * 1024;
const MAX_LOGO_BYTES   = 3 * 1024 * 1024;
const MAX_DURATION_SEC = 90;
const MAX_ITEMS        = 30;
const TITLE_MAX        = 80;
const DESCRIPTION_MAX  = 300;

class ReelError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "ReelError";
    this.status = status;
    this.code = code;
  }
}
const invalid = msg => new ReelError(msg, 400, "INVALID");

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// The description keeps its line breaks: it is drawn on the reel line by line.
const para = (v, max) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ")
  .replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
const nowISO = () => new Date().toISOString();
const num = (v, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
};

function toReel(id, d) {
  return {
    id,
    title:         d.title || "",
    description:   d.description || "",
    template:      d.template || "playful",
    musicName:     d.musicName || "",
    durationSec:   d.durationSec || 0,
    itemCount:     d.itemCount || 0,
    width:         d.width || 1080,
    height:        d.height || 1920,
    status:        d.status || "uploading",
    video:         d.video ? { contentType: d.video.contentType, size: d.video.size } : null,
    hasPoster:     !!d.poster,
    createdBy:     d.createdBy || "",
    createdByName: d.createdByName || "",
    createdAt:     d.createdAt || "",
    updatedAt:     d.updatedAt || "",
  };
}

/** The reel, only if it belongs to this school; otherwise "not found". */
async function owned(schoolId, id) {
  if (typeof id !== "string" || !id || id.includes("/")) throw new ReelError("Reel not found.", 404, "NOT_FOUND");
  const snap = await col().doc(id).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw new ReelError("Reel not found.", 404, "NOT_FOUND");
  return snap;
}

function cleanDetails(input, { partial = false } = {}) {
  const out = {};
  if (!partial || input.title !== undefined) {
    out.title = text(input.title, TITLE_MAX);
    if (!out.title) throw invalid("Give the reel a title.");
  }
  if (!partial || input.description !== undefined) out.description = para(input.description, DESCRIPTION_MAX);
  return out;
}

async function create(schoolId, input = {}, { actor }) {
  const details = cleanDetails(input);
  const template = TEMPLATES.includes(input.template) ? input.template : null;
  if (!template) throw invalid(`Choose a look: ${TEMPLATES.join(", ")}.`);
  const itemCount = Math.round(num(input.itemCount, 0, 1000));
  if (itemCount < 1) throw invalid("Add at least one photo or video.");
  if (itemCount > MAX_ITEMS) throw invalid(`A reel can hold up to ${MAX_ITEMS} photos and videos.`);
  const durationSec = Math.round(num(input.durationSec, 0, 10_000) * 10) / 10;
  if (durationSec <= 0) throw invalid("The reel has no length.");
  if (durationSec > MAX_DURATION_SEC + 1) throw invalid(`A reel can be up to ${MAX_DURATION_SEC} seconds long.`);

  const doc = {
    schoolId,
    ...details,
    template,
    musicName:     text(input.musicName, 80),
    durationSec,
    itemCount,
    width:         Math.round(num(input.width, 360, 2160)) || 1080,
    height:        Math.round(num(input.height, 640, 3840)) || 1920,
    status:        "uploading",
    video:         null,
    poster:        null,
    createdBy:     actor.id,
    createdByName: actor.name || "",
    createdAt:     nowISO(),
    updatedAt:     nowISO(),
  };
  const ref = await col().add(doc);
  return toReel(ref.id, doc);
}

/** What the file really is, from its first bytes; the browser's word is never trusted. */
function sniffVideo(buf) {
  if (buf.length < 12) return null;
  if (buf.toString("latin1", 4, 8) === "ftyp") return { contentType: "video/mp4", ext: "mp4" };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { contentType: "video/webm", ext: "webm" };
  return null;
}

function sniffImage(buf) {
  const starts = (...bytes) => bytes.every((b, i) => buf[i] === b);
  if (starts(0xff, 0xd8, 0xff))       return { contentType: "image/jpeg", ext: "jpg" };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { contentType: "image/png", ext: "png" };
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP")
    return { contentType: "image/webp", ext: "webp" };
  if (buf.toString("latin1", 0, 4) === "GIF8") return { contentType: "image/gif", ext: "gif" };
  if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(buf.toString("utf8", 0, 300))) return { contentType: "image/svg+xml", ext: "svg" };
  return null;
}

async function attachVideo(schoolId, id, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw invalid("The reel file did not arrive.");
  if (buffer.length > MAX_VIDEO_BYTES) throw new ReelError("The reel file is too large.", 413, "TOO_LARGE");
  const kind = sniffVideo(buffer);
  if (!kind) throw invalid("The reel must be an MP4 or WebM video.");

  const snap = await owned(schoolId, id);
  const before = snap.data();
  const path = `reels/${schoolId}/${id}.${kind.ext}`;
  await store.save(path, buffer, kind.contentType);
  if (before.video?.path && before.video.path !== path) await store.remove(before.video.path).catch(() => {});

  const updates = { video: { path, contentType: kind.contentType, size: buffer.length }, status: "ready", updatedAt: nowISO() };
  await col().doc(id).update(updates);
  return toReel(id, { ...before, ...updates });
}

async function attachPoster(schoolId, id, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw invalid("The cover image did not arrive.");
  if (buffer.length > MAX_POSTER_BYTES) throw new ReelError("The cover image is too large.", 413, "TOO_LARGE");
  const kind = sniffImage(buffer);
  if (!kind || kind.ext === "svg" || kind.ext === "gif") throw invalid("The cover must be a JPG, PNG or WebP image.");

  const snap = await owned(schoolId, id);
  const before = snap.data();
  const path = `reels/${schoolId}/${id}-poster.${kind.ext}`;
  await store.save(path, buffer, kind.contentType);
  if (before.poster?.path && before.poster.path !== path) await store.remove(before.poster.path).catch(() => {});

  const updates = { poster: { path, contentType: kind.contentType, size: buffer.length }, updatedAt: nowISO() };
  await col().doc(id).update(updates);
  return toReel(id, { ...before, ...updates });
}

/** Ready reels, newest first. */
async function list(schoolId) {
  const snap = await col().where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(s => ({ id: s.id, d: s.data() }))
    .filter(({ d }) => d.status === "ready")
    .sort((a, b) => (b.d.createdAt || "").localeCompare(a.d.createdAt || ""))
    .map(({ id, d }) => toReel(id, d));
}

async function update(schoolId, id, input = {}) {
  const snap = await owned(schoolId, id);
  const updates = { ...cleanDetails(input, { partial: true }), updatedAt: nowISO() };
  await col().doc(id).update(updates);
  return toReel(id, { ...snap.data(), ...updates });
}

async function remove(schoolId, id) {
  const d = (await owned(schoolId, id)).data();
  for (const f of [d.video, d.poster]) if (f?.path) await store.remove(f.path);
  await col().doc(id).delete();
  return true;
}

async function openFile(schoolId, id, which) {
  const d = (await owned(schoolId, id)).data();
  const f = which === "poster" ? d.poster : d.video;
  if (!f?.path) throw new ReelError(which === "poster" ? "This reel has no cover." : "This reel has no video yet.", 404, "NO_FILE");
  const ext = f.path.split(".").pop();
  const base = (d.title || "reel").replace(/[^\p{L}\p{N} _-]+/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) || "reel";
  return { contentType: f.contentType, fileName: `${base}.${ext}`, buffer: await store.read(f.path) };
}

/** The school's name for the reel's closing card ("" when it has none). */
async function schoolName(schoolId) {
  try {
    const app = await settingsSvc.getAllSettings(schoolId);
    return text(app?.school?.name || app?.branding?.schoolName || app?.branding?.reportHeader || "", 80);
  } catch {
    return "";
  }
}

/**
 * The school's logo, fetched here so the page can draw it on the reel. A
 * canvas that draws an image from another site without CORS can no longer be
 * recorded, and the logo usually lives on such a site (Firebase Storage,
 * Drive). Returns null when the school has no logo or it cannot be read.
 */
async function logo(schoolId, { fetchImpl = fetch } = {}) {
  let url = "";
  try {
    const app = await settingsSvc.getAllSettings(schoolId);
    url = directImageUrl(String(app?.branding?.logoUrl || app?.school?.logoUrl || "").trim());
  } catch {
    return null;
  }
  if (!/^https:\/\//i.test(url)) return null;
  try {
    const host = new URL(url).hostname;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1\]?$)/i.test(host)) return null;
  } catch {
    return null;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, redirect: "follow" });
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_LOGO_BYTES) return null;
    const kind = sniffImage(buffer);
    return kind ? { buffer, contentType: kind.contentType } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  ReelError, TEMPLATES, MAX_VIDEO_BYTES, MAX_POSTER_BYTES, MAX_DURATION_SEC, MAX_ITEMS, TITLE_MAX, DESCRIPTION_MAX,
  create, attachVideo, attachPoster, list, update, remove, openFile, logo, schoolName,
  _sniffVideo: sniffVideo, _sniffImage: sniffImage,
};
