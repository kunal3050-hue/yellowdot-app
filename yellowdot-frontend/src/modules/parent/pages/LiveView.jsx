/**
 * LiveView.jsx — Parent Module · Live Camera View
 *
 * Auto-starts on mount. Auto-reconnects on stream drop with exponential
 * backoff (5 s → 30 s max). Permanent access errors (403 with a known
 * reason) stop the retry loop and show a friendly message.
 *
 * Token TTL is 120 s; refreshes every 90 s automatically.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import cctvService from "../../../services/cctvService";
import { createTokenLoader, withStreamToken } from "../../../services/hlsStreamToken";
import useParentProfile from "../hooks/useParentProfile";
import { colors, spacing, radius, shadows, touchTarget, typography } from "../theme";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n";

const REFRESH_INTERVAL_MS = 90_000; // token refresh (30 s before 120 s TTL)
const RETRY_BASE_MS       = 5_000;  // first retry delay
const RETRY_MAX_MS        = 30_000; // cap on retry delay
const MAX_RETRIES         = 6;      // ~2 min of backoff, then stop and show why

/**
 * Should this failure be retried?
 *
 * Retry ONLY genuinely transient conditions. This used to be the other way
 * round — an allow-list of "permanent" reasons, everything else retried — which
 * meant any reason the list didn't know about (and any response with no `reason`
 * at all) span forever behind "Reconnecting…" with its message discarded. The
 * server's reason vocabulary is larger than any list kept in sync by hand, so
 * the DEFAULT has to be "stop and show", not "retry".
 *
 * Every 4xx is a decision — authorization, presence, scheduling, configuration —
 * that will not change inside a 2-minute retry window. A 503 here means the
 * streaming engine isn't deployed, which needs a release, not a retry.
 */
function isRetryable(err) {
  const status = err?.response?.status;
  if (status == null) return true;   // no response — offline / DNS / dropped connection
  if (status === 429) return true;   // rate-limited — backoff is exactly the fix
  if (status === 503) return false;  // ENGINE_NOT_PROVISIONED — needs a deploy
  return status >= 500;              // 500 / 502 / 504 — transient server or proxy
}

// ── Error reason → friendly message ─────────────────────────────────
function friendlyError(err) {
  if (!err) return i18n.t("parent:live.err.connect");
  const r = err.reason || "";
  const m = err.message || err.error || "";
  if (r === "parent-cctv-disabled" || r === "master-switch-off") return i18n.t("parent:live.err.disabled");
  if (r === "outside-hours" || r === "not-school-hours")          return i18n.t("parent:live.err.hours");
  if (r === "outside-school-hours")                               return i18n.t("parent:live.err.hours");
  if (r === "child-not-present" || r === "not-checked-in")        return i18n.t("parent:live.err.notCheckedIn");
  if (r === "child-checked-out")                                  return i18n.t("parent:live.err.checkedOut");
  if (r === "no-camera-in-classroom" || r === "no-camera")        return i18n.t("parent:live.err.noCamera");
  if (r === "no-active-slot")                                      return i18n.t("parent:live.err.noSlot");
  if (r === "not-linked" || r === "no-linked-child")              return i18n.t("parent:live.err.notLinked");
  if (r === "child-missing")                                      return i18n.t("parent:live.err.childMissing");
  // Reasons the resolver can return that previously had no message at all —
  // they reached the retry branch and were never rendered.
  if (r === "not-child-classroom")                                return i18n.t("parent:live.err.notClassroom");
  if (r === "different-center" || r === "different-school")        return i18n.t("parent:live.err.differentSchool");
  if (r === "camera-unavailable" || r === "camera-off")                       return i18n.t("parent:live.err.unavailable");
  if (r === "not-parent")                                         return i18n.t("parent:live.err.notParent");
  if (r === "engine-not-provisioned" || m.includes("ENGINE_NOT_PROVISIONED")) return i18n.t("parent:live.err.notProvisioned");
  // Never surface a raw server exception to a parent.
  if (r === "server-error")                                       return i18n.t("parent:live.err.serverError");
  if (m) return m;
  return i18n.t("parent:live.err.fallback");
}

