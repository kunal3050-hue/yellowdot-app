/**
 * SlideEditor.jsx — change one photo or video in the reel
 * ─────────────────────────────────────────────────────────────────────
 * Caption, sticker, filter, how the slide comes in and, for a video, which
 * part plays. A small preview beside the controls shows the slide as it will
 * be in the reel (it has its own, so it also works on a phone, where the main
 * preview is far up the page).
 */
import { useEffect, useRef, useState } from "react";
import { X, ChevronLeft, ChevronRight, Scissors, RotateCcw, Copy } from "lucide-react";
import { Button, Input } from "../../components/ui";
import { CAPTION_MAX, FILTERS, TRANSITIONS, STICKERS, STICKER_CORNERS } from "./effects";
import { clipRange } from "./reelEngine";
import { CLIP_MAX_SEC, CLIP_MIN_SEC } from "./templates";

const label = { fontSize: 13, fontWeight: 600, color: "var(--yd-text)", margin: "0 0 6px" };
const muted = { color: "var(--yd-text-muted)", fontSize: 12, margin: 0 };
const chip = on => ({
  padding: "6px 11px", borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: "pointer",
  border: on ? "1.5px solid var(--yd-yellow-dark, #E0A800)" : "1px solid var(--yd-border)",
  background: on ? "var(--yd-yellow-pale, #FFF8DB)" : "var(--yd-surface, #fff)", color: "var(--yd-text)",
});
const fmt = s => `${s.toFixed(1)}s`;

