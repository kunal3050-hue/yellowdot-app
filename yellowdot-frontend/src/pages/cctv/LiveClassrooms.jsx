/**
 * LiveClassrooms.jsx — CCTV (/cctv). Opens on the live pictures; setting the
 * cameras up is a second screen for the roles that may change them.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Settings } from "lucide-react";
import { Button, EmptyState, PageHeader } from "../../components/ui";
import { useAuth } from "../../contexts/AuthContext";
import useIsMobile from "../../hooks/useIsMobile";
import useNow from "../../hooks/useNow";
import cctvService from "../../services/cctvService";
import CameraTile from "./CameraTile";
import LastViewed from "./LastViewed";
import ParentViewing from "./ParentViewing";
import SetupCameras from "./SetupCameras";
import { cctvError, CONFIGURE_ROLES, LOG_ROLES, schoolNow, TEST_ROLES } from "./cctvMeta";
import "./cctv.css";

const AWAY_MS = 60_000;

/** True once this tab has been in the background for a minute, so video stops using the school's upload. */
function useAway() {
  const [away, setAway] = useState(false);
  useEffect(() => {
    let timer;
    const onChange = () => {
      clearTimeout(timer);
      if (document.hidden) timer = setTimeout(() => setAway(true), AWAY_MS);
      else setAway(false);
    };
    document.addEventListener("visibilitychange", onChange);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onChange); };
  }, []);
  return away;
}

export default function LiveClassrooms() {
  const { currentUser } = useAuth();
  const role = currentUser?.role || "";
  const canConfigure = CONFIGURE_ROLES.has(role);
  const isMobile = useIsMobile();
  const away = useAway();
  const now = schoolNow(useNow(30_000));

  const [cameras, setCameras] = useState(null);
  const [error, setError]     = useState("");
  const [setup, setSetup]     = useState(false);
  const [bigId, setBigId]     = useState(null);
  const [states, setStates]   = useState({});

  const load = useCallback(() => cctvService.getCameras()
    .then(list => { setCameras(Array.isArray(list) ? list : []); setError(""); })
    .catch(e => setError(cctvError(e, "Could not load the cameras."))), []);
  useEffect(() => { load(); }, [load]);

  const onState = useCallback((id, s) => setStates(all => (all[id] === s ? all : { ...all, [id]: s })), []);

  // Four pictures start by themselves, one on a phone. The rest wait to be asked.
  const autoIds = useMemo(() => new Set(
    (cameras || []).filter(c => c.status === "Active").slice(0, isMobile ? 1 : 4).map(c => c.cameraId)
  ), [cameras, isMobile]);

  if (setup && canConfigure) {
    return <SetupCameras cameras={cameras || []} today={now.day} onChanged={load} onBack={() => { setBigId(null); setSetup(false); }} />;
  }

  const live = (cameras || []).filter(c => states[c.cameraId] === "live").length;
  const count = cameras?.length || 0;

  return (
    <div className="cv">
      <PageHeader
        title="Live classrooms"
        subtitle={count ? `${live} of ${count} ${count === 1 ? "camera" : "cameras"} live` : ""}
        actions={canConfigure && count > 0 && (
          <Button variant="outline" size="sm" leftIcon={<Settings size={14} />} onClick={() => setSetup(true)}>Set up cameras</Button>
        )}
      />

      {error && !cameras && <EmptyState variant="error" title="Cameras did not load" description={error} action={{ label: "Try again", onClick: load, variant: "outline" }} />}
      {!cameras && !error && <ul className="cv-wall" aria-hidden="true">{[1, 2, 3, 4].map(i => <li key={i} className="cv-tile cv-tile--ghost" />)}</ul>}
      {cameras && !count && (
        <EmptyState
          icon="📷" title="No cameras to watch"
          description={canConfigure ? "Add your first camera to see the classroom here." : "You will see a camera here once one covers your class."}
          action={canConfigure ? { label: "Set up cameras", onClick: () => setSetup(true) } : undefined}
        />
      )}

      {count > 0 && (
        <ul className={`cv-wall${bigId ? " cv-wall--big" : ""}${count === 1 ? " cv-wall--one" : ""}`}>
          {cameras.map(cam => (
            <CameraTile
              key={cam.cameraId} cam={cam} now={now} away={away} auto={autoIds.has(cam.cameraId)}
              big={bigId === cam.cameraId} onPick={() => setBigId(id => (id === cam.cameraId ? null : cam.cameraId))}
              onState={onState} canTest={TEST_ROLES.has(role)}
            />
          ))}
        </ul>
      )}

      {count > 0 && canConfigure && (
        <div className="cv-cards">
          <ParentViewing />
          {LOG_ROLES.has(role) && <LastViewed myId={currentUser?.userId || currentUser?.uid} />}
        </div>
      )}
    </div>
  );
}
