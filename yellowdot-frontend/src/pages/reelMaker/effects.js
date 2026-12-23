/**
 * effects.js — what an owner can change on one slide
 * ─────────────────────────────────────────────────────────────────────
 * A slide (one photo or video) can carry, on top of the look:
 *   caption     a line of text, drawn in the look's type
 *   sticker     one emoji in a corner, gently bobbing
 *   filter      a colour treatment
 *   transition  how this slide comes in (the look's own by default)
 *   trimStart / trimEnd   which part of a video plays
 *
 * Everything is drawn on the reel's canvas, so the preview is the recording.
 * Filters use blend modes rather than ctx.filter, which Safari's canvas does
 * not support; the camera's live preview uses the same code.
 */

export const CAPTION_MAX = 60;

export const FILTERS = [
  { id: "none",    name: "Original" },
  { id: "warm",    name: "Warm" },
  { id: "bright",  name: "Bright" },
  { id: "cool",    name: "Cool" },
  { id: "vintage", name: "Vintage" },
  { id: "bw",      name: "Black & white" },
];

export const TRANSITIONS = [
  { id: "look",  name: "Look's own" },
  { id: "fade",  name: "Fade" },
  { id: "pop",   name: "Pop" },
  { id: "zoom",  name: "Zoom" },
  { id: "wipe",  name: "Wipe" },
  { id: "slide", name: "Slide" },
];

export const STICKERS = ["⭐", "❤️", "🎉", "🌈", "🎈", "😊", "🏆", "🎨", "📚", "🌸", "🪔", "🎄", "🎓", "🌟"];
export const STICKER_CORNERS = [
  { id: "tl", name: "Top left" },
  { id: "tr", name: "Top right" },
  { id: "bl", name: "Bottom left" },
  { id: "br", name: "Bottom right" },
];

export const emptyEdit = () => ({ caption: "", sticker: "", stickerCorner: "tr", filter: "none", transition: "look", trimStart: 0, trimEnd: null });

/**
 * Colour the area already drawn at (0,0)-(w,h) in the current transform.
 * Works on any canvas, including Safari's.
 */
export function applyFilter(ctx, id, w, h) {
  if (!id || id === "none") return;
  const layer = (mode, fill, alpha = 1) => {
    ctx.save();
    ctx.globalCompositeOperation = mode;
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  };
  switch (id) {
    case "bw":
      layer("saturation", "#808080");
      layer("soft-light", "#000000", 0.15);
      break;
    case "warm":
      layer("soft-light", "#FF9A3C", 0.45);
      layer("screen", "#FFE3B0", 0.08);
      break;
    case "cool":
      layer("soft-light", "#3C8CFF", 0.4);
      layer("screen", "#D8ECFF", 0.06);
      break;
    case "bright":
      layer("screen", "#FFFFFF", 0.14);
      layer("soft-light", "#FFFFFF", 0.25);
      break;
    case "vintage":
      layer("saturation", "#808080", 0.55);
      layer("soft-light", "#C98B4A", 0.55);
      layer("multiply", "#FFF1D6", 0.5);
      break;
    default:
  }
}

const clamp01 = x => Math.max(0, Math.min(1, x));
const easeOut = x => 1 - Math.pow(1 - clamp01(x), 3);

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width <= maxWidth || !line) line = t;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s+\S*$/, "")}…`;
    return kept;
  }
  return lines;
}

/**
 * The caption, above the bottom fifth (where Instagram and WhatsApp put their
 * own buttons). `secIn` is seconds since the slide began.
 */
export function drawCaption(ctx, W, H, tpl, text, secIn) {
  if (!text || !text.trim()) return;
  const a = easeOut(secIn / 0.45);
  const size = Math.round(W * 0.055);
  ctx.save();
  ctx.font = `${tpl.titleWeight} ${size}px ${tpl.font}`;
  const lines = wrapLines(ctx, text, W * 0.78, 2);
  const lineH = size * 1.25;
  const padX = W * 0.045, padY = size * 0.5;
  const boxW = Math.min(W * 0.88, Math.max(...lines.map(l => ctx.measureText(l).width)) + padX * 2);
  const boxH = lines.length * lineH + padY * 2 - (lineH - size);
  const x = W / 2 - boxW / 2;
  const y = H * 0.74 - boxH + (1 - a) * W * 0.04;
  const light = tpl.captionStyle === "light";
  ctx.globalAlpha *= a;
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = light ? "rgba(255,255,255,0.94)" : "rgba(17,17,17,0.72)";
  roundRect(ctx, x, y, boxW, boxH, Math.min(boxH / 2, W * 0.05));
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = tpl.accent;
  ctx.fillRect(x + padX, y + boxH - 6, Math.min(boxW - padX * 2, W * 0.12), 6);
  // the look's text colour is made for its background, not for this box
  ctx.fillStyle = light ? "#1F2937" : "#FFFFFF";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + padY + i * lineH));
  ctx.restore();
}

export function drawSticker(ctx, W, H, emoji, corner, secIn) {
  if (!emoji) return;
  const pop = Math.min(1, secIn / 0.35);
  const s = pop < 1 ? 1.4 * pop - 0.4 * pop * pop + 0.2 * Math.sin(pop * Math.PI) : 1;
  const size = W * 0.15;
  const pad = W * 0.07;
  const x = corner.includes("r") ? W - pad - size / 2 : pad + size / 2;
  const y = corner.includes("b") ? H * 0.8 - size / 2 : H * 0.11 + size / 2;
  ctx.save();
  ctx.translate(x, y + Math.sin(secIn * 3) * W * 0.008);
  ctx.rotate(Math.sin(secIn * 2) * 0.12);
  ctx.scale(s, s);
  ctx.font = `${Math.round(size)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 16;
  ctx.fillText(emoji, 0, 0);
  ctx.restore();
}
