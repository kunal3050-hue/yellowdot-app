/**
 * capture.mjs — record the app for a promo reel, without a human driving it
 * ─────────────────────────────────────────────────────────────────────────────
 *   node tools/reel/capture.mjs daily-care
 *
 * Reads tools/reel/scenes/<slug>.json, drives the LOCAL seeded app with
 * Playwright, and writes:
 *
 *   tools/reel/out/<slug>/raw.webm      one continuous recording
 *   tools/reel/out/<slug>/timeline.json where each scene starts and ends
 *
 * assemble.mjs then cuts that into a 1080x1920 reel.
 *
 * ── Why the local stack, and not production ──────────────────────────────────
 * Production is full of real children: their names, their photographs, their
 * parents' phone numbers, what they ate and when they were changed. None of
 * that can go on Instagram, and no amount of careful cropping makes it safe.
 *
 * `npm run dev:local` seeds a complete school of invented children against the
 * Firebase emulator. This refuses to run against anything else - see HOST
 * below - so the safe path is also the only path.
 *
 * ── Why one long recording rather than one per scene ─────────────────────────
 * Firebase keeps its auth session in IndexedDB, which Playwright's storageState
 * does not carry. A fresh context per scene would mean signing in six times.
 * One context, one page, one video, and a timeline of offsets; ffmpeg does the
 * cutting, which it is better at anyway.
 */

import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");

// The dev server picks the first free port from 5173. Checked, not assumed:
// recording the wrong app would be obvious, but recording nothing is not.
const CANDIDATE_PORTS = [5173, 5174, 5175, 5176];

/** The viewport is desktop on purpose: that is the surface a school buys. The
 *  9:16 framing happens in assemble.mjs, on a branded canvas. */
const VIEWPORT = { width: 1512, height: 950 };

const slug = process.argv[2];
if (!slug) {
  console.error("usage: node tools/reel/capture.mjs <scene-slug>");
  process.exit(1);
}

const spec = JSON.parse(readFileSync(join(HERE, "scenes", `${slug}.json`), "utf8"));
const outDir = join(HERE, "out", slug);
mkdirSync(outDir, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function findApp() {
  for (const port of CANDIDATE_PORTS) {
    try {
      const res = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(2500) });
      const html = await res.text();
      // The dev server serves the app shell; anything else on that port is
      // someone else's server and must not be recorded.
      if (res.ok && html.includes("<div id=\"root\"")) return `http://localhost:${port}`;
    } catch { /* port closed — try the next */ }
  }
  return null;
}

const base = await findApp();
if (!base) {
  console.error(
    "No local app found on " + CANDIDATE_PORTS.join(", ") + ".\n" +
    "Start it first:  npm run dev:local   (from the repo root)",
  );
  process.exit(1);
}
console.log(`app: ${base}`);

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: 2,              // a crisp source; the reel is downscaled
  recordVideo: { dir: outDir, size: VIEWPORT },
  reducedMotion: "no-preference",
});
const page = await context.newPage();

// The video starts rolling when the page is created, so the clock has to
// start here too. Starting it after sign-in - the obvious place - shifted
// every offset by however long the login took, and the first cut came out
// showing the previous screen.
const t0 = Date.now();

// ── Sign in ──────────────────────────────────────────────────────────────────
// Through the emulator panel on the login screen, which exists only when the
// app is pointed at the emulator. If the panel is missing, the app is not the
// local one and this stops rather than recording a login wall.
await page.goto(`${base}/login`, { waitUntil: "networkidle" });
const roleButton = page.getByRole("button", { name: spec.signInAs, exact: true });
if (!(await roleButton.count())) {
  console.error(
    `No "${spec.signInAs}" button on the sign-in screen.\n` +
    "That panel only renders against the Firebase emulator, so this is " +
    "probably not the local stack. Refusing to record.",
  );
  await browser.close();
  process.exit(1);
}
await roleButton.click();
await page.waitForURL(u => !u.pathname.endsWith("/login"), { timeout: 30_000 });
await page.waitForLoadState("networkidle");
await sleep(1200);

const timeline = [];

for (const scene of spec.scenes) {
  const startedAt = Date.now() - t0;
  console.log(`  ${scene.path}`);

  await page.goto(`${base}${scene.path}`, { waitUntil: "networkidle" });
  try {
    await page.waitForSelector(scene.wait || "h1", { timeout: 15_000 });
  } catch {
    console.warn(`    (no "${scene.wait}" — recording the page as it is)`);
  }
  // Let skeletons resolve so the reel shows data, not loading states.
  await sleep(1400);

  await sleep(scene.hold ?? 2400);

  // A slow, even scroll reads as deliberate on camera; a jump reads as a
  // glitch. Done in the page so it is smooth rather than stepped.
  if (scene.scroll) {
    await page.evaluate(async px => {
      const el = document.querySelector(".yd-scroll-area") || document.scrollingElement;
      const steps = 40;
      for (let i = 0; i < steps; i++) {
        el.scrollTop += px / steps;
        await new Promise(r => requestAnimationFrame(r));
        await new Promise(r => setTimeout(r, 18));
      }
    }, scene.scroll);
    await sleep(700);
  }

  timeline.push({ ...scene, startedAt, endedAt: Date.now() - t0 });
}

await context.close();   // finalises the video file
await browser.close();

// Playwright names the video after an internal id; give it a predictable name.
const webm = readdirSync(outDir).find(f => f.endsWith(".webm"));
renameSync(join(outDir, webm), join(outDir, "raw.webm"));

writeFileSync(
  join(outDir, "timeline.json"),
  JSON.stringify({ slug, viewport: VIEWPORT, spec, timeline }, null, 2),
);

console.log(`\nwrote ${join(outDir, "raw.webm")}`);
console.log(`      ${join(outDir, "timeline.json")}`);
console.log(`\nnext: node tools/reel/assemble.mjs ${slug}`);
