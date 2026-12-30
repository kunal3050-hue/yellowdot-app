/**
 * useLiveStream.js — keeps one camera's live picture running in a <video>.
 *
 * Returns "connecting" | "live" | "down" | "off" (live video not set up).
 * "live" means the picture is really moving: a stream that freezes is
 * reconnected, and one that stays down is tried again every minute.
 */
import { useEffect, useState } from "react";
import Hls from "hls.js";
import cctvService from "../../services/cctvService";
import { createTokenLoader, withStreamToken } from "../../services/hlsStreamToken";

const RENEW_MS  = 90_000;    // the server's token lasts 120 seconds
const RETRY_MS  = 4_000;
const REST_MS   = 60_000;
const MAX_TRIES = 3;
const CHECK_MS  = 5_000;
const FROZEN_CHECKS = 4;     // 20 seconds without a new picture

export default function useLiveStream(cameraId, videoRef, play) {
  const [state, setState] = useState("connecting");

  useEffect(() => {
    if (!play) return undefined;
    const video = videoRef.current;
    let over = false, hls = null, token = null, sessionId = null;
    let renewTimer, retryTimer, tries = 0, lastTime = 0, still = 0;

    const detach = () => {
      if (hls) { hls.destroy(); hls = null; }
      video.pause(); video.removeAttribute("src"); video.load();
    };
    const playing = () => { tries = 0; still = 0; setState("live"); };

    const lost = () => {
      if (over) return;
      detach();
      clearTimeout(renewTimer); clearTimeout(retryTimer);
      lastTime = 0; still = 0; tries += 1;
      const rest = tries >= MAX_TRIES;
      if (rest) setState("down"); else setState(s => (s === "down" ? s : "connecting"));
      retryTimer = setTimeout(connect, rest ? REST_MS : RETRY_MS);
    };

    const attach = url => {
      if (Hls.isSupported()) {
        hls = new Hls({ lowLatencyMode: true, backBufferLength: 10, loader: createTokenLoader(() => token) });
        hls.on(Hls.Events.FRAG_BUFFERED, () => { if (video.paused) video.play().catch(() => {}); });
        hls.on(Hls.Events.ERROR, (_e, data) => { if (data?.fatal) lost(); });
        hls.loadSource(withStreamToken(url, token));
        hls.attachMedia(video);
      } else {
        video.src = withStreamToken(url, token);   // iPhone: the browser plays it itself
        video.play().catch(() => {});
      }
    };

    async function connect() {
      try {
        const r = await cctvService.getLiveToken(cameraId, token);
        if (over) { cctvService.stopLive(cameraId, r.sessionId).catch(() => {}); return; }
        token = r.token; sessionId = r.sessionId;
        clearTimeout(renewTimer);
        renewTimer = setTimeout(connect, RENEW_MS);
        if (!hls && !video.getAttribute("src")) attach(r.hlsUrl);
      } catch (e) {
        if (over) return;
        if (e?.response?.data?.error === "ENGINE_NOT_PROVISIONED") setState("off");
        else lost();
      }
    }

    // The picture moving is the only proof that it is live.
    const watch = setInterval(() => {
      if (document.hidden || (!hls && !video.getAttribute("src"))) return;
      if (video.currentTime !== lastTime) { lastTime = video.currentTime; playing(); return; }
      still += 1;
      if (still >= FROZEN_CHECKS) lost();
    }, CHECK_MS);
    const onPlaying = () => playing();
    video.addEventListener("playing", onPlaying);
    connect();

    return () => {
      over = true;
      clearInterval(watch); clearTimeout(renewTimer); clearTimeout(retryTimer);
      video.removeEventListener("playing", onPlaying);
      detach();
      if (sessionId) cctvService.stopLive(cameraId, sessionId).catch(() => {});
      setState("connecting");
    };
  }, [cameraId, play, videoRef]);

  return state;
}
