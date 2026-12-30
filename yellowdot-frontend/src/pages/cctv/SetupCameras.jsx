/**
 * SetupCameras.jsx — each camera's day on one timetable, with adding, editing,
 * testing and deleting. Only for roles that may change cameras.
 */
import { useEffect, useState } from "react";
import { MoreVertical, Plus } from "lucide-react";
import { Button, EmptyState, Modal, PageHeader, useToast } from "../../components/ui";
import cctvService from "../../services/cctvService";
import CameraForm from "./CameraForm";
import { boardHours, cctvError, classTone, dayLanes, DAYS, testWords, toMin } from "./cctvMeta";

const WEEK = [1, 2, 3, 4, 5, 6, 0];

export default function SetupCameras({ cameras, today, onChanged, onBack }) {
  const { show: toast } = useToast();
  const [day, setDay]         = useState(today);
  const [menuId, setMenuId]   = useState(null);
  const [editing, setEditing] = useState(null);   // { cam, entryId } — cam null when adding
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy]       = useState(false);
  const [tests, setTests]     = useState({});     // cameraId → { busy } | { ok, text }

  useEffect(() => {
    if (!menuId) return undefined;
    const close = () => setMenuId(null);
    const onKey = e => { if (e.key === "Escape") close(); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", onKey); };
  }, [menuId]);

  async function test(cam) {
    const put = r => setTests(all => ({ ...all, [cam.cameraId]: r }));
    put({ busy: true });
    try {
      const r = await cctvService.verifyCamera({ cameraId: cam.cameraId });
      put({ ok: r.ok, text: testWords(r) });
    } catch (e) { put({ ok: false, text: cctvError(e, "The camera could not be tested. Try again.") }); }
  }

  async function remove() {
    setBusy(true);
    try {
      await cctvService.deleteCamera(removing.cameraId);
      await onChanged();
      toast(`${removing.cameraName} deleted.`, "success");
      setRemoving(null);
    } catch (e) {
      toast(cctvError(e, "The camera was not deleted. Try again."), "error");
    } finally { setBusy(false); }
  }

  const { from, to } = boardHours(cameras);
  const place = e => {
    const start = Math.max(toMin(e.startTime), from * 60);
    return { left: `${((start - from * 60) / ((to - from) * 60)) * 100}%`, width: `${((toMin(e.endTime) - start) / ((to - from) * 60)) * 100}%` };
  };
  const ticks = Array.from({ length: Math.ceil((to - from) / 2) }, (_, i) => from + i * 2);

  return (
    <div className="cv">
      <PageHeader
        title="Set up cameras" subtitle={cameras.length ? "Press a class to change its time" : ""}
        backLabel="Live classrooms" onBack={onBack}
        actions={<Button variant="primary" size="sm" leftIcon={<Plus size={15} />} onClick={() => setEditing({ cam: null })}>Add camera</Button>}
      />

      {!cameras.length ? <EmptyState title="No cameras yet" description="Add a camera and choose which class it covers." icon="📷" /> : (
        <section className="cv-board">
          <div className="cv-chips" role="group" aria-label="Day">
            {WEEK.map(d => <button key={d} aria-pressed={day === d} onClick={() => setDay(d)}>{DAYS[d]}{d === today && <span> today</span>}</button>)}
          </div>
          <div className="cv-row cv-row--hours" aria-hidden="true">
            <span /><div>{ticks.map(t => <span key={t} style={{ left: `${((t - from) / (to - from)) * 100}%` }}>{String(t).padStart(2, "0")}:00</span>)}</div><span />
          </div>
          {cameras.map(cam => {
            const lanes = dayLanes(cam, day);
            const result = tests[cam.cameraId];
            return (
              <div className="cv-row" key={cam.cameraId}>
                <div className="cv-row-name">
                  <b>{cam.cameraName}</b>
                  <span>{cam.status === "Active" ? `${cam.brand || "Camera"}, number ${cam.channel || "1"}` : "Switched off"}</span>
                </div>
                <div className="cv-lanes">
                  {lanes.map((lane, i) => (
                    <div className="cv-lane" key={i}>
                      {lane.map((e, n) => (
                        <button key={e.id || n} className={`cv-block cv-block--${classTone(e.classroom)}`} style={place(e)}
                          title={`${e.classroom}, ${e.startTime} to ${e.endTime}`} aria-label={`Change ${e.classroom} on ${cam.cameraName}, ${e.startTime} to ${e.endTime}`}
                          onClick={() => setEditing({ cam, entryId: e.id })}>
                          <b>{e.classroom}</b> <span>{e.startTime} to {e.endTime}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                  {!lanes.length && <button className="cv-none" onClick={() => setEditing({ cam })}>No class on {DAYS[day]}</button>}
                </div>
                <div className="gd-more-wrap cv-more">
                  <button className="gd-more" aria-label={`More for ${cam.cameraName}`} aria-expanded={menuId === cam.cameraId}
                    onClick={e => { e.stopPropagation(); setMenuId(menuId === cam.cameraId ? null : cam.cameraId); }}><MoreVertical size={17} /></button>
                  {menuId === cam.cameraId && (
                    <div className="gd-menu">
                      <button onClick={() => setEditing({ cam })}>Edit camera</button>
                      <button onClick={() => test(cam)}>Test camera</button>
                      <button className="cv-bad" onClick={() => setRemoving(cam)}>Delete camera</button>
                    </div>
                  )}
                </div>
                {result && (
                  <p className={`cv-result ${result.busy ? "" : result.ok ? "cv-good" : "cv-bad"}`} role="status">
                    {result.busy ? "Testing, up to 15 seconds" : result.text}
                  </p>
                )}
              </div>
            );
          })}
        </section>
      )}

      {editing && (
        <CameraForm
          cam={editing.cam} entryId={editing.entryId} like={cameras.find(c => c.ip)}
          onClose={() => setEditing(null)}
          onSaved={async (cam, retest) => {
            setEditing(null);
            await onChanged();
            toast(`${cam.cameraName} saved.`, "success");
            setTests(all => ({ ...all, [cam.cameraId]: null }));
            if (retest) test(cam);
          }}
        />
      )}

      <Modal isOpen={!!removing} onClose={() => !busy && setRemoving(null)} title={`Delete ${removing?.cameraName}?`} footer={
        <>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setRemoving(null)}>Keep camera</Button>
          <Button variant="danger" size="sm" loading={busy} onClick={remove}>Delete</Button>
        </>
      }>
        <p className="cv-say">Staff and parents will no longer see it. The record of who watched it stays.</p>
      </Modal>
    </div>
  );
}
