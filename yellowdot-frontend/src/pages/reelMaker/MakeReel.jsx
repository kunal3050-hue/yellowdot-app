/**
 * MakeReel.jsx — the "Make a reel" tab
 * ─────────────────────────────────────────────────────────────────────
 * 1. Photos & videos   pick, reorder (drag or arrows), remove
 * 2. Title & description
 * 3. Look              one of four templates
 * 4. Music             a built-in track, the owner's own song, or none;
 *                      and whether video clips keep their own sound
 *
 * The 9:16 preview on the right shows the opening card while editing,
 * plays the whole reel on Preview, and is what gets recorded on Make reel.
 * Source files stay on this device; only the finished reel is uploaded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ImagePlus, X, ChevronLeft, ChevronRight, Play, Square, Clapperboard, Download,
  Music, Video, Image as ImageIcon, Check, RotateCcw, AlertTriangle, Loader2,
} from "lucide-react";
import { Button, Input, Switch, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import reelService, { saveBlob, reelFileName } from "../../services/reelService";
import { reportError } from "../../services/reportCenterService";
import { TEMPLATES, templateById, INTRO_SEC, CLIP_MAX_SEC } from "./templates";
import { TRACKS, renderTrack, prepareUpload } from "./music";
import { loadMedia, releaseMedia, buildTimeline, ReelPlayer, recordingMime, clipSeconds } from "./reelEngine";

const card = {
  background: "var(--yd-surface, #fff)",
  border: "1px solid var(--yd-border)",
  borderRadius: "var(--yd-radius-card, 14px)",
  padding: 20,
};
const stepTitle = { display: "flex", alignItems: "center", gap: 10, fontSize: 16, fontWeight: 700, color: "var(--yd-charcoal)", margin: "0 0 4px" };
const stepNum = { width: 26, height: 26, borderRadius: 13, background: "var(--yd-yellow)", color: "var(--yd-black, #111)", fontSize: 13, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
const muted = { color: "var(--yd-text-muted)", fontSize: 13, margin: 0 };
const fmtSec = s => {
  const r = Math.round(s);
  return r >= 60 ? `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}` : `${r}s`;
};
const fmtMB = b => `${(b / (1024 * 1024)).toFixed(1)} MB`;

let fontsReady = null;
function waitForFonts() {
  if (!fontsReady) {
    fontsReady = Promise.all([
      document.fonts?.load?.('800 80px "Plus Jakarta Sans"'),
      document.fonts?.load?.('600 40px "Plus Jakarta Sans"'),
    ].filter(Boolean)).catch(() => {});
  }
  return fontsReady;
}

export default function MakeReel({ limits, schoolName, onSaved, onOpenLibrary }) {
  const { show } = useToast();
  const isPhone = useIsMobile();
  const W = isPhone ? 720 : 1080;
  const H = isPhone ? 1280 : 1920;

  const [items, setItems] = useState([]);
  const [loadingFiles, setLoadingFiles] = useState(0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState("playful");
  const [track, setTrack] = useState("auto");          // auto | <track id> | upload | none
  const [songFile, setSongFile] = useState(null);
  const [keepClipSound, setKeepClipSound] = useState(true);
  const [logo, setLogo] = useState(null);

  const [phase, setPhase] = useState("edit");          // edit | preparing | preview | rendering | saving | done
  const [progress, setProgress] = useState({ t: 0, total: 0 });
  const [paused, setPaused] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [result, setResult] = useState(null);          // { blob, url, mimeType, poster }
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);

  const canvasRef = useRef(null);
  const playerRef = useRef(null);
  const fileRef = useRef(null);
  const songRef = useRef(null);
  const dragFrom = useRef(null);
  const musicCache = useRef({ key: "", buffer: null });
  // Picks load one after another, so items land in the order they were picked
  // even when a small photo would finish before a big one picked earlier.
  const loadQueue = useRef(Promise.resolve());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const supported = useMemo(() => !!recordingMime(), []);
  const tpl = templateById(template);
  const timeline = useMemo(() => buildTimeline(items, template), [items, template]);
  const tooLong = timeline.total > limits.maxDurationSec + 0.5;
  const busy = phase === "preparing" || phase === "preview" || phase === "rendering" || phase === "saving";
  const trackId = track === "auto" ? tpl.track : track;
  const musicLabel = track === "none" ? "" : track === "upload" ? (songFile?.name || "") : (TRACKS.find(t => t.id === trackId)?.name || "");

  // The school logo, once.
  useEffect(() => {
    let alive = true;
    reelService.logo().then(async blob => {
      if (!blob || !alive) return;
      try { const bmp = await createImageBitmap(blob); if (alive) setLogo(bmp); } catch { /* not an image this browser reads */ }
    });
    return () => { alive = false; };
  }, []);

  // Free decoded photos and object URLs when leaving the page.
  useEffect(() => () => {
    playerRef.current?.stop();
    itemsRef.current.forEach(releaseMedia);
  }, []);

  // Warn before closing the tab mid-way.
  useEffect(() => {
    if (phase !== "rendering" && phase !== "saving") return undefined;
    const warn = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  const playerOpts = useCallback(extra => ({
    items, title: title.trim() || "Your title here", description: description.trim(),
    schoolName, logo, template, keepClipSound, music: null, ...extra,
  }), [items, title, description, schoolName, logo, template, keepClipSound]);

  // While editing, the preview shows the opening card as it will look.
  useEffect(() => {
    if (busy || phase === "done") return undefined;
    let cancelled = false;
    waitForFonts().then(() => {
      if (cancelled || !canvasRef.current) return;
      // just before the first transition, when the title and description are fully in
      new ReelPlayer(canvasRef.current, playerOpts()).drawStill(INTRO_SEC - templateById(template).transitionSec - 0.05);
    });
    return () => { cancelled = true; };
  }, [playerOpts, busy, phase, W, template]);

  // ── Files ────────────────────────────────────────────────────────────────

  async function addFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => /^(image|video)\//.test(f.type) || /\.(heic|heif|mov|mp4|m4v|webm|jpe?g|png|webp|gif)$/i.test(f.name));
    if (!files.length) return;
    const room = limits.maxItems - itemsRef.current.length;
    if (room <= 0) { show(`A reel can hold up to ${limits.maxItems} photos and videos.`, "warn"); return; }
    const take = files.slice(0, room);
    if (files.length > room) show(`Only the first ${room} were added: a reel holds up to ${limits.maxItems}.`, "warn");
    setLoadingFiles(n => n + take.length);
    const failures = [];
    const job = loadQueue.current.then(async () => {
      for (const f of take) {
        try {
          const item = await loadMedia(f);
          setItems(prev => [...prev, item]);
        } catch (e) {
          failures.push(e.message);
        } finally {
          setLoadingFiles(n => n - 1);
        }
      }
    });
    loadQueue.current = job;
    await job;
    if (failures.length) show(failures.slice(0, 2).join(" ") + (failures.length > 2 ? ` (and ${failures.length - 2} more)` : ""), "error", 9000);
  }

  function removeItem(id) {
    setItems(prev => {
      const it = prev.find(i => i.id === id);
      if (it) releaseMedia(it);
      return prev.filter(i => i.id !== id);
    });
  }

  function move(from, to) {
    setItems(prev => {
      if (to < 0 || to >= prev.length || from === to) return prev;
      const next = [...prev];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      return next;
    });
  }

  // ── Music ────────────────────────────────────────────────────────────────

  async function musicFor(seconds) {
    if (track === "none") return null;
    if (track === "upload" && !songFile) return null;
    const key = `${track === "upload" ? `u:${songFile.name}:${songFile.size}` : `t:${trackId}`}|${seconds.toFixed(1)}`;
    if (musicCache.current.key === key) return musicCache.current.buffer;
    const buffer = track === "upload" ? await prepareUpload(songFile, seconds) : await renderTrack(trackId, seconds);
    if (track === "upload" && !buffer) throw new Error("This browser cannot play that song file. Try an MP3 or M4A.");
    musicCache.current = { key, buffer };
    return buffer;
  }

  // ── Preview / make ───────────────────────────────────────────────────────

  function problems() {
    if (!items.length) return "Add at least one photo or video.";
    if (!title.trim()) return "Give the reel a title.";
    if (tooLong) return `The reel is ${fmtSec(timeline.total)} long; the limit is ${fmtSec(limits.maxDurationSec)}. Remove a few photos or videos.`;
    if (loadingFiles) return "Wait for the photos and videos to finish loading.";
    return "";
  }

  async function play(record) {
    const why = problems();
    if (why) { show(why, "warn"); return; }
    if (record && !supported) { show("This browser cannot record video. Use the latest Chrome, Edge or Safari.", "error"); return; }

    setPhase("preparing");
    setProgress({ t: 0, total: timeline.total });
    setPaused(false);
    let music;
    try {
      await waitForFonts();
      music = await musicFor(timeline.total);
    } catch (e) {
      setPhase("edit");
      show(e.message || "Could not prepare the music.", "error");
      return;
    }

    const player = new ReelPlayer(canvasRef.current, playerOpts({
      title: title.trim(), music,
      onTime: (t, total) => setProgress({ t, total }),
      onPause: setPaused,
    }));
    playerRef.current = player;
    setPhase(record ? "rendering" : "preview");

    let out;
    try {
      out = await player.run({ record });
    } catch (e) {
      setPhase("edit");
      show(e.message || "Something went wrong while making the reel.", "error");
      return;
    } finally {
      playerRef.current = null;
    }
    if (!record || !out) { setPhase("edit"); return; }
    if (!out.blob?.size) { setPhase("edit"); show("The recording came out empty. Please try again.", "error"); return; }

    const url = URL.createObjectURL(out.blob);
    setResult({ ...out, url });
    setSaved(false);
    await save(out);
  }

  async function save(out = result) {
    setPhase("saving");
    setSaveError("");
    setUploadPct(0);
    try {
      await reelService.save({
        title: title.trim(), description: description.trim(), template,
        musicName: musicLabel, durationSec: Math.round(timeline.total * 10) / 10,
        itemCount: items.length, width: W, height: H,
      }, out.blob, out.poster, setUploadPct);
      setSaved(true);
      setPhase("done");
      onSaved?.();
    } catch (e) {
      setSaveError(await reportError(e, "Could not save the reel to the library."));
      setPhase("done");
    }
  }

  function stop() {
    playerRef.current?.stop();
  }

  function startOver(keepMedia) {
    if (result?.url) URL.revokeObjectURL(result.url);
    setResult(null);
    setSaved(false);
    setSaveError("");
    if (!keepMedia) {
      items.forEach(releaseMedia);
      setItems([]);
      setTitle("");
      setDescription("");
    }
    setPhase("edit");
  }

  // ── Render ───────────────────────────────────────────────────────────────

  const preview = (
    <div style={{ position: isPhone ? "static" : "sticky", top: 16 }}>
      <div style={{ ...card, padding: 16, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        {phase === "done" && result ? (
          <video
            src={result.url}
            controls
            playsInline
            style={{ width: "100%", maxWidth: isPhone ? 300 : 340, aspectRatio: "9 / 16", borderRadius: 14, background: "#000" }}
          />
        ) : (
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            aria-label="Reel preview"
            style={{ width: "100%", maxWidth: isPhone ? 300 : 340, aspectRatio: "9 / 16", borderRadius: 14, boxShadow: "var(--yd-shadow-md)", background: tpl.bg[0] }}
          />
        )}

        {(phase === "rendering" || phase === "preview") && (
          <div style={{ width: "100%", maxWidth: 340 }}>
            <div style={{ height: 8, borderRadius: 4, background: "var(--yd-bg-sunken, #eee)", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${(progress.t / (progress.total || 1)) * 100}%`, background: "var(--yd-yellow)", transition: "width 0.2s linear" }} />
            </div>
            <p style={{ ...muted, marginTop: 6, textAlign: "center" }}>
              {phase === "rendering" ? "Making your reel" : "Previewing"} · {fmtSec(progress.t)} of {fmtSec(progress.total)}
            </p>
            {phase === "rendering" && (
              <p style={{ ...muted, textAlign: "center", color: paused ? "var(--yd-danger)" : "var(--yd-text-muted)" }}>
                {paused ? "Paused: come back to this tab to carry on." : "Keep this tab open until it finishes."}
              </p>
            )}
          </div>
        )}
        {phase === "preparing" && <p style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}><Loader2 size={14} className="animate-spin" aria-hidden /> Preparing the music…</p>}
        {phase === "saving" && (
          <p style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}>
            <Loader2 size={14} className="animate-spin" aria-hidden /> Saving to your library… {Math.round(uploadPct * 100)}%
            {result?.blob && <span>({fmtMB(result.blob.size)})</span>}
          </p>
        )}

        {phase === "done" && result && (
          <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
            {saved && <p style={{ ...muted, color: "var(--yd-success)", display: "flex", gap: 6, alignItems: "center", justifyContent: "center" }}><Check size={15} aria-hidden /> Saved to your library</p>}
            {result.fps < 20 && (
              <div style={{ fontSize: 13, color: "var(--yd-warning, #B45309)", display: "flex", gap: 6, alignItems: "flex-start" }}>
                <AlertTriangle size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
                <span>The computer was busy, so this reel may look jerky. Close other apps and tabs and choose Change and remake.</span>
              </div>
            )}
            {saveError && (
              <div role="alert" style={{ fontSize: 13, color: "var(--yd-danger)", display: "flex", gap: 6, alignItems: "flex-start" }}>
                <AlertTriangle size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{saveError} You can still download it.</span>
              </div>
            )}
            <Button variant="primary" block leftIcon={<Download size={16} />} onClick={() => saveBlob(result.blob, reelFileName(title, result.mimeType))}>
              Download {/mp4/.test(result.mimeType) ? "MP4" : "video"}
            </Button>
            {saveError && <Button variant="secondary" block onClick={() => save()}>Try saving again</Button>}
            {!/mp4/.test(result.mimeType) && (
              <p style={muted}>This browser saves reels as WebM. Instagram and WhatsApp prefer MP4: make reels in Chrome or Edge (version 126 or later) or Safari to get MP4.</p>
            )}
            <div style={{ display: "flex", gap: 8 }}>
              <Button variant="outline" block leftIcon={<RotateCcw size={15} />} onClick={() => startOver(true)}>Change and remake</Button>
              <Button variant="ghost" block onClick={() => startOver(false)}>New reel</Button>
            </div>
            {saved && <Button variant="ghost" size="sm" onClick={onOpenLibrary}>Open the library</Button>}
          </div>
        )}

        {(phase === "edit" || phase === "preparing" || phase === "preview" || phase === "rendering") && (
          <div style={{ display: "flex", gap: 8, width: "100%", maxWidth: 340 }}>
            {phase === "preview" || phase === "rendering" ? (
              <Button variant={phase === "rendering" ? "danger" : "secondary"} block leftIcon={<Square size={14} />} onClick={stop}>
                {phase === "rendering" ? "Cancel" : "Stop preview"}
              </Button>
            ) : (
              <>
                <Button variant="secondary" block leftIcon={<Play size={15} />} disabled={phase !== "edit"} onClick={() => play(false)}>Preview</Button>
                <Button variant="primary" block leftIcon={<Clapperboard size={15} />} disabled={phase !== "edit" || !supported} onClick={() => play(true)}>Make reel</Button>
              </>
            )}
          </div>
        )}
        {phase === "edit" && (
          <p style={{ ...muted, textAlign: "center" }}>
            {items.length ? `${items.length} item${items.length === 1 ? "" : "s"} · ${fmtSec(timeline.total)}` : "Add photos and videos to begin"}
            {tooLong && <span style={{ color: "var(--yd-danger)" }}> · over the {fmtSec(limits.maxDurationSec)} limit</span>}
          </p>
        )}
        {!supported && (
          <p role="alert" style={{ ...muted, color: "var(--yd-danger)", textAlign: "center" }}>
            This browser cannot record video. Open Reel Maker in the latest Chrome, Edge or Safari to make reels.
          </p>
        )}
      </div>
    </div>
  );

  const locked = phase !== "edit";

  return (
    <div style={{ display: "grid", gridTemplateColumns: isPhone ? "1fr" : "minmax(0, 3fr) minmax(280px, 2fr)", gap: 20, alignItems: "start" }}>
      {isPhone && preview}
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 16, opacity: locked && phase !== "done" ? 0.6 : 1 }}>
        {/* 1. Photos & videos */}
        <section style={card} aria-labelledby="reel-step-media">
          <h2 id="reel-step-media" style={stepTitle}><span style={stepNum}>1</span> Photos &amp; videos</h2>
          <p style={muted}>Up to {limits.maxItems}. Drag to reorder. Each video plays for up to {CLIP_MAX_SEC} seconds.</p>

          <div
            onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
            onDrop={e => { if (e.dataTransfer.files?.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } }}
            style={{ marginTop: 14, display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${isPhone ? 92 : 110}px, 1fr))`, gap: 10 }}
          >
            {items.map((it, i) => (
              <div
                key={it.id}
                draggable={!locked}
                onDragStart={e => { dragFrom.current = i; e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={e => { if (dragFrom.current !== null) e.preventDefault(); }}
                onDrop={e => { if (dragFrom.current !== null) { e.preventDefault(); move(dragFrom.current, i); dragFrom.current = null; } }}
                onDragEnd={() => { dragFrom.current = null; }}
                style={{ position: "relative", aspectRatio: "9 / 16", borderRadius: 10, overflow: "hidden", background: "#111", cursor: locked ? "default" : "grab", border: "1px solid var(--yd-border)" }}
              >
                <img src={it.kind === "video" ? it.thumbUrl : it.url} alt={it.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} draggable={false} />
                <span style={{ position: "absolute", top: 6, left: 6, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 11, fontWeight: 700, borderRadius: 6, padding: "2px 6px", display: "inline-flex", gap: 4, alignItems: "center" }}>
                  {i + 1}{it.kind === "video" && <><Video size={11} aria-hidden /> {fmtSec(clipSeconds(it))}</>}
                </span>
                <button type="button" onClick={() => removeItem(it.id)} aria-label={`Remove ${it.name}`}
                  style={{ position: "absolute", top: 4, right: 4, width: 26, height: 26, borderRadius: 13, border: 0, background: "rgba(0,0,0,0.6)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                  <X size={14} aria-hidden />
                </button>
                <div style={{ position: "absolute", bottom: 4, left: 4, right: 4, display: "flex", justifyContent: "space-between" }}>
                  <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${it.name} earlier`} style={arrowBtn(i === 0)}><ChevronLeft size={14} aria-hidden /></button>
                  <button type="button" onClick={() => move(i, i + 1)} disabled={i === items.length - 1} aria-label={`Move ${it.name} later`} style={arrowBtn(i === items.length - 1)}><ChevronRight size={14} aria-hidden /></button>
                </div>
              </div>
            ))}
            {Array.from({ length: loadingFiles }).map((_, i) => (
              <div key={`l${i}`} style={{ aspectRatio: "9 / 16", borderRadius: 10, background: "var(--yd-bg-sunken, #f2f2f2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Loader2 size={20} className="animate-spin" aria-label="Loading" />
              </div>
            ))}
            {items.length + loadingFiles < limits.maxItems && (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                style={{ aspectRatio: "9 / 16", borderRadius: 10, border: "2px dashed var(--yd-border)", background: "var(--yd-bg-page, #fafafa)", color: "var(--yd-text-muted)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, cursor: "pointer", fontSize: 12, fontWeight: 600, padding: 8, textAlign: "center" }}
              >
                <ImagePlus size={22} aria-hidden />
                {items.length ? "Add more" : isPhone ? "Add photos & videos" : "Add or drop photos & videos"}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = ""; }} />
        </section>

        {/* 2. Title & description */}
        <section style={card} aria-labelledby="reel-step-text">
          <h2 id="reel-step-text" style={stepTitle}><span style={stepNum}>2</span> Title &amp; description</h2>
          <p style={muted}>Shown on the opening card. The closing card shows your logo and school name.</p>
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            <Input
              label="Title"
              value={title}
              maxLength={limits.titleMax}
              placeholder="Annual Day 2026"
              onChange={e => setTitle(e.target.value)}
              hint={`${title.length}/${limits.titleMax}`}
            />
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--yd-text)" }}>Short description</span>
              <textarea
                value={description}
                maxLength={limits.descriptionMax}
                rows={3}
                placeholder="Our little stars lit up the stage with songs, dances and a lot of smiles!"
                onChange={e => setDescription(e.target.value)}
                style={{ font: "inherit", fontSize: 14, padding: "10px 12px", borderRadius: "var(--yd-radius-input, 10px)", border: "1px solid var(--yd-border)", resize: "vertical", minHeight: 80, background: "var(--yd-surface, #fff)", color: "var(--yd-text)" }}
              />
              <span style={{ ...muted, fontSize: 12 }}>{description.length}/{limits.descriptionMax}</span>
            </label>
          </div>
        </section>

        {/* 3. Look */}
        <section style={card} aria-labelledby="reel-step-look">
          <h2 id="reel-step-look" style={stepTitle}><span style={stepNum}>3</span> Look</h2>
          <div role="radiogroup" aria-labelledby="reel-step-look" style={{ marginTop: 14, display: "grid", gridTemplateColumns: isPhone ? "1fr 1fr" : "repeat(auto-fill, minmax(170px, 1fr))", gap: 10 }}>
            {TEMPLATES.map(t => {
              const on = t.id === template;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setTemplate(t.id)}
                  style={{ textAlign: "left", padding: 0, borderRadius: 12, overflow: "hidden", cursor: "pointer", background: "var(--yd-surface, #fff)", border: on ? "2px solid var(--yd-yellow-dark, #E0A800)" : "1px solid var(--yd-border)", boxShadow: on ? "var(--yd-shadow-yellow, none)" : "none" }}
                >
                  <div style={{ height: 64, background: `linear-gradient(135deg, ${t.bg[0]}, ${t.bg[1]})`, display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
                    <span style={{ fontFamily: t.font, fontWeight: t.titleWeight, fontSize: 20, color: t.text, textShadow: t.shadow !== "rgba(0,0,0,0)" ? `0 2px 6px ${t.shadow}` : "none" }}>{t.name}</span>
                    <span style={{ position: "absolute", right: 8, bottom: 8, width: 14, height: 14, borderRadius: 7, background: t.accent, border: "2px solid #fff" }} />
                    {on && <Check size={16} aria-hidden style={{ position: "absolute", top: 6, right: 6, color: t.text }} />}
                  </div>
                  <div style={{ padding: "8px 10px" }}>
                    <p style={{ ...muted, fontSize: 12, lineHeight: 1.35 }}>{t.blurb}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Music */}
        <section style={card} aria-labelledby="reel-step-music">
          <h2 id="reel-step-music" style={stepTitle}><span style={stepNum}>4</span> Music</h2>
          <p style={muted}>The built-in tracks are made for KUE BOXS Care and are free to post anywhere.</p>
          <div role="radiogroup" aria-labelledby="reel-step-music" style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 8 }}>
            {[
              { id: "auto", label: `Match the look (${TRACKS.find(t => t.id === tpl.track)?.name})` },
              ...TRACKS.map(t => ({ id: t.id, label: t.name, hint: t.mood })),
              { id: "upload", label: "My own song" },
              { id: "none", label: "No music" },
            ].map(o => {
              const on = track === o.id;
              return (
                <button key={o.id} type="button" role="radio" aria-checked={on} title={o.hint}
                  onClick={() => { setTrack(o.id); if (o.id === "upload" && !songFile) songRef.current?.click(); }}
                  style={{ padding: "8px 12px", borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: "pointer", display: "inline-flex", gap: 6, alignItems: "center", border: on ? "1.5px solid var(--yd-yellow-dark, #E0A800)" : "1px solid var(--yd-border)", background: on ? "var(--yd-yellow-pale, #FFF8DB)" : "var(--yd-surface, #fff)", color: "var(--yd-text)" }}>
                  {o.id !== "none" && <Music size={13} aria-hidden />}{o.label}
                </button>
              );
            })}
          </div>
          {track === "upload" && (
            <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <Button variant="outline" size="sm" leftIcon={<Music size={14} />} onClick={() => songRef.current?.click()}>
                {songFile ? "Choose another song" : "Choose a song"}
              </Button>
              <span style={muted}>{songFile ? songFile.name : "MP3 or M4A from this device."}</span>
            </div>
          )}
          {track === "upload" && (
            <p style={{ ...muted, marginTop: 8 }}>Use only music you have the right to share. Instagram may mute reels with copyrighted songs.</p>
          )}
          <input ref={songRef} type="file" accept="audio/*" hidden onChange={e => {
            const f = e.target.files?.[0];
            if (f) { setSongFile(f); setTrack("upload"); }
            e.target.value = "";
          }} />
          {items.some(i => i.kind === "video") && (
            <div style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 10 }}>
              <Switch checked={keepClipSound} onChange={setKeepClipSound} label="Keep the sound from videos" />
              <span style={{ fontSize: 14, color: "var(--yd-text)" }}>Keep the sound from videos</span>
              <span style={muted}>(music goes quieter while they play)</span>
            </div>
          )}
        </section>
        {!items.length && (
          <p style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}>
            <ImageIcon size={14} aria-hidden /> Photos and videos stay on this device; only the finished reel is saved.
          </p>
        )}
      </fieldset>
      {!isPhone && preview}
    </div>
  );
}

const arrowBtn = disabled => ({
  width: 26, height: 26, borderRadius: 13, border: 0, background: "rgba(0,0,0,0.6)", color: "#fff",
  display: "flex", alignItems: "center", justifyContent: "center", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.3 : 1,
});
