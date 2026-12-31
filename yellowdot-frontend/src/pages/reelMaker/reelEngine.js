/**
 * reelEngine.js — turns photos and videos into a 9:16 reel, in the browser
 * ─────────────────────────────────────────────────────────────────────
 * Draws the reel frame by frame on a <canvas> and, when asked, records the
 * canvas and the soundtrack with MediaRecorder. The same code plays the
 * preview, so what the owner previews is what they get.
 *
 * Time comes from the AudioContext clock. When the tab is hidden the browser
 * stops drawing, so the engine pauses everything — recorder, audio clock,
 * video clips — and carries on when the tab is back: a reel is never
 * recorded with frozen frames.
 *
 * Nothing is uploaded from here. Source files are read locally; the caller
 * saves the finished Blob.
 */
import { templateById, INTRO_SEC, OUTRO_SEC, OUTRO_ADMISSIONS_SEC, CLIP_MAX_SEC, CLIP_MIN_SEC } from "./templates";
import { applyFilter, drawCaption, drawSticker, emptyEdit } from "./effects";

// ── Support ─────────────────────────────────────────────────────────────────

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1.4d0028,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

/** The best format this browser can record, or "" when it cannot record at all. */
export function recordingMime() {
  if (typeof window === "undefined" || !window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return "";
  return MIME_CANDIDATES.find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || "";
}

/** True when this browser can open the camera and record it. */
export const cameraAvailable = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== "undefined";

// ── Loading media ───────────────────────────────────────────────────────────

const PHOTO_MAX_EDGE = 1920;
const FPS = 30;

function coverRect(sw, sh, dw, dh) {
  const s = Math.max(dw / sw, dh / sh);
  return { w: sw * s, h: sh * s, x: (dw - sw * s) / 2, y: (dh - sh * s) / 2 };
}

/** A small, soft copy of an image, drawn large behind landscape photos. */
function makeBackdrop(src, sw, sh) {
  const c = document.createElement("canvas");
  c.width = 54;
  c.height = 96;
  const ctx = c.getContext("2d");
  const r = coverRect(sw, sh, c.width, c.height);
  try { ctx.filter = "blur(3px)"; } catch { /* older Safari: the tiny size alone softens it */ }
  ctx.drawImage(src, r.x, r.y, r.w, r.h);
  return c;
}

let seq = 0;

/**
 * Read one picked file. Resolves to an item for the reel, or rejects with a
 * message an owner can act on.
 */
export async function loadMedia(file, { duration: knownDuration, edit } = {}) {
  const id = `m${Date.now().toString(36)}${(seq++).toString(36)}`;
  const url = URL.createObjectURL(file);
  const isVideo = file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|3gp)$/i.test(file.name);

  if (!isVideo) {
    let bmp;
    try {
      bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(`${file.name}: this browser cannot open that photo. Use JPG or PNG (iPhone HEIC photos can be shared as JPG).`);
    }
    const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(bmp.width, bmp.height));
    if (scale < 1) {
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close?.();
      bmp = await createImageBitmap(c);
    }
    return { id, kind: "photo", name: file.name, url, bitmap: bmp, width: bmp.width, height: bmp.height, backdrop: makeBackdrop(bmp, bmp.width, bmp.height), edit: { ...emptyEdit(), ...edit } };
  }

  const meta = await new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "auto";
    v.muted = true;
    v.playsInline = true;
    let done = false;
    const fail = () => { if (!done) { done = true; reject(new Error(`${file.name}: this browser cannot play that video. Try an MP4 recorded on a phone.`)); } };
    v.onerror = fail;
    let probing = false;
    v.onloadedmetadata = () => {
      if (!v.videoWidth) return fail();
      if (!Number.isFinite(v.duration)) {
        // A WebM straight from MediaRecorder does not know its length until
        // the browser has looked at its end.
        probing = true;
        v.currentTime = 1e7;
        return;
      }
      v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      if (done) return;
      if (probing) {
        probing = false;
        v.currentTime = Math.min(0.5, (Number.isFinite(v.duration) ? v.duration : 1) / 2);
        return;
      }
      done = true;
      const thumb = document.createElement("canvas");
      const s = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
      thumb.width = Math.round(v.videoWidth * s);
      thumb.height = Math.round(v.videoHeight * s);
      thumb.getContext("2d").drawImage(v, 0, 0, thumb.width, thumb.height);
      resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight, thumb, backdrop: makeBackdrop(v, v.videoWidth, v.videoHeight) });
      v.removeAttribute("src");
      v.load();
    };
    setTimeout(fail, 20_000);
    v.src = url;
  }).catch(e => { URL.revokeObjectURL(url); throw e; });

  return {
    id, kind: "video", name: file.name, url,
    duration: knownDuration || (Number.isFinite(meta.duration) ? meta.duration : CLIP_MAX_SEC),
    width: meta.width, height: meta.height,
    thumbUrl: meta.thumb.toDataURL("image/jpeg", 0.8),
    poster: meta.thumb, backdrop: meta.backdrop,
    edit: { ...emptyEdit(), ...edit },
  };
}

