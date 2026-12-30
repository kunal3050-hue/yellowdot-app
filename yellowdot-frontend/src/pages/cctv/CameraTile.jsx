/**
 * CameraTile.jsx — one classroom on the live wall. The name sits under the
 * picture, not on it: the recorder prints the time and camera name along the
 * edges, and those must stay readable.
 */
import { useEffect, useRef, useState } from "react";
import { Maximize2, Play, Square, VideoOff } from "lucide-react";
import cctvService from "../../services/cctvService";
import useLiveStream from "./useLiveStream";
import { cctvError, testWords, tileName } from "./cctvMeta";

const WORDS = { live: "Live", connecting: "Connecting", down: "Not connected", off: "Not set up", paused: "Not playing", disabled: "Switched off" };

export default function CameraTile({ cam, now, playing, onPlay, onStop, big, onPick, onState, canTest, canConfigure }) {
  const videoRef = useRef(null);
  const [finding, setFinding] = useState(false);
  const [found, setFound]     = useState("");
  const enabled = cam.status === "Active";
  const stream  = useLiveStream(cam.cameraId, videoRef, enabled && playing);
  const state   = !enabled ? "disabled" : !playing ? "paused" : stream;
  const { title, detail } = tileName(cam, now);

  useEffect(() => { onState(cam.cameraId, state); }, [cam.cameraId, state, onState]);

  async function findOut() {
    setFinding(true);
    try {
      const r = await cctvService.verifyCamera({ cameraId: cam.cameraId });
      setFound(r.ok
        ? "The recorder answers and the login works, but no picture is coming. Check that this camera's sub-stream is on and set to H.264."
        : `${testWords(r)}${["config", "credentials", "channel"].includes(r.failedStage) ? (canConfigure ? " Correct it in Set up cameras." : " KUE BOXS can correct this for you.") : ""}`);
    } catch (e) {
      setFound(cctvError(e, "The camera could not be tested. Try again."));
    } finally { setFinding(false); }
  }

  const fullScreen = () => {
    const v = videoRef.current;
    if (v.requestFullscreen) v.requestFullscreen().catch(() => {});
    else v.webkitEnterFullscreen?.();
  };

  return (
    <li className={`cv-tile${big ? " cv-tile--big" : ""}`}>
      <div className="cv-screen">
        <video ref={videoRef} muted playsInline autoPlay aria-label={`Live picture of ${title}`} className={state === "live" ? undefined : "cv-hide"} />
        {(state === "live" || big) && (
          <button className="cv-pick" onClick={onPick} aria-pressed={big} aria-label={big ? `Make ${title} smaller` : `Enlarge ${title}`} />
        )}
        {state === "connecting" && <div className="cv-over" role="status"><span className="cv-spin" />Connecting</div>}
        {state === "paused" && (
          <div className="cv-over">
            <button className="cv-play" onClick={onPlay} aria-label={`Play ${title}`}><Play size={24} fill="currentColor" /></button>
          </div>
        )}
        {state === "disabled" && <div className="cv-over"><VideoOff size={24} />This camera is switched off</div>}
        {state === "off" && <div className="cv-over"><VideoOff size={24} />Live video is not set up for this school yet</div>}
        {state === "down" && (
          <div className="cv-over">
            <VideoOff size={24} />Camera not connecting
            {found ? <p className="cv-found" role="status">{found}</p>
              : canTest && <button className="cv-link" onClick={findOut} disabled={finding}>{finding ? "Checking, up to 15 seconds" : "Find out why"}</button>}
          </div>
        )}
      </div>
      <div className="cv-cap">
        <div className="cv-names"><b>{title}</b><span>{detail}</span></div>
        <span className={`cv-state cv-state--${state}`}><i />{WORDS[state]}</span>
        {enabled && playing && <button className="cv-full" onClick={onStop} aria-label={`Stop ${title}`}><Square size={13} fill="currentColor" />Stop</button>}
        {big && state === "live" && <button className="cv-full" onClick={fullScreen}><Maximize2 size={15} />Full screen</button>}
      </div>
    </li>
  );
}
