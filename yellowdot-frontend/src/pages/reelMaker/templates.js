/**
 * templates.js — the Reel Maker's looks
 * ─────────────────────────────────────────────────────────────────────
 * A look decides everything the owner does not: colours, type, how long a
 * photo stays, how one slide gives way to the next, the frame around a
 * landscape photo, decorations, and the track it starts with. The ids are
 * the backend's reelService.TEMPLATES; keep the two lists the same.
 */

const SANS = `"Plus Jakarta Sans", "Noto Sans Devanagari", "Noto Sans Gujarati", system-ui, -apple-system, "Segoe UI", sans-serif`;
const SERIF = `Georgia, "Times New Roman", "Noto Serif", "Noto Serif Devanagari", serif`;

export const TEMPLATES = [
  {
    id: "playful",
    name: "Playful",
    blurb: "Bright colours, bouncy pop-in slides, photos in tilted white frames.",
    font: SANS, titleWeight: 800, bodyWeight: 600,
    bg: ["#FFD23F", "#FF8C42"], text: "#FFFFFF", sub: "#FFF8E7", accent: "#FF5D8F", shadow: "rgba(120,50,0,0.35)",
    photoSec: 2.6, transition: "pop", transitionSec: 0.55,
    frame: "polaroid", deco: "bubbles", logoCorner: "tr",
    track: "sunny", captionStyle: "light", group: "everyday",
  },
  {
    id: "elegant",
    name: "Elegant",
    blurb: "Slow cross-fades, serif type, cream and gold with a fine frame.",
    font: SERIF, titleWeight: 700, bodyWeight: 400, italicBody: true,
    bg: ["#FBF6EC", "#EFE3CC"], text: "#3B2F2F", sub: "#6B5B4B", accent: "#B8893B", shadow: "rgba(0,0,0,0)",
    photoSec: 3.4, transition: "fade", transitionSec: 0.9,
    frame: "thin", deco: "frame", logoCorner: "br",
    track: "gentle", captionStyle: "light", group: "everyday",
  },
  {
    id: "festive",
    name: "Festive",
    blurb: "Marigold and pink, confetti, zoom transitions. For Annual Day and festivals.",
    font: SANS, titleWeight: 800, bodyWeight: 600,
    bg: ["#C2185B", "#FF9800"], text: "#FFF3C4", sub: "#FFFFFF", accent: "#FFD54F", shadow: "rgba(90,0,40,0.45)",
    photoSec: 2.4, transition: "zoom", transitionSec: 0.5,
    frame: "rounded", deco: "confetti", logoCorner: "tr",
    track: "festival", captionStyle: "dark", group: "everyday",
  },
  {
    id: "minimal",
    name: "Minimal",
    blurb: "Clean white, bold type, quick wipes with a yellow edge.",
    font: SANS, titleWeight: 800, bodyWeight: 500,
    bg: ["#FFFFFF", "#F4F4F5"], text: "#111827", sub: "#4B5563", accent: "#FFC800", shadow: "rgba(0,0,0,0)",
    photoSec: 2.8, transition: "wipe", transitionSec: 0.45,
    frame: "none", deco: "bar", logoCorner: "bl",
    track: "clouds", captionStyle: "light", group: "everyday",
  },
  // ── Occasions ──
  {
    id: "diwali",
    name: "Diwali",
    blurb: "Deep maroon and gold, glowing diyas and sparkles.",
    font: SANS, titleWeight: 800, bodyWeight: 600,
    bg: ["#5B0E2D", "#9C1C3C"], text: "#FFD86B", sub: "#FFF3D1", accent: "#FFB300", shadow: "rgba(40,0,10,0.55)",
    photoSec: 2.6, transition: "zoom", transitionSec: 0.55,
    frame: "rounded", deco: "diyas", logoCorner: "tr",
    track: "festival", captionStyle: "dark", group: "occasion",
  },
  {
    id: "christmas",
    name: "Christmas",
    blurb: "Red and pine green with soft falling snow.",
    font: SANS, titleWeight: 800, bodyWeight: 600,
    bg: ["#1B5E20", "#B71C1C"], text: "#FFFFFF", sub: "#FFEBEE", accent: "#FFD54F", shadow: "rgba(0,0,0,0.45)",
    photoSec: 2.6, transition: "pop", transitionSec: 0.55,
    frame: "polaroid", deco: "snow", logoCorner: "tr",
    track: "sunny", captionStyle: "light", group: "occasion",
  },
  {
    id: "admissions",
    name: "Admissions open",
    blurb: "Fresh blue and yellow, bold type. Ends with your admissions card.",
    font: SANS, titleWeight: 800, bodyWeight: 600,
    bg: ["#0B5FFF", "#00B4D8"], text: "#FFFFFF", sub: "#E6F4FF", accent: "#FFC800", shadow: "rgba(0,30,90,0.4)",
    photoSec: 2.4, transition: "slide", transitionSec: 0.45,
    frame: "rounded", deco: "bubbles", logoCorner: "tr",
    track: "sunny", captionStyle: "light", group: "occasion", closingAdmissions: true,
  },
  {
    id: "graduation",
    name: "Graduation",
    blurb: "Navy and gold with twinkling stars. For farewells and graduation day.",
    font: SERIF, titleWeight: 700, bodyWeight: 400, italicBody: true,
    bg: ["#0D1B3E", "#1F3A7A"], text: "#FFD86B", sub: "#E8EEFF", accent: "#FFC94D", shadow: "rgba(0,0,0,0.5)",
    photoSec: 3, transition: "fade", transitionSec: 0.8,
    frame: "thin", deco: "stars", logoCorner: "br",
    track: "gentle", captionStyle: "dark", group: "occasion",
  },
];

export const templateById = id => TEMPLATES.find(t => t.id === id) || TEMPLATES[0];

/** How long the intro (title + description) and outro (logo) cards stay. */
export const INTRO_SEC = 3.4;
export const OUTRO_SEC = 2.8;
/** The closing card stays longer when it carries the admissions details. */
export const OUTRO_ADMISSIONS_SEC = 4.6;
/** A video clip plays for at most this long in a reel. */
export const CLIP_MAX_SEC = 15;
export const CLIP_MIN_SEC = 1;