export function releaseMedia(item) {
  URL.revokeObjectURL(item.url);
  item.bitmap?.close?.();
}

// ── Timeline ────────────────────────────────────────────────────────────────

/** Where a video starts and stops playing, after trimming. */
export function clipRange(item) {
  const dur = item.duration || CLIP_MAX_SEC;
  const start = Math.max(0, Math.min(item.edit?.trimStart || 0, Math.max(0, dur - CLIP_MIN_SEC)));
  const wanted = item.edit?.trimEnd != null ? item.edit.trimEnd : dur;
  const end = Math.max(start + CLIP_MIN_SEC, Math.min(wanted, dur, start + CLIP_MAX_SEC));
  return { start, end };
}

export const clipSeconds = item => {
  if (item.kind !== "video") return null;
  const r = clipRange(item);
  return r.end - r.start;
};

export const outroSeconds = closing => (closing?.enabled ? OUTRO_ADMISSIONS_SEC : OUTRO_SEC);

/**
 * Segments in order: intro card, each photo/video, outro card. Neighbours
 * overlap by the look's transition time.
 */
export function buildTimeline(items, templateId, closing = null) {
  const tpl = templateById(templateId);
  const kind = item => (item?.edit?.transition && item.edit.transition !== "look" ? item.edit.transition : tpl.transition);
  const T = tpl.transitionSec;
  const segs = [];
  let end = INTRO_SEC;
  segs.push({ type: "intro", start: 0, end, transition: tpl.transition });
  items.forEach((item, index) => {
    const show = item.kind === "video" ? clipSeconds(item) : tpl.photoSec;
    const start = end - T;
    end = start + show + T;
    segs.push({ type: "item", item, index, start, end, transition: kind(item) });
  });
  const start = end - T;
  end = start + outroSeconds(closing);
  segs.push({ type: "outro", start, end, transition: tpl.transition });
  return { segments: segs, total: end, transition: T };
}

// ── Drawing helpers ─────────────────────────────────────────────────────────

