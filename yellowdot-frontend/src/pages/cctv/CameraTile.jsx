/**
 * CameraTile.jsx — one classroom on the live wall. The name sits under the
 * picture, not on it: the recorder prints the time and camera name along the
 * edges, and those must stay readable.
 */
import { useEffect, useRef, useState } from "react";
import { Maximize2, Play, VideoOff } from "lucide-react";
import cctvService from "../../services/cctvService";
import useLiveStream from "./useLiveStream";
import { cctvError, testWords, tileName } from "./cctvMeta";

const WORDS = { live: "Live", connecting: "Connecting", down: "Not connected", off: "Not set up", paused: "Paused", disabled: "Switched off" };

export default function CameraTile({ cam, now, auto, away, big, onPick, onState, canTest }) {
  const videoRef = useRef(null);
  const [asked, setAsked]     = useState(false);
  const [finding, setFinding] = useState(false);
  const [found, setFound]     = useState("");
  const enabled = cam.status === "Active";
  const wanted  = enabled && (auto || asked || big);
  const stream  = useLiveStream(cam.cameraId, videoRef, wanted && !away);
  const state   = !enabled ? "disabled" : !wanted || away ? "paused" : stream;
  const { title, detail } = tileName(cam, now);

  useEffect(() => { onState(cam.cameraId, state); }, [cam.cameraId, state, onState]);

  async function findOut() {
    setFinding(true);
    try {
      const r = await cctvService.verifyCamera({ cameraId: cam.cameraId });
      setFound(r.ok
        ? "The recorder answers and the login works, but no picture is coming. Check that this camera's sub-stream is on and set to H.264."
        : `${testWords(r)}${["config", "credentials", "channel"].includes(r.failedStage) ? " Correct it in Set up cameras." : ""}`);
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
        {state !== "paused" && (
          <button className="cv-pick" onClick={onPick} aria-pressed={big} aria-label={big ? `Make ${title} smaller` : `Enlarge ${title}`} />
        )}
        {state === "connecting" && <div className="cv-over" role="status"><span className="cv-spin" />Connecting</div>}
        {state === "paused" && (
          <button className="cv-over cv-over--play" onClick={() => setAsked(true)}><Play size={22} />{away ? "Paused" : "Watch"}</button>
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
        {big && state === "live" && <button className="cv-full" onClick={fullScreen}><Maximize2 size={15} />Full screen</button>}
      </div>
    </li>
  );
}
