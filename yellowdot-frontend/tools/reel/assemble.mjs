/**
 * assemble.mjs — cut a recording into a 1080x1920 Instagram reel
 * ─────────────────────────────────────────────────────────────────────────────
 *   node tools/reel/assemble.mjs daily-care
 *
 * Reads tools/reel/out/<slug>/{raw.webm,timeline.json} and writes
 * tools/reel/out/<slug>/<slug>-reel.mp4 plus caption.txt for the post itself.
 *
 * ── Why the captions are rendered in a browser ───────────────────────────────
 * ffmpeg's drawtext would do it, but it means fighting Windows font paths
 * inside filter strings, and it cannot do the brand's typography. Playwright is
 * already a dependency here, so each overlay is a transparent PNG screenshot of
 * real HTML: the same font and the same gold as the product.
 *
 * ── Why the app footage is inset rather than cropped ─────────────────────────
 * The product is a desktop CRM. Cropping a 1512-wide screen to 9:16 throws away
 * the part that makes it look like software. Scaling it onto a branded canvas
 * keeps the whole screen legible and leaves room for a headline, which is where
 * a muted viewer actually reads what the thing does.
 */

import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const slug = process.argv[2];
if (!slug) { console.error("usage: node tools/reel/assemble.mjs <slug>"); process.exit(1); }

const outDir = join(HERE, "out", slug);
const raw    = join(outDir, "raw.webm");
if (!existsSync(raw)) { console.error(`no recording at ${raw} — run capture.mjs first`); process.exit(1); }

const { spec, timeline } = JSON.parse(readFileSync(join(outDir, "timeline.json"), "utf8"));
const work = join(outDir, "work");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const W = 1080, H = 1920;
const ff = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" });

// ── 1. Overlays, rendered as real HTML ───────────────────────────────────────

const GOLD = "#F4C400", INK = "#0F172A";

const shell = body => `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;700;800&display=swap" rel="stylesheet">
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{width:${W}px;height:${H}px;background:transparent;
       font-family:'Plus Jakarta Sans',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
  .wrap{height:100%;display:flex;flex-direction:column;justify-content:space-between;padding:96px 72px 120px}
  .kicker{font-size:30px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:${GOLD}}
  .title{font-size:86px;font-weight:800;line-height:1.04;letter-spacing:-.035em;color:#fff;margin-top:20px}
  .sub{font-size:38px;font-weight:500;line-height:1.35;color:rgba(255,255,255,.72)}
  .mark{display:flex;align-items:center;gap:18px}
  .dot{width:26px;height:26px;border-radius:50%;background:${GOLD}}
  .brand{font-size:34px;font-weight:800;color:#fff;letter-spacing:-.02em}
  .center{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;
          text-align:center;padding:0 90px;gap:34px}
  .hook{font-size:92px;font-weight:800;line-height:1.08;letter-spacing:-.04em;color:#fff}
  .big{font-size:104px;font-weight:800;letter-spacing:-.04em;color:#fff}
  .tag{font-size:42px;font-weight:500;color:rgba(255,255,255,.75)}
</style></head><body>${body}</body></html>`;

const sceneOverlay = (kicker, title, sub) => shell(`<div class="wrap">
  <div><div class="kicker">${kicker}</div><div class="title">${title}</div></div>
  <div><div class="sub">${sub}</div></div>
</div>`);

const cardHook = text => shell(`<div class="center">
  <div class="kicker">${spec.module}</div><div class="hook">${text}</div>
</div>`);

const cardEnd = (brand, tag) => shell(`<div class="center">
  <div class="dot" style="width:40px;height:40px"></div>
  <div class="big">${brand}</div><div class="tag">${tag}</div>
</div>`);

console.log("rendering overlays…");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });

async function shot(html, file, opaque = false) {
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.waitForTimeout(350);           // let the webfont land
  await page.screenshot({ path: join(work, file), omitBackground: !opaque });
}

await shot(cardHook(spec.hook), "card-hook.png");
await shot(cardEnd(spec.closing, spec.subClosing), "card-end.png");
for (const [i, s] of timeline.entries()) {
  await shot(sceneOverlay(spec.module, s.caption, s.sub), `ov-${i}.png`);
}
await browser.close();

// ── 2. Segments ──────────────────────────────────────────────────────────────
// Each scene is cut from the tail of its window: by then the page has loaded,
// the skeletons are gone and the scroll is under way. Cutting from the start
// would show a spinner.

const SEG = 3.2;                                  // seconds of footage per scene
const list = [];

/**
 * How much of the screen to show.
 *
 * The first cut fitted the whole 1512px desktop into the frame. It was
 * legible on a monitor and unreadable on a phone - a grey band of tiny rows,
 * with 550px of dead canvas under it. A reel is watched at arm's length, so
 * this crops into the content area instead: the sidebar and topbar go, and
 * what is left is scaled up until it fills the middle of the frame.
 *
 * Less of the screen, but what is there can actually be read. A scene can
 * override `crop` when it needs a different part of the page.
 */
const CROP = { x: 232, y: 74, w: 1060, h: 900 };

function card(png, seconds, name) {
  ff("-loop", "1", "-t", String(seconds), "-i", png,
     "-f", "lavfi", "-t", String(seconds), "-i", `color=c=${INK}:s=${W}x${H}:r=30`,
     "-filter_complex", "[1:v][0:v]overlay=0:0,format=yuv420p",
     "-r", "30", join(work, name));
  list.push(name);
}

console.log("cutting segments…");
card(join(work, "card-hook.png"), 1.6, "seg-hook.mp4");

for (const [i, s] of timeline.entries()) {
  const c = { ...CROP, ...(s.crop || {}) };
  const end = s.endedAt / 1000;
  const start = Math.max(0, end - SEG - 0.4);
  ff("-ss", String(start), "-t", String(SEG), "-i", raw,
     "-i", join(work, `ov-${i}.png`),
     "-filter_complex",
     `color=c=${INK}:s=${W}x${H}:r=30[bg];` +
     `[0:v]crop=${c.w}:${c.h}:${c.x}:${c.y},scale=${W}:-2,format=rgba[app];` +
     // Sit the screen below the headline block rather than dead centre: the
     // title needs the top third, and a muted viewer reads it first.
     `[bg][app]overlay=0:540:shortest=1[v1];` +
     `[v1][1:v]overlay=0:0,format=yuv420p[v]`,
     "-map", "[v]", "-r", "30", "-t", String(SEG), join(work, `seg-${i}.mp4`));
  list.push(`seg-${i}.mp4`);
}

card(join(work, "card-end.png"), 2.0, "seg-end.mp4");

// ── 3. Join ──────────────────────────────────────────────────────────────────
writeFileSync(join(work, "list.txt"), list.map(f => `file '${f}'`).join("\n"));
const final = join(outDir, `${slug}-reel.mp4`);
ff("-f", "concat", "-safe", "0", "-i", join(work, "list.txt"),
   "-c:v", "libx264", "-preset", "slow", "-crf", "20",
   "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-r", "30", final);

writeFileSync(join(outDir, "caption.txt"), spec.caption);

const dur = execFileSync("ffprobe",
  ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", final]).toString().trim();
console.log(`\n${final}`);
console.log(`  ${Number(dur).toFixed(1)}s · ${W}x${H}`);
console.log(`  caption: ${join(outDir, "caption.txt")}`);