function errIcon(reason) {
  if (!reason) return "📷";
  if (reason === "child-not-present" || reason === "not-checked-in") return "🏠";
  if (reason === "child-checked-out")                                 return "🏠";
  if (reason === "outside-hours" || reason === "outside-school-hours" || reason === "not-school-hours") return "🕐";
  if (reason === "no-camera-in-classroom" || reason === "no-camera")  return "📷";
  if (reason === "parent-cctv-disabled" || reason === "master-switch-off") return "🔒";
  return "⚠️";
}

// ── Camera label ─────────────────────────────────────────────────────
// Names are typed by staff, so "cam 01", "CAm 07" and "Cam 9" all turn up.
// Bare numbered names read as "Camera 1"; a real name ("Play Area") is kept.
function cameraLabel(cam) {
  const name = (cam?.cameraName || "").trim();
  const numbered = name.match(/^cam(?:era)?[\s._-]*0*(\d+)$/i);
  if (numbered) return i18n.t("parent:live.cameraN", { n: numbered[1] });
  return name || i18n.t("parent:live.camera");
}

// Reasons that hold for every camera, so switching camera changes nothing.
const CHILD_WIDE_REASONS = new Set([
  "parent-cctv-disabled", "master-switch-off",
  "outside-hours", "not-school-hours", "outside-school-hours",
  "child-not-present", "not-checked-in", "child-checked-out",
  "not-linked", "no-linked-child", "child-missing", "not-parent",
  "engine-not-provisioned",
]);

// ── Main component ───────────────────────────────────────────────────

