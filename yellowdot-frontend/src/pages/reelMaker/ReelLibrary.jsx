/**
 * ReelLibrary.jsx — the school's finished reels
 * ─────────────────────────────────────────────────────────────────────
 * A grid of covers. Opening one plays it; from there it can be downloaded,
 * renamed (edit) or deleted (delete). Files are private, so covers and videos
 * are fetched with the signed-in token and shown from object URLs.
 */
import { useEffect, useRef, useState } from "react";
import { Film, Play, Download, Pencil, Trash2, Clapperboard, Loader2, Share2 } from "lucide-react";
import { Button, Input, Modal, EmptyState, useToast } from "../../components/ui";
import reelService, { saveBlob, reelFileName, canShareReel, shareReel } from "../../services/reelService";
import { reportError } from "../../services/reportCenterService";
import { templateById } from "./templates";

const muted = { color: "var(--yd-text-muted)", fontSize: 13, margin: 0 };
const fmtSec = s => {
  const r = Math.round(s || 0);
  return r >= 60 ? `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}` : `${r}s`;
};
const fmtDate = iso => {
  try { return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); } catch { return ""; }
};
const fmtMB = b => (b ? `${(b / (1024 * 1024)).toFixed(1)} MB` : "");

export default function ReelLibrary({ reels, can, loading, limits, onChanged, onMake }) {
  const [open, setOpen] = useState(null);
  const posters = usePosters(reels);

  if (loading) {
    return <p style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}><Loader2 size={14} className="animate-spin" aria-hidden /> Loading reels…</p>;
  }
  if (!reels.length) {
    return (
      <EmptyState
        icon={<Film size={28} />}
        title="No reels yet"
        description="Reels you make are kept here, ready to watch and download again."
        variant="first-time"
        action={onMake ? { label: "Make your first reel", onClick: onMake, leftIcon: <Clapperboard size={15} /> } : undefined}
      />
    );
  }

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 16 }}>
        {reels.map(r => {
          const tpl = templateById(r.template);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => setOpen(r)}
              style={{ textAlign: "left", padding: 0, border: "1px solid var(--yd-border)", borderRadius: 14, overflow: "hidden", background: "var(--yd-surface, #fff)", cursor: "pointer" }}
            >
              <div style={{ position: "relative", aspectRatio: "9 / 16", background: `linear-gradient(135deg, ${tpl.bg[0]}, ${tpl.bg[1]})` }}>
                {posters[r.id] && <img src={posters[r.id]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
                <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: 48, height: 48, borderRadius: 24, background: "rgba(0,0,0,0.55)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Play size={20} aria-hidden style={{ marginLeft: 3 }} />
                  </span>
                </span>
                <span style={{ position: "absolute", bottom: 8, right: 8, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 11, fontWeight: 700, borderRadius: 6, padding: "2px 6px" }}>
                  {fmtSec(r.durationSec)}
                </span>
              </div>
              <div style={{ padding: "10px 12px" }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: "var(--yd-charcoal)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.title}</p>
                <p style={{ ...muted, fontSize: 12, marginTop: 2 }}>{fmtDate(r.createdAt)}{r.createdByName ? ` · ${r.createdByName}` : ""}</p>
              </div>
            </button>
          );
        })}
      </div>
      {open && (
        <ReelDialog
          reel={open}
          can={can}
          limits={limits}
          onClose={() => setOpen(null)}
          onChanged={async updated => {
            const d = await onChanged();
            if (updated === null) setOpen(null);
            else if (updated) setOpen(d?.reels?.find(x => x.id === open.id) || null);
          }}
        />
      )}
    </>
  );
}

/** Cover images, fetched once per reel and freed when the list changes. */
function usePosters(reels) {
  const [urls, setUrls] = useState({});
  const cache = useRef({});
  // Each cover is requested once, even when the effect runs twice
  // (StrictMode); the result always lands, since the cache is per mount.
  useEffect(() => {
    for (const r of reels) {
      if (!r.hasPoster || cache.current[r.id] !== undefined) continue;
      cache.current[r.id] = null;
      reelService.poster(r.id).then(b => {
        const url = URL.createObjectURL(b);
        cache.current[r.id] = url;
        setUrls(u => ({ ...u, [r.id]: url }));
      }).catch(() => { delete cache.current[r.id]; });
    }
  }, [reels]);
  useEffect(() => () => Object.values(cache.current).forEach(u => u && URL.revokeObjectURL(u)), []);
  return urls;
}