export default function SlideEditor({ item, index, total, drawPreview, onChange, onApplyFilterToAll, onPrev, onNext, onClose, isPhone }) {
  const edit = item.edit;
  const set = patch => onChange({ ...edit, ...patch });
  const canvasRef = useRef(null);
  const clipRef = useRef(null);
  const [clipTime, setClipTime] = useState(0);

  // redraw the small preview whenever this slide changes
  useEffect(() => {
    if (canvasRef.current) drawPreview(canvasRef.current, index);
  }, [drawPreview, index, item]);

  const range = item.kind === "video" ? clipRange(item) : null;
  const setStart = t => {
    const start = Math.max(0, Math.min(t, item.duration - CLIP_MIN_SEC));
    let end = edit.trimEnd != null ? edit.trimEnd : item.duration;
    if (end - start > CLIP_MAX_SEC) end = start + CLIP_MAX_SEC;
    if (end - start < CLIP_MIN_SEC) end = Math.min(item.duration, start + CLIP_MIN_SEC);
    set({ trimStart: start, trimEnd: end });
  };
  const setEnd = t => {
    const end = Math.max(CLIP_MIN_SEC, Math.min(t, item.duration));
    let start = edit.trimStart || 0;
    if (end - start > CLIP_MAX_SEC) start = end - CLIP_MAX_SEC;
    if (end - start < CLIP_MIN_SEC) start = Math.max(0, end - CLIP_MIN_SEC);
    set({ trimStart: start, trimEnd: end });
  };
  const playPart = () => {
    const v = clipRef.current;
    if (!v || !range) return;
    v.currentTime = range.start;
    v.play().catch(() => {});
    const stopAt = () => { if (v.currentTime >= range.end) { v.pause(); v.removeEventListener("timeupdate", stopAt); } };
    v.addEventListener("timeupdate", stopAt);
  };

  return (
    <div style={{ marginTop: 14, border: "1.5px solid var(--yd-yellow-dark, #E0A800)", borderRadius: 12, padding: 14, background: "var(--yd-bg-page, #fafafa)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <strong style={{ fontSize: 14, color: "var(--yd-text)", flex: 1 }}>Slide {index + 1} of {total}</strong>
        <button type="button" onClick={onPrev} disabled={index === 0} aria-label="Previous slide" style={navBtn(index === 0)}><ChevronLeft size={16} aria-hidden /></button>
        <button type="button" onClick={onNext} disabled={index === total - 1} aria-label="Next slide" style={navBtn(index === total - 1)}><ChevronRight size={16} aria-hidden /></button>
        <button type="button" onClick={onClose} aria-label="Close slide editor" style={navBtn(false)}><X size={16} aria-hidden /></button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isPhone ? "1fr" : "150px minmax(0,1fr)", gap: 16, alignItems: "start" }}>
        <canvas ref={canvasRef} width={360} height={640} aria-label={`Preview of slide ${index + 1}`}
          style={{ width: isPhone ? 150 : "100%", aspectRatio: "9 / 16", borderRadius: 10, background: "#000", justifySelf: isPhone ? "center" : "stretch", boxShadow: "var(--yd-shadow-sm, none)" }} />

        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <Input
            label="Caption"
            value={edit.caption}
            maxLength={CAPTION_MAX}
            placeholder="Painting with our fingers!"
            onChange={e => set({ caption: e.target.value })}
            hint={`${edit.caption.length}/${CAPTION_MAX}. Avoid children's full names.`}
          />

          <div>
            <p style={label}>Sticker</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <button type="button" style={chip(!edit.sticker)} onClick={() => set({ sticker: "" })} aria-pressed={!edit.sticker}>None</button>
              {STICKERS.map(s => (
                <button key={s} type="button" style={{ ...chip(edit.sticker === s), fontSize: 18, padding: "2px 8px" }} onClick={() => set({ sticker: s })} aria-pressed={edit.sticker === s} aria-label={`Sticker ${s}`}>{s}</button>
              ))}
            </div>
            {edit.sticker && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {STICKER_CORNERS.map(c => (
                  <button key={c.id} type="button" style={chip(edit.stickerCorner === c.id)} onClick={() => set({ stickerCorner: c.id })} aria-pressed={edit.stickerCorner === c.id}>{c.name}</button>
                ))}
              </div>
            )}
          </div>

          <div>
            <p style={label}>Filter</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {FILTERS.map(f => (
                <button key={f.id} type="button" style={chip(edit.filter === f.id)} onClick={() => set({ filter: f.id })} aria-pressed={edit.filter === f.id}>{f.name}</button>
              ))}
            </div>
            {total > 1 && (
              <Button variant="ghost" size="sm" leftIcon={<Copy size={13} />} onClick={() => onApplyFilterToAll(edit.filter)} style={{ marginTop: 6 }}>
                Use this filter on every slide
              </Button>
            )}
          </div>

          <div>
            <p style={label}>How this slide comes in</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {TRANSITIONS.map(t => (
                <button key={t.id} type="button" style={chip(edit.transition === t.id)} onClick={() => set({ transition: t.id })} aria-pressed={edit.transition === t.id}>{t.name}</button>
              ))}
            </div>
          </div>

          {item.kind === "video" && (
            <div>
              <p style={{ ...label, display: "flex", gap: 6, alignItems: "center" }}><Scissors size={14} aria-hidden /> Which part plays</p>
              <video
                ref={clipRef}
                src={item.url}
                controls
                playsInline
                muted
                onTimeUpdate={e => setClipTime(e.currentTarget.currentTime)}
                style={{ width: "100%", maxWidth: 320, maxHeight: 260, borderRadius: 8, background: "#000", display: "block" }}
              />
              <p style={{ ...muted, marginTop: 6 }}>
                Plays {fmt(range.start)} to {fmt(range.end)} ({fmt(range.end - range.start)} of {fmt(item.duration)}). At most {CLIP_MAX_SEC} seconds.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                <Button size="sm" variant="outline" onClick={() => setStart(clipTime)}>Start at {fmt(clipTime)}</Button>
                <Button size="sm" variant="outline" onClick={() => setEnd(clipTime)} disabled={clipTime <= range.start}>End at {fmt(clipTime)}</Button>
                <Button size="sm" variant="secondary" onClick={playPart}>Play this part</Button>
                <Button size="sm" variant="ghost" leftIcon={<RotateCcw size={13} />} onClick={() => set({ trimStart: 0, trimEnd: null })}>Reset</Button>
              </div>
              <p style={{ ...muted, marginTop: 6 }}>Play or drag the video to a moment, then tap Start or End.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const navBtn = disabled => ({
  width: 32, height: 32, borderRadius: 8, border: "1px solid var(--yd-border)", background: "var(--yd-surface, #fff)",
  display: "flex", alignItems: "center", justifyContent: "center", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.35 : 1, color: "var(--yd-text)",
});