export default function LiveView() {
  const { t } = useTranslation("parent");
  const frameRef     = useRef(null); // the video and its overlays — what goes full screen
  const videoRef     = useRef(null);
  const hlsRef       = useRef(null);
  const refreshTimer = useRef(null);
  const retryTimer   = useRef(null);
  const sessionRef   = useRef(null);
  const tokenRef     = useRef(null); // current stream token — read per HLS request
  const retryCount   = useRef(0);
  const runRef       = useRef(0);    // goes up on every stop, so a token still on its way cannot start video
  const activeCamRef = useRef(null); // mirrors activeCam for use inside callbacks

  // Camera list
  const [cameras,   setCameras]   = useState([]);
  const [classroom, setClassroom] = useState("");
  const [activeCam, setActiveCam] = useState(null);

  // The server streams the account's linked child. With one child that is
  // certainly the one named here; with siblings it may not be, so say "your child".
  const { children } = useParentProfile();
  const childFirst = children?.length === 1
    ? (children[0].studentName || "").trim().split(" ")[0]
    : "";
  const childRef = childFirst || t("medication.yourChild");

  // Player state: "opening" (camera list) | "idle" (waiting for the play button)
  //             | "loading" | "live" | "reconnecting" | "error"
  // Nothing plays until the parent presses play: not on opening the page, and
  // not on choosing another camera.
  const [status,  setStatus]  = useState("opening");
  const [errInfo, setErrInfo] = useState(null);

  // ── Teardown ─────────────────────────────────────────────────────
  const destroyPlayer = useCallback(() => {
    runRef.current += 1;
    clearTimeout(refreshTimer.current);
    clearTimeout(retryTimer.current);
    if (hlsRef.current) { try { hlsRef.current.destroy(); } catch {} hlsRef.current = null; }
    const v = videoRef.current;
    if (v) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch {} }
  }, []);

  // Always-current handle on startStream, which is defined further down.
  // `startStream` depends on `scheduleRetry`, and `scheduleRetry` has to be
  // able to call `startStream` back — this ref is what breaks that cycle.
  //
  // Declared up here, above both of them, so neither reads the binding before
  // it exists, and initialized to null rather than useRef(startStream): seeding
  // a ref with a value and then reassigning .current in an effect is exactly
  // what react-hooks/immutability rejects, and the seed was dead anyway because
  // the effect below overwrites it on every commit.
  const startStreamRef = useRef(null);

  // ── Schedule auto-retry (exponential backoff) ─────────────────────
  const scheduleRetry = useCallback((camId) => {
    clearTimeout(retryTimer.current);
    const delay = Math.min(RETRY_BASE_MS * Math.pow(1.5, retryCount.current), RETRY_MAX_MS);
    retryTimer.current = setTimeout(() => {
      retryCount.current += 1;
      // startStream is defined below but captured via ref to avoid circular deps
      startStreamRef.current?.(camId);
    }, delay);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Attach HLS ───────────────────────────────────────────────────
  const attachHls = useCallback((url, camId) => {
    const video = videoRef.current;
    if (!video) return;
    // Destroy old instance but keep retry state
    clearTimeout(refreshTimer.current);
    if (hlsRef.current) { try { hlsRef.current.destroy(); } catch {} hlsRef.current = null; }
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch {}

    if (Hls.isSupported()) {
      // Every request hls.js makes — variant playlist, init segment, each media
      // segment — has to carry the stream token, because MediaMTX authorizes all
      // of them through our auth hook. Relative URL resolution inside a playlist
      // drops the query string, so the token cannot ride on the manifest URL alone.
      const hls = new Hls({
        lowLatencyMode: true,
        backBufferLength: 10,
        loader: createTokenLoader(() => tokenRef.current),
      });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play?.().catch(() => {});
      });
      // The retry budget resets on BUFFERED MEDIA, not on a parsed manifest.
      // A parsed manifest proves only that the FIRST request was authorized:
      // when the playlist loads but every segment after it fails, resetting
      // here put the page in an endless manifest-ok / segment-fail loop that
      // showed "Reconnecting…" forever and never reached the error state --
      // which is exactly what a parent reports as "it just keeps buffering".
      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        retryCount.current = 0;
        setStatus("live");
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data?.fatal) {
          if (hlsRef.current) { try { hlsRef.current.destroy(); } catch {} hlsRef.current = null; }
          if (retryCount.current < MAX_RETRIES) {
            setStatus("reconnecting");
            scheduleRetry(camId);
          } else {
            destroyPlayer();
            setStatus("error");
            setErrInfo({ message: i18n.t("parent:live.dropping") });
          }
        }
      });
      hlsRef.current = hls;
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Native HLS (iOS Safari): the player fetches segments itself, so the
      // token can only ride on the URL we hand it — MediaMTX carries the
      // authorization forward on its own session cookie from there.
      video.src = url;
      video.onplaying = () => { retryCount.current = 0; setStatus("live"); };
      video.play?.().catch(() => {});
    } else {
      setStatus("error");
      setErrInfo({ message: i18n.t("parent:live.cannotPlay") });
    }
  }, [scheduleRetry, destroyPlayer]);

  // ── Fetch token + start/refresh stream ───────────────────────────
  const startStream = useCallback(async (camId) => {
    const run = runRef.current;
    setErrInfo(null);
    try {
      const r = await cctvService.parentLiveToken(camId || null);
      if (run !== runRef.current) return;   // stopped, or another camera chosen, meanwhile
      sessionRef.current = r.sessionId;
      if (r.classroom && !classroom) setClassroom(r.classroom);

      // NOTE: retryCount is deliberately NOT reset here. A successful token
      // fetch only proves auth/scheduling succeeded, not that the stream is
      // actually playing -- resetting on this signal wiped out the retry
      // budget on every cycle of an ongoing stream-level failure, before the
      // fatal-error handler in attachHls() could ever accumulate toward its
      // cap. The real "we're actually playing" signal is Hls.Events.FRAG_BUFFERED
      // (media in the buffer, not just an authorized manifest), which is where
      // the reset now happens.

      // Token first: the loader installed on the live player reads this ref on
      // every request, so a rotation reaches the stream without a re-attach.
      tokenRef.current = r.token;
      const url = withStreamToken(r.hlsUrl, r.token);

      // Only (re)build the player when there isn't one running. This call is
      // also the 90-second token refresh, and tearing the player down on every
      // refresh restarted the stream -- and the buffering -- every 90 seconds.
      if (!hlsRef.current || !Hls.isSupported()) {
        attachHls(url, camId || r.cameraId);
      }
      // Status stays "loading"/"reconnecting" until media is actually buffered
      // (FRAG_BUFFERED / onplaying above) -- a token is not a picture.

      // Schedule token refresh before TTL expires. Goes through the ref rather
      // than naming startStream inside its own body: the self-reference read a
      // binding that is not initialized until this useCallback returns, and it
      // pinned the timer to the startStream from the render that armed it. The
      // ref always holds the current one.
      refreshTimer.current = setTimeout(
        () => startStreamRef.current?.(camId || r.cameraId),
        REFRESH_INTERVAL_MS
      );
    } catch (e) {
      if (run !== runRef.current) return;
      const info = e?.response?.data || { message: i18n.t("parent:live.streamFailed") };

      if (isRetryable(e) && retryCount.current < MAX_RETRIES) {
        // Transient — keep retrying, but hold on to `info` so that if we do give
        // up, the final error state can still explain what went wrong.
        setStatus("reconnecting");
        setErrInfo(info);
        scheduleRetry(camId || activeCamRef.current?.cameraId || null);
      } else {
        // Permanent, or we've exhausted the retry budget — stop and say why.
        destroyPlayer();
        setStatus("error");
        setErrInfo(info);
      }
    }
  }, [attachHls, destroyPlayer, scheduleRetry, classroom]);

  // Keep the ref declared above pointing at the current startStream.
  useEffect(() => { startStreamRef.current = startStream; }, [startStream]);

  // ── Load camera list on mount ─────────────────────────────────────
  const loadCameras = useCallback(() => {
    const run = runRef.current;
    const failed = info => { setStatus("error"); setErrInfo(info); };
    return cctvService.parentCameras().then(r => {
      if (run !== runRef.current) return;
      const cams = r.cameras || [];
      setCameras(cams);
      if (r.classroom) setClassroom(r.classroom);
      const first = cams[0] || null;
      setActiveCam(first);
      activeCamRef.current = first;
      if (first) setStatus("idle");
      else failed({ reason: "no-camera", message: i18n.t("parent:live.err.noCamera") });
    }).catch(e => {
      if (run === runRef.current) failed(e?.response?.data || { message: i18n.t("parent:live.camerasFailed") });
    });
  }, []);
  useEffect(() => {
    loadCameras();
    return destroyPlayer;
  }, [loadCameras, destroyPlayer]);

  // ── Play / stop ───────────────────────────────────────────────────
  const play = () => { retryCount.current = 0; setStatus("loading"); startStream(activeCam.cameraId); };
  const stop = () => { destroyPlayer(); setErrInfo(null); setStatus("idle"); };
  const checkAgain = () => {
    if (activeCam) play();
    else { setErrInfo(null); setStatus("opening"); loadCameras(); }
  };

  // ── Switch camera ─────────────────────────────────────────────────
  const switchCam = useCallback((cam) => {
    if (cam.cameraId === activeCam?.cameraId) return;
    setActiveCam(cam);
    activeCamRef.current = cam;
    destroyPlayer();
    setErrInfo(null);
    setStatus("idle");
  }, [activeCam, destroyPlayer]);

  // ── Full screen ───────────────────────────────────────────────────
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(!!frameRef.current && document.fullscreenElement === frameRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const frame = frameRef.current;
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); return; }
      if (frame?.requestFullscreen) {
        await frame.requestFullscreen();
        // Turn the picture sideways where the phone allows it (not on desktop).
        await window.screen?.orientation?.lock?.("landscape");
      } else {
        videoRef.current?.webkitEnterFullscreen?.(); // iPhone: only the video itself can
      }
    } catch { /* refused by the browser — the picture simply stays as it is */ }
  }, []);

  const reason = errInfo?.reason || "";
  const isReconnecting = status === "reconnecting";
  const isLoading      = status === "loading";

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>

      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: spacing.md }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("modules.liveCamera")}</h1>
          {classroom && (
            <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>{classroom}</p>
          )}
        </div>
        {status === "live" && (
          <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 6, padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}` }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: colors.danger, animation: "yd-pulse 1.5s ease-in-out infinite" }} />
            <span style={{ fontSize: typography.size.xs, fontWeight: typography.weight.bold, color: colors.dangerStrong, letterSpacing: "0.05em" }}>{t("live.live")}</span>
          </div>
        )}
      </header>

      {/* Camera picker — only shown when multiple cameras. A grid, so every
          camera is in view instead of running off the side of the screen. */}
      {cameras.length > 1 && !(status === "error" && CHILD_WIDE_REASONS.has(reason)) && (
        <section>
          <h2 style={{ ...typography.caption, fontWeight: typography.weight.bold, color: colors.text.secondary, margin: `0 0 ${spacing.sm}px` }}>{t("live.cameras")}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: spacing.sm }}>
            {cameras.map(cam => {
              const sel = cam.cameraId === activeCam?.cameraId;
              return (
                <button key={cam.cameraId} type="button" onClick={() => switchCam(cam)} aria-pressed={sel} style={{
                  minHeight: touchTarget.min, minWidth: 0, padding: `${spacing.xs}px ${spacing.sm}px`,
                  borderRadius: radius.md, cursor: "pointer", overflowWrap: "anywhere",
                  fontSize: 14, lineHeight: 1.3, fontWeight: sel ? typography.weight.bold : typography.weight.medium,
                  border: `1.5px solid ${sel ? colors.yellow500 : colors.surface.border}`,
                  background: sel ? colors.yellow100 : colors.surface.card,
                  color: sel ? colors.text.onYellow : colors.text.secondary,
                }}>
                  {cameraLabel(cam)}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Video player. Small corners and "contain": the recorder prints the time
          and camera name at the edges, and rounder corners or a crop cut them off. */}
      <div ref={frameRef} style={{
        position: "relative", overflow: "hidden", background: "#0F172A",
        ...(fullscreen
          ? { width: "100%", height: "100%" }
          : { aspectRatio: "16/9", borderRadius: radius.md, boxShadow: shadows.card }),
      }}>
        <video
          ref={videoRef}
          style={{ width: "100%", height: "100%", display: "block", objectFit: "contain" }}
          playsInline muted controls={false}
        />

        {status === "opening" && <div style={overlayStyle}><Spinner /></div>}

        {status === "idle" && (
          <div style={overlayStyle}>
            <button type="button" onClick={play} aria-label={t("live.pressPlay")} style={{
              width: 68, height: 68, padding: 0, border: "none", borderRadius: "50%", cursor: "pointer",
              background: colors.yellow500, color: "#0F172A", display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <svg viewBox="0 0 24 24" width={28} height={28} fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </button>
            <span aria-hidden="true" style={{ color: "#CBD5E1", fontSize: typography.size.sm, marginTop: spacing.sm }}>{t("live.pressPlay")}</span>
          </div>
        )}

        {(isLoading || isReconnecting) && (
          <div style={overlayStyle} role="status">
            <Spinner />
            <span style={{ color: "#94A3B8", fontSize: typography.size.sm, marginTop: spacing.sm }}>
              {isReconnecting ? t("live.reconnecting") : t("live.connecting")}
            </span>
          </div>
        )}

        {status === "error" && (
          <div style={overlayStyle}>
            <div style={{ fontSize: 40, marginBottom: spacing.sm }}>{errIcon(reason)}</div>
            <div style={{ color: "#F1F5F9", fontSize: typography.size.base, fontWeight: typography.weight.semibold, textAlign: "center", padding: `0 ${spacing.xl}px`, lineHeight: 1.5 }}>
              {friendlyError(errInfo)}
            </div>
          </div>
        )}

        {/* Top right: the only corner the recorder leaves empty. */}
        {(status === "live" || fullscreen) && (
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? t("live.exitFullscreen") : t("live.fullscreen")}
            style={{
              position: "absolute", top: spacing.xs, right: spacing.xs,
              width: touchTarget.min, height: touchTarget.min, padding: 0, border: "none", background: "none", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            <span style={{ width: 34, height: 34, borderRadius: radius.sm, background: "rgba(15,23,42,0.6)", color: colors.white, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <FullscreenIcon exit={fullscreen} />
            </span>
          </button>
        )}
      </div>

      {/* Below the picture, not on it: the recorder prints along its edges. */}
      {(status === "live" || isLoading || isReconnecting) && (
        <button type="button" onClick={stop} style={{
          alignSelf: "center", minHeight: touchTarget.min, minWidth: 120, padding: `0 ${spacing.lg}px`, display: "flex", alignItems: "center", justifyContent: "center", gap: spacing.sm,
          border: `1.5px solid ${colors.surface.border}`, borderRadius: radius.md, background: colors.surface.card, color: colors.text.primary,
          fontSize: typography.size.sm, fontWeight: typography.weight.semibold, cursor: "pointer",
        }}>
          <span aria-hidden="true" style={{ width: 11, height: 11, borderRadius: 2, background: "currentColor" }} />{t("live.stop")}
        </button>
      )}

      {/* Manual retry — only for permanent errors, not transient ones */}
      {status === "error" && !["not-linked", "child-missing"].includes(reason) && (
        <div>
          {/* Nothing the parent can fix, so a quiet link, not a big button. */}
          <button
            onClick={checkAgain}
            style={{ display: "block", margin: "0 auto", padding: `${spacing.sm}px ${spacing.md}px`, border: "none", background: "none", color: colors.text.secondary, fontSize: typography.size.sm, fontWeight: typography.weight.semibold, textDecoration: "underline", textUnderlineOffset: 3, cursor: "pointer" }}
          >
            {t("live.checkAgain")}
          </button>
          {(reason === "outside-hours" || reason === "outside-school-hours") && (
            <p style={{ textAlign: "center", fontSize: typography.size.sm, color: colors.text.muted, margin: `${spacing.sm}px 0 0`, padding: `0 ${spacing.xl}px` }}>
              {t("live.opensHours")}
            </p>
          )}
          {(reason === "child-not-present" || reason === "not-checked-in") && (
            <p style={{ textAlign: "center", fontSize: typography.size.sm, color: colors.text.muted, margin: `${spacing.sm}px 0 0`, padding: `0 ${spacing.xl}px` }}>
              {t("live.opensCheckIn", { name: childRef })}
            </p>
          )}
          {reason === "child-checked-out" && (
            <p style={{ textAlign: "center", fontSize: typography.size.sm, color: colors.text.muted, margin: `${spacing.sm}px 0 0`, padding: `0 ${spacing.xl}px` }}>
              {t("live.opensNext", { name: childRef })}
            </p>
          )}
          {reason === "no-active-slot" && (
            <p style={{ textAlign: "center", fontSize: typography.size.sm, color: colors.text.muted, margin: `${spacing.sm}px 0 0`, padding: `0 ${spacing.xl}px` }}>
              {t("live.autoConnect")}
            </p>
          )}
        </div>
      )}

      {status === "live" && (
        <p style={{ margin: 0, textAlign: "center", fontSize: typography.size.sm, color: colors.text.muted, lineHeight: 1.5 }}>
          🔒 {t("live.footer")}
        </p>
      )}
    </div>
  );
}

const overlayStyle = { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" };

function FullscreenIcon({ exit }) {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={exit
        ? "M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6"
        : "M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6"} />
    </svg>
  );
}

function Spinner() {
  return <div style={{ width: 36, height: 36, border: "3px solid rgba(255,255,255,0.15)", borderTop: "3px solid #FBBF24", borderRadius: "50%", animation: "yd-spin 0.8s linear infinite" }} />;
}

if (typeof document !== "undefined" && !document.getElementById("yd-live-kf")) {
  const s = document.createElement("style");
  s.id = "yd-live-kf";
  s.textContent = `@keyframes yd-spin{to{transform:rotate(360deg)}}@keyframes yd-pulse{0%,100%{opacity:1}50%{opacity:0.4}}`;
  document.head.appendChild(s);
}
