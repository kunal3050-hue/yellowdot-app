/**
 * LiveClassrooms.jsx — CCTV (/cctv). One box per camera; a camera plays only
 * after its own play button is pressed, never by opening the page. Setting the
 * cameras up is a second screen for the developer only.
 */
import { useCallback, useEffect, useState } from "react";
import { Settings } from "lucide-react";
import { Button, EmptyState, PageHeader } from "../../components/ui";
import { useAuth } from "../../contexts/AuthContext";
import useNow from "../../hooks/useNow";
import cctvService from "../../services/cctvService";
import CameraTile from "./CameraTile";
import LastViewed from "./LastViewed";
import ParentViewing from "./ParentViewing";
import SetupCameras from "./SetupCameras";
import { cctvError, CONFIGURE_ROLES, LOG_ROLES, schoolNow, TEST_ROLES } from "./cctvMeta";
import "./cctv.css";

const AWAY_MS = 60_000;

/** Runs `onAway` once this tab has been in the background for a minute. */
function useAway(onAway) {
  useEffect(() => {
    let timer;
    const onChange = () => {
      clearTimeout(timer);
      if (document.hidden) timer = setTimeout(onAway, AWAY_MS);
    };
    document.addEventListener("visibilitychange", onChange);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onChange); };
  }, [onAway]);
}

export default function LiveClassrooms() {
  const { currentUser } = useAuth();
  const role = currentUser?.role || "";
  const canConfigure = CONFIGURE_ROLES.has(role);
  const now = schoolNow(useNow(30_000));

  const [cameras, setCameras] = useState(null);
  const [error, setError]     = useState("");
  const [setup, setSetup]     = useState(false);
  const [bigId, setBigId]     = useState(null);
  const [states, setStates]   = useState({});
  const [playing, setPlaying] = useState(() => new Set());   // cameras whose play button was pressed

  const load = useCallback(() => cctvService.getCameras()
    .then(list => { setCameras(Array.isArray(list) ? list : []); setError(""); })
    .catch(e => setError(cctvError(e, "Could not load the cameras."))), []);
  useEffect(() => { load(); }, [load]);

  const onState = useCallback((id, s) => setStates(all => (all[id] === s ? all : { ...all, [id]: s })), []);

  const play = id => setPlaying(ids => new Set(ids).add(id));
  const stop = id => {
    setPlaying(ids => new Set([...ids].filter(x => x !== id)));
    setBigId(big => (big === id ? null : big));
  };
  // Leaving the pictures stops them; coming back never starts them again.
  const stopAll = useCallback(() => { setPlaying(new Set()); setBigId(null); }, []);
  useAway(stopAll);

  if (setup && canConfigure) {
    return <SetupCameras cameras={cameras || []} today={now.day} onChanged={load} onBack={() => setSetup(false)} />;
  }

  const live = (cameras || []).filter(c => states[c.cameraId] === "live").length;
  const count = cameras?.length || 0;

  return (
    <div className="cv">
      <PageHeader
        title="Live classrooms"
        subtitle={!count ? "" : playing.size ? `${live} of ${count} ${count === 1 ? "camera" : "cameras"} live` : "Press play to watch a camera"}
        actions={canConfigure && count > 0 && (
          <Button variant="outline" size="sm" leftIcon={<Settings size={14} />} onClick={() => { stopAll(); setSetup(true); }}>Set up cameras</Button>
        )}
      />

      {error && !cameras && <EmptyState variant="error" title="Cameras did not load" description={error} action={{ label: "Try again", onClick: load, variant: "outline" }} />}
      {!cameras && !error && <ul className="cv-wall" aria-hidden="true">{[1, 2, 3, 4].map(i => <li key={i} className="cv-tile cv-tile--ghost" />)}</ul>}
      {cameras && !count && (
        <EmptyState
          icon="📷" title="No cameras to watch"
          description={canConfigure ? "Add your first camera to see the classroom here." : TEST_ROLES.has(role)
            ? "No camera is set up for this school yet. KUE BOXS sets cameras up for you."
            : "Your login cannot watch any camera."}
          action={canConfigure ? { label: "Set up cameras", onClick: () => setSetup(true) } : undefined}
        />
      )}

      {count > 0 && (
        <ul className={`cv-wall${bigId ? " cv-wall--big" : ""}${count === 1 ? " cv-wall--one" : ""}`}>
          {cameras.map(cam => (
            <CameraTile
              key={cam.cameraId} cam={cam} now={now}
              playing={playing.has(cam.cameraId)} onPlay={() => play(cam.cameraId)} onStop={() => stop(cam.cameraId)}
              big={bigId === cam.cameraId} onPick={() => setBigId(id => (id === cam.cameraId ? null : cam.cameraId))}
              onState={onState} canTest={TEST_ROLES.has(role)} canConfigure={canConfigure}
            />
          ))}
        </ul>
      )}

      {count > 0 && (canConfigure || LOG_ROLES.has(role)) && (
        <div className="cv-cards">
          {canConfigure && <ParentViewing />}
          {LOG_ROLES.has(role) && <LastViewed myId={currentUser?.userId || currentUser?.uid} />}
        </div>
      )}
    </div>
  );
}