function ReelDialog({ reel, can, limits, onClose, onChanged }) {
  const { show } = useToast();
  const [video, setVideo] = useState(null);          // { blob, url }
  const [loadError, setLoadError] = useState("");
  const [mode, setMode] = useState("watch");         // watch | edit | delete
  const [title, setTitle] = useState(reel.title);
  const [description, setDescription] = useState(reel.description);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    let url = null;
    reelService.video(reel.id)
      .then(blob => { url = URL.createObjectURL(blob); if (alive) setVideo({ blob, url }); })
      .catch(async e => { if (alive) setLoadError(await reportError(e, "Could not load this reel.")); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [reel.id]);

  async function saveEdit() {
    if (!title.trim()) { show("Give the reel a title.", "warn"); return; }
    setBusy(true);
    try {
      await reelService.update(reel.id, { title: title.trim(), description: description.trim() });
      show("Reel updated.", "success");
      setMode("watch");
      await onChanged(true);
    } catch (e) {
      show(await reportError(e, "Could not update the reel."), "error");
    } finally {
      setBusy(false);
    }
  }

  async function doDelete() {
    setBusy(true);
    try {
      await reelService.remove(reel.id);
      show("Reel deleted.", "success");
      await onChanged(null);
    } catch (e) {
      show(await reportError(e, "Could not delete the reel."), "error");
      setBusy(false);
    }
  }

  const footer = mode === "edit" ? (
    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
      <Button variant="ghost" onClick={() => { setMode("watch"); setTitle(reel.title); setDescription(reel.description); }}>Cancel</Button>
      <Button variant="primary" loading={busy} onClick={saveEdit}>Save</Button>
    </div>
  ) : mode === "delete" ? (
    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
      <Button variant="ghost" onClick={() => setMode("watch")}>Keep it</Button>
      <Button variant="danger" loading={busy} onClick={doDelete}>Delete reel</Button>
    </div>
  ) : (
    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
      {can.delete && <Button variant="ghost" leftIcon={<Trash2 size={15} />} onClick={() => setMode("delete")}>Delete</Button>}
      {can.edit && <Button variant="outline" leftIcon={<Pencil size={15} />} onClick={() => setMode("edit")}>Edit details</Button>}
      {video && canShareReel(video.blob, reel.title, reel.video?.contentType) && (
        <Button variant="primary" leftIcon={<Share2 size={15} />} onClick={async () => {
          try { await shareReel(video.blob, reel.title, reel.description, reel.video?.contentType); }
          catch { show("Sharing did not work on this device. Download the reel and share it from your gallery.", "error"); }
        }}>
          Share
        </Button>
      )}
      <Button variant={video && canShareReel(video.blob, reel.title, reel.video?.contentType) ? "secondary" : "primary"} leftIcon={<Download size={15} />} disabled={!video}
        onClick={() => saveBlob(video.blob, reelFileName(reel.title, reel.video?.contentType))}>
        Download{reel.video?.size ? ` (${fmtMB(reel.video.size)})` : ""}
      </Button>
    </div>
  );

  return (
    <Modal isOpen onClose={onClose} title={reel.title} footer={footer} size="wide">
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ width: 260, maxWidth: "100%", aspectRatio: "9 / 16", borderRadius: 14, overflow: "hidden", background: "#000", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          {video ? (
            <video src={video.url} controls autoPlay playsInline style={{ width: "100%", height: "100%" }} />
          ) : loadError ? (
            <p style={{ color: "#fff", fontSize: 13, padding: 16, textAlign: "center" }}>{loadError}</p>
          ) : (
            <Loader2 size={24} className="animate-spin" color="#fff" aria-label="Loading video" />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 10 }}>
          {mode === "edit" ? (
            <>
              <Input label="Title" value={title} maxLength={limits.titleMax} onChange={e => setTitle(e.target.value)} />
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Short description</span>
                <textarea value={description} maxLength={limits.descriptionMax} rows={4} onChange={e => setDescription(e.target.value)}
                  style={{ font: "inherit", fontSize: 14, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--yd-border)", resize: "vertical" }} />
              </label>
              <p style={muted}>This changes the library details only; the words already in the video stay as they are.</p>
            </>
          ) : mode === "delete" ? (
            <p style={{ margin: 0, fontSize: 14 }}>Delete <strong>{reel.title}</strong> from the library? This cannot be undone. Copies you have already downloaded are not affected.</p>
          ) : (
            <>
              {reel.description && <p style={{ margin: 0, fontSize: 14, whiteSpace: "pre-line", color: "var(--yd-text)" }}>{reel.description}</p>}
              <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 12px", fontSize: 13 }}>
                <dt style={muted}>Look</dt><dd style={{ margin: 0 }}>{templateById(reel.template).name}</dd>
                <dt style={muted}>Music</dt><dd style={{ margin: 0 }}>{reel.musicName || "None"}</dd>
                <dt style={muted}>Length</dt><dd style={{ margin: 0 }}>{fmtSec(reel.durationSec)} · {reel.itemCount} photo{reel.itemCount === 1 ? "" : "s"} and video{reel.itemCount === 1 ? "" : "s"}</dd>
                <dt style={muted}>Made</dt><dd style={{ margin: 0 }}>{fmtDate(reel.createdAt)}{reel.createdByName ? ` by ${reel.createdByName}` : ""}</dd>
                <dt style={muted}>Format</dt><dd style={{ margin: 0 }}>{/mp4/.test(reel.video?.contentType || "") ? "MP4" : "WebM"} · {reel.width}×{reel.height}</dd>
              </dl>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