const clamp01 = x => Math.max(0, Math.min(1, x));
const easeOut = x => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = x => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const easeBack = x => { x = clamp01(x); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

/** Repeatable pseudo-random numbers, so decorations look the same every run. */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Break text into lines that fit maxWidth; keeps the author's line breaks. */
function wrap(ctx, text, maxWidth) {
  const lines = [];
  for (const para of String(text || "").split("\n")) {
    if (!para.trim()) { lines.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (ctx.measureText(tryLine).width <= maxWidth) { line = tryLine; continue; }
      if (line) lines.push(line);
      // a single word wider than the line is cut by characters
      let w = word;
      while (ctx.measureText(w).width > maxWidth && w.length > 1) {
        let k = w.length - 1;
        while (k > 1 && ctx.measureText(w.slice(0, k)).width > maxWidth) k--;
        lines.push(w.slice(0, k));
        w = w.slice(k);
      }
      line = w;
    }
    if (line) lines.push(line);
  }
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines;
}

/** The largest font size (≤ max) at which the text fits in maxLines. */
function fitFont(ctx, text, family, weight, maxWidth, maxSize, minSize, maxLines) {
  for (let size = maxSize; size >= minSize; size -= 4) {
    ctx.font = `${weight} ${size}px ${family}`;
    const lines = wrap(ctx, text, maxWidth);
    if (lines.length <= maxLines) return { size, lines };
  }
  ctx.font = `${weight} ${minSize}px ${family}`;
  return { size: minSize, lines: wrap(ctx, text, maxWidth).slice(0, maxLines) };
}

function gradientBg(ctx, W, H, tpl, t) {
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, tpl.bg[0]);
  g.addColorStop(1, tpl.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (tpl.deco === "bubbles") {
    const r = rng(7);
    for (let i = 0; i < 14; i++) {
      const x = r() * W, base = r() * H, size = (0.03 + r() * 0.09) * W, speed = 30 + r() * 60;
      const y = ((base - t * speed) % (H + size * 2) + H + size * 2) % (H + size * 2) - size;
      ctx.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.16})`;
      ctx.beginPath();
      ctx.arc(x + Math.sin(t * 1.3 + i) * 14, y, size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function snow(ctx, W, H, t) {
  const r = rng(11);
  ctx.save();
  for (let i = 0; i < 60; i++) {
    const x0 = r() * W, y0 = r() * H, size = 3 + r() * 9, speed = 40 + r() * 90, sway = 10 + r() * 30;
    const y = (y0 + t * speed) % (H + 20) - 10;
    ctx.globalAlpha = 0.45 + r() * 0.5;
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(x0 + Math.sin(t * 1.2 + i) * sway, y, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function stars(ctx, W, H, t) {
  const r = rng(5);
  ctx.save();
  for (let i = 0; i < 40; i++) {
    const x = r() * W, y = r() * H, s = 2 + r() * 5, ph = r() * 6.28;
    ctx.globalAlpha = 0.25 + 0.75 * Math.max(0, Math.sin(t * 2 + ph));
    ctx.fillStyle = "#FFF3C4";
    ctx.beginPath();
    ctx.arc(x, y, s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** A row of small oil lamps along the bottom, their flames flickering. */
function diyas(ctx, W, H, t) {
  const n = 5;
  ctx.save();
  for (let i = 0; i < n; i++) {
    const cx = (W / n) * (i + 0.5), base = H - W * 0.09;
    const w = W * 0.12, h = W * 0.045;
    const glow = ctx.createRadialGradient(cx, base - h * 1.6, 0, cx, base - h * 1.6, W * 0.13);
    glow.addColorStop(0, "rgba(255,200,80,0.55)");
    glow.addColorStop(1, "rgba(255,200,80,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(cx - W * 0.13, base - h * 1.6 - W * 0.13, W * 0.26, W * 0.26);
    ctx.fillStyle = "#C2611F";
    ctx.beginPath();
    ctx.ellipse(cx, base, w / 2, h, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = "#E0873A";
    ctx.fillRect(cx - w / 2, base - 4, w, 8);
    const f = 1 + 0.12 * Math.sin(t * 9 + i * 1.7) + 0.06 * Math.sin(t * 23 + i);
    ctx.fillStyle = "#FFB300";
    ctx.beginPath();
    ctx.ellipse(cx, base - h * 1.3, w * 0.09, h * 1.1 * f, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFF3C4";
    ctx.beginPath();
    ctx.ellipse(cx, base - h * 1.1, w * 0.04, h * 0.55 * f, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Decorations that move over the background of the opening and closing cards. */
function cardDeco(ctx, W, H, tpl, t, confettiCount) {
  if (tpl.deco === "confetti") confetti(ctx, W, H, t, confettiCount);
  else if (tpl.deco === "snow") snow(ctx, W, H, t);
  else if (tpl.deco === "stars") stars(ctx, W, H, t);
  else if (tpl.deco === "diyas") { sparkles(ctx, W, H, t); diyas(ctx, W, H, t); }
}

function confetti(ctx, W, H, t, count, alpha = 1) {
  const r = rng(42);
  const colors = ["#FFD54F", "#FF4081", "#40C4FF", "#69F0AE", "#FFFFFF", "#FF9100"];
  ctx.save();
  ctx.globalAlpha *= alpha;
  for (let i = 0; i < count; i++) {
    const x0 = r() * W, y0 = r() * H, speed = 140 + r() * 220, sway = 20 + r() * 50, spin = 2 + r() * 5;
    const w = 10 + r() * 14, h = 6 + r() * 8, color = colors[Math.floor(r() * colors.length)];
    const y = (y0 + t * speed) % (H + 40) - 20;
    const x = x0 + Math.sin(t * 2 + i) * sway;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * spin + i);
    ctx.scale(1, Math.cos(t * spin * 1.3 + i));
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
  ctx.restore();
}

function sparkles(ctx, W, H, t) {
  const r = rng(99);
  ctx.save();
  for (let i = 0; i < 12; i++) {
    const x = r() * W, y = r() * H, phase = r() * Math.PI * 2, s = 10 + r() * 18;
    const a = Math.max(0, Math.sin(t * 3 + phase));
    if (a < 0.05) continue;
    ctx.globalAlpha = a * 0.85;
    ctx.fillStyle = "#FFF6C2";
    ctx.beginPath();
    ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.25, y - s * 0.25); ctx.lineTo(x + s, y);
    ctx.lineTo(x + s * 0.25, y + s * 0.25); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.25, y + s * 0.25);
    ctx.lineTo(x - s, y); ctx.lineTo(x - s * 0.25, y - s * 0.25);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawLogo(ctx, logo, W, H, corner) {
  if (!logo) return;
  const size = W * 0.12;
  const s = Math.min(size / logo.width, size / logo.height);
  const w = logo.width * s, h = logo.height * s;
  const pad = W * 0.045;
  const x = corner.includes("r") ? W - pad - w : pad;
  const y = corner.includes("b") ? H - pad - h : pad;
  ctx.save();
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  roundRect(ctx, x - 12, y - 12, w + 24, h + 24, 18);
  ctx.fill();
  ctx.drawImage(logo, x, y, w, h);
  ctx.restore();
}

// ── Slides ──────────────────────────────────────────────────────────────────

function drawMedia(ctx, W, H, tpl, seg, lt, source) {
  const { item, index } = seg;
  const sw = item.width, sh = item.height;
  const portrait = sw / sh <= 0.75;

  if (portrait) {
    // fill the screen and drift slowly (in on even slides, out on odd)
    const z = index % 2 === 0 ? 1.02 + 0.08 * lt : 1.1 - 0.08 * lt;
    const r = coverRect(sw, sh, W, H);
    const dx = (index % 3 - 1) * W * 0.02 * (lt - 0.5);
    ctx.save();
    ctx.translate(W / 2 + dx, H / 2);
    ctx.scale(z, z);
    ctx.drawImage(source, r.x - W / 2, r.y - H / 2, r.w, r.h);
    ctx.restore();
    return;
  }

  // landscape or square: a soft, dark copy fills the screen; the photo sits on it
  const b = coverRect(item.backdrop.width, item.backdrop.height, W, H);
  ctx.save();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(item.backdrop, b.x - 20, b.y - 20, b.w + 40, b.h + 40);
  ctx.fillStyle = tpl.captionStyle === "light" && (tpl.id === "minimal" || tpl.id === "elegant") ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.25)";
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  const maxW = W * (tpl.frame === "polaroid" ? 0.82 : 0.9);
  const maxH = H * 0.62;
  const s = Math.min(maxW / sw, maxH / sh) * (1 + 0.04 * lt);
  const w = sw * s, h = sh * s;
  ctx.save();
  ctx.translate(W / 2, H / 2 - H * 0.02);
  if (tpl.frame === "polaroid") ctx.rotate(((index % 2 ? 1 : -1) * 2.2 * Math.PI) / 180);

  if (tpl.frame === "polaroid") {
    const p = W * 0.03;
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(-w / 2 - p, -h / 2 - p, w + p * 2, h + p * 3.2);
    ctx.shadowColor = "transparent";
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
  } else if (tpl.frame === "rounded") {
    ctx.shadowColor = "rgba(0,0,0,0.4)";
    ctx.shadowBlur = 50;
    ctx.shadowOffsetY = 20;
    roundRect(ctx, -w / 2, -h / 2, w, h, 36);
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.clip();
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
  } else if (tpl.frame === "thin") {
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
    ctx.strokeStyle = tpl.accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(-w / 2 - 18, -h / 2 - 18, w + 36, h + 36);
  } else {
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

function drawIntro(ctx, W, H, tpl, lt, t, data) {
  const first = data.items[0];
  if (first?.backdrop && tpl.id !== "minimal") {
    const b = coverRect(first.backdrop.width, first.backdrop.height, W, H);
    ctx.drawImage(first.backdrop, b.x - 20, b.y - 20, b.w + 40, b.h + 40);
    ctx.save();
    ctx.globalAlpha = 0.82;
    gradientBg(ctx, W, H, tpl, t);
    ctx.restore();
  } else {
    gradientBg(ctx, W, H, tpl, t);
  }
  cardDeco(ctx, W, H, tpl, t, 70);
  if (tpl.deco === "frame") {
    ctx.strokeStyle = tpl.accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(W * 0.06, W * 0.06, W * 0.88, H - W * 0.12);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(W * 0.075, W * 0.075, W * 0.85, H - W * 0.15);
  }

  const maxW = W * 0.8;
  const align = tpl.id === "minimal" ? "left" : "center";
  const x = align === "left" ? W * 0.1 : W / 2;
  const title = fitFont(ctx, data.title, tpl.font, tpl.titleWeight, maxW, Math.round(W * 0.105), Math.round(W * 0.06), 4);
  const bodyFont = `${tpl.italicBody ? "italic " : ""}${tpl.bodyWeight} ${Math.round(W * 0.05)}px ${tpl.font}`;
  ctx.font = bodyFont;
  const body = wrap(ctx, data.description, maxW).slice(0, 7);
  const lineH = title.size * 1.12, bodyH = W * 0.05 * 1.4;
  const gap = body.length ? W * 0.06 : 0;
  const blockH = title.lines.length * lineH + gap + body.length * bodyH;
  let y = H / 2 - blockH / 2 + (data.logo ? W * 0.06 : 0);

  if (data.logo) {
    const a = easeOut(lt * 3);
    const size = W * 0.16;
    const s = Math.min(size / data.logo.width, size / data.logo.height);
    const lw = data.logo.width * s, lh = data.logo.height * s;
    ctx.save();
    ctx.globalAlpha = a;
    const lx = align === "left" ? W * 0.1 : W / 2 - lw / 2;
    const ly = y - lh - W * 0.07;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    roundRect(ctx, lx - 14, ly - 14, lw + 28, lh + 28, 22);
    ctx.fill();
    ctx.drawImage(data.logo, lx, ly, lw, lh);
    ctx.restore();
  }

  // title
  const tIn = clamp01(lt * 3.2);
  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  ctx.font = `${tpl.titleWeight} ${title.size}px ${tpl.font}`;
  ctx.fillStyle = tpl.text;
  ctx.shadowColor = tpl.shadow;
  ctx.shadowBlur = tpl.shadow === "rgba(0,0,0,0)" ? 0 : 18;
  ctx.shadowOffsetY = 6;
  if (tpl.transition === "pop") {
    const s = easeBack(tIn);
    ctx.translate(x, y + (title.lines.length * lineH) / 2);
    ctx.scale(s, s);
    ctx.translate(-x, -(y + (title.lines.length * lineH) / 2));
    ctx.globalAlpha = clamp01(tIn * 2);
  } else if (tpl.transition === "zoom") {
    const s = 1.25 - 0.25 * easeOut(tIn);
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.translate(-x, -y);
    ctx.globalAlpha = easeOut(tIn);
    if (tIn > 0.6) { ctx.shadowColor = "rgba(255,213,79,0.8)"; ctx.shadowBlur = 30; }
  } else if (tpl.transition === "wipe") {
    ctx.translate(-W * 0.08 * (1 - easeOut(tIn)), 0);
    ctx.globalAlpha = easeOut(tIn);
  } else {
    ctx.translate(0, W * 0.04 * (1 - easeOut(tIn)));
    ctx.globalAlpha = easeOut(tIn);
  }
  title.lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * lineH));
  ctx.restore();
  y += title.lines.length * lineH + gap;

  if (tpl.deco === "bar") {
    ctx.fillStyle = tpl.accent;
    ctx.fillRect(x, y - gap / 2 - 6, W * 0.22 * easeOut(clamp01(lt * 3 - 0.3)), 12);
  }

  // description
  if (body.length) {
    const bIn = easeOut(clamp01(lt * 3 - 0.55));
    ctx.save();
    ctx.globalAlpha = bIn;
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.font = bodyFont;
    ctx.fillStyle = tpl.sub;
    ctx.shadowColor = tpl.shadow;
    ctx.shadowBlur = tpl.shadow === "rgba(0,0,0,0)" ? 0 : 14;
    ctx.shadowOffsetY = 3;
    ctx.translate(0, W * 0.02 * (1 - bIn));
    body.forEach((ln, i) => ctx.fillText(ln, x, y + i * bodyH));
    ctx.restore();
  }
}

function drawOutro(ctx, W, H, tpl, lt, t, data) {
  gradientBg(ctx, W, H, tpl, t);
  cardDeco(ctx, W, H, tpl, t, 90);
  if (tpl.deco === "frame") {
    ctx.strokeStyle = tpl.accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(W * 0.06, W * 0.06, W * 0.88, H - W * 0.12);
  }
  const closing = data.closing?.enabled ? data.closing : null;
  const a = easeBack(clamp01(lt * 2.2));
  let y = closing ? H * 0.2 : H * 0.42;
  const logoSize = closing ? W * 0.22 : W * 0.34;
  if (data.logo) {
    const s = Math.min(logoSize / data.logo.width, logoSize / data.logo.height) * a;
    const lw = data.logo.width * s, lh = data.logo.height * s;
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.shadowColor = "rgba(0,0,0,0.18)";
    ctx.shadowBlur = 30;
    roundRect(ctx, W / 2 - lw / 2 - 24, y - lh / 2 - 24, lw + 48, lh + 48, 32);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.drawImage(data.logo, W / 2 - lw / 2, y - lh / 2, lw, lh);
    ctx.restore();
    y += logoSize / 2 + W * (closing ? 0.08 : 0.12);
  } else if (closing) {
    y = H * 0.2;
  }
  const name = data.schoolName || data.title;
  const fit = fitFont(ctx, name, tpl.font, tpl.titleWeight, W * 0.8, Math.round(W * (closing ? 0.065 : 0.075)), Math.round(W * 0.05), closing ? 2 : 3);
  ctx.save();
  ctx.globalAlpha = easeOut(clamp01(lt * 2.2 - 0.3));
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.font = `${tpl.titleWeight} ${fit.size}px ${tpl.font}`;
  ctx.fillStyle = tpl.text;
  ctx.shadowColor = tpl.shadow;
  ctx.shadowBlur = tpl.shadow === "rgba(0,0,0,0)" ? 0 : 14;
  fit.lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + i * fit.size * 1.15));
  y += fit.lines.length * fit.size * 1.15;
  if (!closing && data.schoolName && data.title) {
    ctx.font = `${tpl.italicBody ? "italic " : ""}${tpl.bodyWeight} ${Math.round(W * 0.04)}px ${tpl.font}`;
    ctx.fillStyle = tpl.sub;
    const sub = wrap(ctx, data.title, W * 0.8).slice(0, 2);
    const sy = y + W * 0.03;
    sub.forEach((ln, i) => ctx.fillText(ln, W / 2, sy + i * W * 0.055));
  }
  ctx.restore();

  if (closing) drawAdmissions(ctx, W, H, tpl, lt, y + W * 0.06, closing);

  if (data.madeWith) {
    ctx.save();
    ctx.globalAlpha = 0.75 * easeOut(clamp01(lt * 2 - 0.5));
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = `700 ${Math.round(W * 0.032)}px ${tpl.font}`;
    ctx.fillStyle = tpl.sub;
    ctx.fillText("Made with KUE BOXS Care", W / 2, H - W * 0.05);
    ctx.restore();
  }
}

/** Headline banner, phone number and QR code on the closing card. */
function drawAdmissions(ctx, W, H, tpl, lt, top, closing) {
  let y = top;
  const inAt = k => easeOut(clamp01(lt * 2.4 - k));
  // headline banner
  if (closing.headline) {
    const p = inAt(0.5);
    const fit = fitFont(ctx, closing.headline, tpl.font, 800, W * 0.74, Math.round(W * 0.062), Math.round(W * 0.045), 2);
    const lineH = fit.size * 1.18;
    const bh = fit.lines.length * lineH + W * 0.05;
    ctx.save();
    ctx.globalAlpha = p;
    ctx.translate(0, (1 - p) * W * 0.05);
    ctx.fillStyle = tpl.accent;
    ctx.shadowColor = "rgba(0,0,0,0.2)";
    ctx.shadowBlur = 20;
    roundRect(ctx, W * 0.09, y, W * 0.82, bh, W * 0.035);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = readableOn(tpl.accent);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `800 ${fit.size}px ${tpl.font}`;
    fit.lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + W * 0.025 + i * lineH));
    ctx.restore();
    y += bh + W * 0.05;
  }
  // phone
  if (closing.phone) {
    ctx.save();
    ctx.globalAlpha = inAt(0.8);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `800 ${Math.round(W * 0.06)}px ${tpl.font}`;
    ctx.fillStyle = tpl.text;
    ctx.shadowColor = tpl.shadow;
    ctx.shadowBlur = tpl.shadow === "rgba(0,0,0,0)" ? 0 : 10;
    ctx.fillText(`📞 ${closing.phone}`, W / 2, y);
    ctx.restore();
    y += W * 0.1;
  }
  // QR code on a white card
  if (closing.qr) {
    const room = H - W * 0.12 - y;
    const q = Math.min(W * 0.44, room - W * 0.12);
    if (q > W * 0.15) {
      const p = inAt(1.1);
      const pad = W * 0.03;
      ctx.save();
      ctx.globalAlpha = p;
      ctx.fillStyle = "#FFFFFF";
      ctx.shadowColor = "rgba(0,0,0,0.2)";
      ctx.shadowBlur = 24;
      roundRect(ctx, W / 2 - q / 2 - pad, y, q + pad * 2, q + pad * 2 + W * 0.06, W * 0.03);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(closing.qr, W / 2 - q / 2, y + pad, q, q);
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.font = `700 ${Math.round(W * 0.034)}px ${tpl.font}`;
      ctx.fillStyle = "#111111";
      ctx.fillText(closing.qrLabel || "Scan to enquire", W / 2, y + pad + q + W * 0.012);
      ctx.restore();
    }
  }
}

/** Black or white, whichever reads better on a colour like "#FFC800". */
function readableOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#111111";
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#111111" : "#FFFFFF";
}

// ── Player ──────────────────────────────────────────────────────────────────

/**
 * Plays (and optionally records) a reel on `canvas`.
 *
 *   const p = new ReelPlayer(canvas, { items, title, description, schoolName,
 *     logo, template, music /* AudioBuffer | null *\/, keepClipSound,
 *     onTime: (t, total) => …, onPause: hidden => … });
 *   const result = await p.run({ record: true });   // { blob, mimeType, poster } | null when stopped
 *   p.stop();
 */
export class ReelPlayer {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.opts = opts;
    this.tpl = templateById(opts.template);
    this.timeline = buildTimeline(opts.items, opts.template, opts.closing);
    this.stopped = false;
  }

  /** Draw one still frame (no sound); used for the idle preview. */
  drawStill(t) {
    this.renderFrame(t, null);
  }

  /** A moment when slide `index` is fully in, with its caption and sticker showing. */
  stillTimeFor(index) {
    const seg = this.timeline.segments.find(x => x.type === "item" && x.index === index);
    if (!seg) return INTRO_SEC - this.timeline.transition - 0.05;
    const T = this.timeline.transition;
    return Math.min(seg.end - T - 0.05, seg.start + T + 0.9);
  }

  renderFrame(t, videos) {
    const { ctx, canvas, tpl } = this;
    const W = canvas.width, H = canvas.height;
    const data = this.opts;
    const segs = this.timeline.segments.filter(s => t >= s.start && t < s.end);
    if (!segs.length) segs.push(this.timeline.segments[this.timeline.segments.length - 1]);

    ctx.save();
    ctx.fillStyle = tpl.bg[0];
    ctx.fillRect(0, 0, W, H);

    segs.forEach((seg, i) => {
      const lt = clamp01((t - seg.start) / (seg.end - seg.start));
      const incoming = segs.length > 1 && i === segs.length - 1;
      const p = incoming ? clamp01((t - seg.start) / this.timeline.transition) : 1;
      ctx.save();
      // the slide coming in decides how both slides move
      const kind = segs[segs.length - 1].transition;
      if (incoming) this.applyTransition(p, W, H, true, kind);
      else if (segs.length > 1) this.applyTransition(clamp01((t - segs[1].start) / this.timeline.transition), W, H, false, kind);

      if (seg.type === "intro") drawIntro(ctx, W, H, tpl, (t - seg.start) / INTRO_SEC, t, data);
      else if (seg.type === "outro") drawOutro(ctx, W, H, tpl, (t - seg.start) / outroSeconds(data.closing), t, data);
      else {
        const source = seg.item.kind === "video"
          ? (videos?.get(seg.item.id)?.readyState >= 2 ? videos.get(seg.item.id) : seg.item.poster)
          : seg.item.bitmap;
        const edit = seg.item.edit || {};
        const secIn = t - seg.start;
        drawMedia(ctx, W, H, tpl, seg, lt, source);
        applyFilter(ctx, edit.filter, W, H);
        if (tpl.deco === "confetti" || tpl.deco === "diyas") sparkles(ctx, W, H, t);
        if (tpl.deco === "snow") snow(ctx, W, H, t);
        if (tpl.deco === "stars") stars(ctx, W, H, t);
        drawSticker(ctx, W, H, edit.sticker, edit.stickerCorner || "tr", secIn);
        drawCaption(ctx, W, H, tpl, edit.caption, secIn);
        if (tpl.deco === "frame") {
          ctx.strokeStyle = "rgba(255,255,255,0.7)";
          ctx.lineWidth = 2;
          ctx.strokeRect(W * 0.04, W * 0.04, W * 0.92, H - W * 0.08);
        }
        drawLogo(ctx, data.logo, W, H, tpl.logoCorner);
      }
      ctx.restore();
    });
    if (segs.length > 1 && segs[1].transition === "wipe") {
      const x = W * (1 - easeInOut(clamp01((t - segs[1].start) / this.timeline.transition)));
      ctx.fillStyle = tpl.accent;
      ctx.fillRect(x - 9, 0, 18, H);
    }
    ctx.restore();
  }

  /** Set up the canvas transform/clip for a slide in a transition. */
  applyTransition(p, W, H, incoming, kind = this.tpl.transition) {
    const { ctx } = this;
    const e = easeInOut(p);
    switch (kind) {
      case "pop":
        if (incoming) {
          const s = 0.7 + 0.3 * easeBack(p);
          ctx.translate(W / 2, H / 2);
          ctx.rotate((-6 * (1 - easeOut(p)) * Math.PI) / 180);
          ctx.scale(s, s);
          ctx.translate(-W / 2, -H / 2);
          ctx.globalAlpha = clamp01(p * 2.5);
        }
        break;
      case "zoom":
        if (incoming) {
          const s = 1.18 - 0.18 * easeOut(p);
          ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
          ctx.globalAlpha = e;
        } else {
          const s = 1 + 0.25 * e;
          ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
        }
        break;
      case "slide":
        // the new slide pushes the old one off to the left
        ctx.translate(incoming ? W * (1 - e) : -W * 0.35 * e, 0);
        if (!incoming) ctx.globalAlpha = 1 - 0.4 * e;
        break;
      case "wipe":
        if (incoming) {
          const x = W * (1 - e);
          ctx.beginPath();
          ctx.rect(x, 0, W - x, H);
          ctx.clip();
        }
        break;
      default:
        if (incoming) ctx.globalAlpha = e;
    }
  }

  /**
   * Play the reel from the start. With record: true, resolves to
   * { blob, mimeType, poster }; resolves to null when stop() is called.
   */
  async run({ record = false } = {}) {
    const { opts, canvas } = this;
    const total = this.timeline.total;
    const mimeType = record ? recordingMime() : "";
    if (record && !mimeType) throw new Error("This browser cannot record video. Use the latest Chrome, Edge or Safari.");

    // Fresh <video> elements every run: an element can be wired into an
    // AudioContext only once in its life.
    const videos = new Map();
    await Promise.all(opts.items.filter(i => i.kind === "video").map(item => new Promise(resolve => {
      const v = document.createElement("video");
      v.src = item.url;
      v.preload = "auto";
      v.playsInline = true;
      v.muted = !opts.keepClipSound;
      v.oncanplay = () => resolve();
      v.onerror = () => resolve();
      setTimeout(resolve, 8000);
      videos.set(item.id, v);
    })));

    const ac = new AudioContext();
    await ac.resume();
    const dest = ac.createMediaStreamDestination();
    // Music and clip sound meet here; the limiter keeps their sum from clipping.
    const bus = ac.createGain();
    bus.gain.value = 0.85;
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    bus.connect(limiter);
    limiter.connect(dest);
    const monitor = ac.createGain();
    monitor.gain.value = record ? 0.5 : 1;
    limiter.connect(monitor).connect(ac.destination);

    let musicGain = null, musicSrc = null;
    if (opts.music) {
      musicGain = ac.createGain();
      musicSrc = ac.createBufferSource();
      musicSrc.buffer = opts.music;
      musicSrc.connect(musicGain).connect(bus);
    }
    const soundVideos = new Set();
    if (opts.keepClipSound) {
      for (const [id, v] of videos) {
        try {
          ac.createMediaElementSource(v).connect(bus);
          soundVideos.add(id);
        } catch { v.muted = true; }
      }
    }

    let recorder = null;
    const chunks = [];
    if (record) {
      // Frame rate 0: a frame is sent only when requestFrame() is called after
      // each draw, so the video has exactly the frames that were drawn.
      const stream = canvas.captureStream(0);
      this.videoTrack = stream.getVideoTracks()[0];
      dest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
      const hd = canvas.height >= 1900;
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: hd ? 8_000_000 : 5_000_000, audioBitsPerSecond: 160_000 });
      recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    }

    const t0 = ac.currentTime + 0.15;
    musicSrc?.start(t0);
    recorder?.start(1000);
    this.ac = ac;

    let poster = null;
    const posterAt = Math.min(total - 0.1, INTRO_SEC + 0.8);
    const active = new Set();
    let ducked = false;

    const onVisibility = async () => {
      if (document.hidden) {
        recorder?.state === "recording" && recorder.pause();
        await ac.suspend().catch(() => {});
        videos.forEach(v => v.pause());
        opts.onPause?.(true);
      } else {
        await ac.resume().catch(() => {});
        recorder?.state === "paused" && recorder.resume();
        opts.onPause?.(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Frames are driven by a Worker timer, not requestAnimationFrame: the
    // browser slows animation frames to about one a second for a window that
    // is covered or out of view, which would record a slideshow of stills.
    const tickUrl = URL.createObjectURL(new Blob(
      [`const i = setInterval(() => postMessage(0), ${Math.round(1000 / FPS)}); onmessage = () => clearInterval(i);`],
      { type: "text/javascript" }));
    const ticker = new Worker(tickUrl);
    let framesDrawn = 0;

    const finished = await new Promise(resolve => {
      let done = false;
      const end = v => { if (!done) { done = true; resolve(v); } };
      const frame = () => {
        if (done) return;
        if (this.stopped) return end(false);
        const t = Math.max(0, ac.currentTime - t0);
        if (ac.state === "running" && !document.hidden) {
          // start, stop and keep video clips in step with the clock
          for (const seg of this.timeline.segments) {
            if (seg.type !== "item" || seg.item.kind !== "video") continue;
            const v = videos.get(seg.item.id);
            const on = t >= seg.start && t < seg.end;
            if (on) {
              const want = clipRange(seg.item).start + (t - seg.start);
              if (!active.has(seg.item.id)) {
                active.add(seg.item.id);
                v.currentTime = Math.min(want, Math.max(0, (v.duration || 0) - 0.05));
                v.play().catch(() => {});
              } else if (Math.abs(v.currentTime - want) > 0.35 && want < (v.duration || 0) - 0.1) {
                v.currentTime = want;
              }
              if (v.paused && want < (v.duration || 0) - 0.1) v.play().catch(() => {});
            } else if (active.has(seg.item.id)) {
              active.delete(seg.item.id);
              v.pause();
            }
          }
          // lower the music while a clip with its own sound plays
          if (musicGain) {
            const duck = [...active].some(id => soundVideos.has(id));
            if (duck !== ducked) {
              ducked = duck;
              musicGain.gain.setTargetAtTime(duck ? 0.25 : 1, ac.currentTime, 0.2);
            }
          }
          this.renderFrame(t, videos);
          this.videoTrack?.requestFrame?.();
          framesDrawn++;
          opts.onTime?.(Math.min(t, total), total);
          if (record && !poster && t >= posterAt) {
            poster = new Promise(r => canvas.toBlob(b => r(b), "image/jpeg", 0.85));
          }
          if (t >= total) return end(true);
        }
      };
      ticker.onmessage = frame;
      frame();
    });

    ticker.postMessage("stop");
    ticker.terminate();
    URL.revokeObjectURL(tickUrl);
    this.videoTrack = null;
    document.removeEventListener("visibilitychange", onVisibility);
    let blob = null;
    if (recorder) {
      blob = await new Promise(resolve => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType.split(";")[0] }));
        if (recorder.state !== "inactive") recorder.stop(); else resolve(new Blob(chunks, { type: mimeType.split(";")[0] }));
      });
    }
    try { musicSrc?.stop(); } catch { /* already stopped */ }
    videos.forEach(v => { v.pause(); v.removeAttribute("src"); v.load(); });
    await ac.close().catch(() => {});
    this.ac = null;

    if (!finished) return null;
    // Frames per second actually drawn; well under FPS means a busy computer
    // and a jerky reel, which the page warns about.
    const fps = framesDrawn / Math.max(1, total);
    return record ? { blob, mimeType: mimeType.split(";")[0], poster: poster ? await poster : null, fps } : { blob: null, fps };
  }

  stop() {
    this.stopped = true;
  }
}
