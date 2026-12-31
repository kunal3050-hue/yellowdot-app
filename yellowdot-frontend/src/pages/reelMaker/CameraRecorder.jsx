/**
 * CameraRecorder.jsx — record short clips straight into the reel
 * ─────────────────────────────────────────────────────────────────────
 * Opens the phone's (or computer's) camera, shows it with the chosen filter
 * and caption as they will look in the reel, and records clips of up to
 * CLIP_MAX_SEC seconds. Each clip goes into the reel with that filter and
 * caption set; both can still be changed in the slide editor.
 *
 * The camera's own picture is recorded (full quality, nothing re-encoded
 * here); the filter and caption are drawn when the reel is made. Nothing
 * leaves the device.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Circle, Square, RefreshCcw, Check, AlertTriangle, Loader2 } from "lucide-react";
import { Modal, Button, Input } from "../../components/ui";
import { FILTERS, CAPTION_MAX, applyFilter, drawCaption } from "./effects";
import { CLIP_MAX_SEC } from "./templates";

const CAMERA_MIMES = ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
const cameraMime = () => CAMERA_MIMES.find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || "";

const chip = on => ({
  padding: "6px 11px", borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: "pointer",
  border: on ? "1.5px solid var(--yd-yellow-dark, #E0A800)" : "1px solid var(--yd-border)",
  background: on ? "var(--yd-yellow-pale, #FFF8DB)" : "var(--yd-surface, #fff)", color: "var(--yd-text)",
});

export default function CameraRecorder({ isOpen, onClose, onClip, tpl, roomLeft }) {
  const [facing, setFacing] = useState("environment");
  const [filter, setFilter] = useState("none");
  const [caption, setCaption] = useState("");
  const [state, setState] = useState("starting");   // starting | ready | recording | saving | error
  const [error, setError] = useState("");
  const [secs, setSecs] = useState(0);
  const [added, setAdded] = useState(0);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const recRef = useRef(null);
  const look = useRef({ filter, caption, tpl });
  useEffect(() => { look.current = { filter, caption, tpl }; }, [filter, caption, tpl]);
  const startedAt = useRef(0);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  }, []);

  // open (or switch) the camera
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    stopStream();
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    }).then(stream => {
      if (cancelled) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;
      const v = videoRef.current;
      v.srcObject = stream;
      v.play().catch(() => {});
      setState("ready");
      setError("");
    }).catch(e => {
      if (cancelled) return;
      setState("error");
      setError(e?.name === "NotAllowedError"
        ? "The camera is blocked. Allow camera and microphone for this site in the browser settings, then open this again."
        : e?.name === "NotFoundError" ? "No camera was found on this device." : "The camera could not be opened. Close other apps using it and try again.");
    });
    return () => { cancelled = true; };
  }, [isOpen, facing, stopStream]);

  // close the camera when the window closes
  useEffect(() => {
    if (isOpen) return undefined;
    stopStream();
    return undefined;
  }, [isOpen, stopStream]);
  useEffect(() => stopStream, [stopStream]);

  // live preview: the camera picture, cropped to 9:16, with the filter and caption
  useEffect(() => {
    if (!isOpen) return undefined;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const v = videoRef.current, c = canvasRef.current;
      if (!v || !c || v.readyState < 2) return;
      const ctx = c.getContext("2d");
      const W = c.width, H = c.height;
      const s = Math.max(W / v.videoWidth, H / v.videoHeight);
      const w = v.videoWidth * s, h = v.videoHeight * s;
      ctx.save();
      if (facing === "user") { ctx.translate(W, 0); ctx.scale(-1, 1); }
      ctx.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
      ctx.restore();
      const { filter: f, caption: cap, tpl: look_ } = look.current;
      applyFilter(ctx, f, W, H);
      if (cap) drawCaption(ctx, W, H, look_, cap, 10);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [isOpen, facing]);

  const finish = useCallback(() => {
    const r = recRef.current;
    if (r && r.state !== "inactive") r.stop();
  }, []);

  // count the seconds and stop at the limit
  useEffect(() => {
    if (state !== "recording") return undefined;
    const i = setInterval(() => {
      const s = (performance.now() - startedAt.current) / 1000;
      setSecs(s);
      if (s >= CLIP_MAX_SEC) finish();
    }, 200);
    return () => clearInterval(i);
  }, [state, finish]);

  function start() {
    const stream = streamRef.current;
    if (!stream) return;
    const mime = cameraMime();
    let rec;
    try {
      rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
    } catch {
      setError("This browser cannot record from the camera. Use the latest Chrome or Safari.");
      return;
    }
    const chunks = [];
    rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    rec.onstop = async () => {
      const duration = (performance.now() - startedAt.current) / 1000;
      setState("saving");
      const type = (rec.mimeType || mime || "video/webm").split(";")[0];
      const ext = type.includes("mp4") ? "mp4" : "webm";
      const file = new File(chunks, `camera-${Date.now()}.${ext}`, { type });
      try {
        await onClip(file, { duration: Math.min(duration, CLIP_MAX_SEC + 0.5), edit: { filter, caption: caption.trim() } });
        setAdded(n => n + 1);
      } catch (e) {
        setError(e?.message || "That clip could not be added.");
      }
      setSecs(0);
      setState(streamRef.current ? "ready" : "starting");
    };
    recRef.current = rec;
    startedAt.current = performance.now();
    rec.start(500);
    setState("recording");
  }

  const full = roomLeft <= 0;

  return (
    <Modal isOpen={isOpen} onClose={() => { if (state !== "recording") onClose(); }} title="Record a clip" footer={null} closeOnBackdrop={false}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <div style={{ position: "relative", width: "100%", maxWidth: 300 }}>
          <canvas ref={canvasRef} width={540} height={960} aria-label="Camera preview"
            style={{ width: "100%", aspectRatio: "9 / 16", borderRadius: 14, background: "#000", display: "block" }} />
          <video ref={videoRef} muted playsInline style={{ display: "none" }} />
          {state === "recording" && (
            <span style={{ position: "absolute", top: 10, left: 10, background: "rgba(220,38,38,0.9)", color: "#fff", fontSize: 13, fontWeight: 700, borderRadius: 999, padding: "4px 10px", display: "flex", gap: 6, alignItems: "center" }}>
              <Circle size={10} fill="#fff" aria-hidden /> {Math.floor(secs)}s / {CLIP_MAX_SEC}s
            </span>
          )}
          {state === "starting" && (
            <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", gap: 6, fontSize: 13 }}>
              <Loader2 size={16} className="animate-spin" aria-hidden /> Opening the camera…
            </span>
          )}
        </div>

        {error && (
          <p role="alert" style={{ fontSize: 13, color: "var(--yd-danger)", display: "flex", gap: 6, alignItems: "flex-start", margin: 0 }}>
            <AlertTriangle size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} /> {error}
          </p>
        )}

        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
            {FILTERS.map(f => (
              <button key={f.id} type="button" style={chip(filter === f.id)} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id} disabled={state === "recording"}>{f.name}</button>
            ))}
          </div>
          <Input label="Caption (optional)" value={caption} maxLength={CAPTION_MAX} onChange={e => setCaption(e.target.value)} placeholder="Our garden visit!" disabled={state === "recording"} />
        </div>

        <div style={{ display: "flex", gap: 8, width: "100%", justifyContent: "center", flexWrap: "wrap" }}>
          {state === "recording" ? (
            <Button variant="danger" leftIcon={<Square size={14} />} onClick={finish}>Stop</Button>
          ) : (
            <Button variant="primary" leftIcon={<Circle size={14} fill="currentColor" />} onClick={start} disabled={state !== "ready" || full}>
              {state === "saving" ? "Adding…" : added ? "Record another" : "Record"}
            </Button>
          )}
          <Button variant="outline" leftIcon={<RefreshCcw size={14} />} onClick={() => setFacing(f => (f === "user" ? "environment" : "user"))} disabled={state === "recording" || state === "saving"}>
            Switch camera
          </Button>
          <Button variant="secondary" leftIcon={<Check size={14} />} onClick={onClose} disabled={state === "recording" || state === "saving"}>Done</Button>
        </div>
        <p style={{ color: "var(--yd-text-muted)", fontSize: 12, margin: 0, textAlign: "center" }}>
          {full ? "The reel is full." : added ? `${added} clip${added === 1 ? "" : "s"} added to the reel.` : `Up to ${CLIP_MAX_SEC} seconds a clip. Hold the phone upright.`}
        </p>
      </div>
    </Modal>
  );
}
