/**
 * CameraForm.jsx — add or edit a camera: its name, which class is in the room
 * when, and the recorder it hangs off. A new or changed connection is tested
 * before it is saved.
 */
import { useEffect, useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { Button, Drawer, Switch } from "../../components/ui";
import academicsService from "../../services/academicsService";
import cctvService from "../../services/cctvService";
import { BRANDS, cctvError, DAYS, FALLBACK_CLASSES, hasAddress, recorderAddress, testWords } from "./cctvMeta";

const newId = () => `tl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const newEntry = classroom => ({ id: newId(), classroom, days: [1, 2, 3, 4, 5], startTime: "08:00", endTime: "17:00" });
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const LINK = ["brand", "channel", "ip", "port", "username", "custom", "streamUrl"];   // what reaches the camera

function initial(cam, like) {
  if (!cam) {
    // A school's cameras nearly always share one recorder.
    return {
      cameraName: "", status: "Active", timeline: [], password: "", custom: false, streamUrl: "",
      brand: like?.brand || "Hikvision", channel: "", ip: like?.ip || "", port: like?.port || "554", username: like?.username || "",
    };
  }
  const made = recorderAddress(cam);
  const rooms = cam.timeline?.length ? null : cam.classrooms || [];
  return {
    cameraName: cam.cameraName, status: cam.status || "Active", password: "",
    timeline: rooms ? rooms.map(newEntry) : cam.timeline.map(e => ({ ...e, days: e.days || [], id: e.id || newId() })),
    brand: cam.brand || "Other", channel: cam.channel || "1", ip: cam.ip || "", port: cam.port || "554", username: cam.username || "",
    custom: !made || (!!cam.streamUrl && cam.streamUrl !== made), streamUrl: cam.streamUrl || "",
  };
}

function problem(f, adding) {
  if (!f.cameraName.trim()) return "Give the camera a name.";
  if (!f.timeline.length) return "Add at least one class.";
  for (const e of f.timeline) {
    if (!e.classroom) return "Choose a class in every row.";
    if (!e.days.length) return `Choose at least one day for ${e.classroom}.`;
    if (!(e.startTime && e.endTime && e.startTime < e.endTime)) return `${e.classroom} must end after it starts.`;
  }
  if (f.custom ? !f.streamUrl.trim() : !f.ip.trim()) return "Enter the recorder address.";
  if (!f.custom && !/^\d+$/.test(f.channel.trim())) return "Enter the camera number, for example 4.";
  if (!f.custom && !hasAddress(f.brand)) return `${f.brand} recorders need the full stream address.`;
  if (adding && !f.password && f.username) return "Enter the recorder password.";
  return "";
}

export default function CameraForm({ cam, entryId, like, onClose, onSaved }) {
  const [start]               = useState(() => initial(cam, like));
  const [f, setF]             = useState(start);
  const [classes, setClasses] = useState(FALLBACK_CLASSES);
  const [linkOpen, setLinkOpen] = useState(!cam);
  const [phase, setPhase]     = useState("");      // "" | "testing" | "saving"
  const [error, setError]     = useState("");
  const [failedTest, setFailedTest] = useState("");

  useEffect(() => {
    academicsService.getClasses().then(list => { if (list.length) setClasses(list.map(c => c.name)); });
  }, []);

  const set = change => { setF(old => ({ ...old, ...change })); setError(""); setFailedTest(""); };
  const setEntry = (id, change) => set({ timeline: f.timeline.map(e => (e.id === id ? { ...e, ...change } : e)) });
  const options = [...new Set([...classes, ...f.timeline.map(e => e.classroom)])].filter(Boolean);

  const linkChanged = !cam || !!f.password || LINK.some(k => f[k] !== start[k]);

  async function save(skipTest) {
    const wrong = problem(f, !cam);
    if (wrong) {
      setError(wrong);
      if (/address|password|recorders/.test(wrong)) setLinkOpen(true);
      return;
    }
    const link = {
      brand: f.brand, channel: f.channel.trim() || "1", port: f.port.trim() || "554", username: f.username.trim(), password: f.password,
      // The server builds the live address from the IP when there is one, so a typed-in address must go alone.
      ip: f.custom ? "" : f.ip.trim(),
      streamUrl: f.custom ? f.streamUrl.trim() : recorderAddress(f),
    };
    try {
      // With the saved password left as it is, the test has to run after saving.
      if (linkChanged && !skipTest && (f.password || !cam)) {
        setPhase("testing");
        const r = await cctvService.verifyCamera(link);
        if (!r.ok) { setFailedTest(testWords(r)); setPhase(""); return; }
      }
      setPhase("saving");
      const body = { cameraName: f.cameraName.trim(), status: f.status, timeline: f.timeline, ...(linkChanged && link) };
      const r = cam ? await cctvService.updateCamera(cam.cameraId, body) : await cctvService.addCamera(body);
      onSaved(r.camera, !!cam && linkChanged && !f.password);
    } catch (e) {
      setError(cctvError(e, "The camera was not saved. Try again."));
      setPhase("");
    }
  }

  const busy = !!phase;
  return (
    <Drawer isOpen onClose={() => !busy && onClose()} title={cam ? `Edit ${cam.cameraName}` : "Add camera"} width={560} footer={
      <>
        <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
        {failedTest && <Button variant="outline" size="sm" disabled={busy} onClick={() => save(true)}>Save anyway</Button>}
        <Button variant="primary" size="sm" loading={busy} onClick={() => save(false)}>
          {phase === "testing" ? "Testing" : failedTest ? "Test again" : linkChanged && (f.password || !cam) ? "Test and save" : "Save"}
        </Button>
      </>
    }>
      <div className="cv-form">
        <label>Camera name<input className="yd-input" value={f.cameraName} autoFocus={!entryId} placeholder="Nursery room" onChange={e => set({ cameraName: e.target.value })} /></label>

        <fieldset>
          <legend>Which class is in this room, and when?</legend>
          {f.timeline.map(e => (
            <div className="cv-entry" key={e.id}>
              <div className="cv-entry-top">
                <select className="yd-input" aria-label="Class" autoFocus={e.id === entryId} value={e.classroom} onChange={ev => setEntry(e.id, { classroom: ev.target.value })}>
                  {options.map(c => <option key={c}>{c}</option>)}
                </select>
                <input className="yd-input" type="time" aria-label={`${e.classroom} from`} value={e.startTime} onChange={ev => setEntry(e.id, { startTime: ev.target.value })} />
                <span>to</span>
                <input className="yd-input" type="time" aria-label={`${e.classroom} until`} value={e.endTime} onChange={ev => setEntry(e.id, { endTime: ev.target.value })} />
                <button type="button" className="cv-x" aria-label={`Remove ${e.classroom}`} onClick={() => set({ timeline: f.timeline.filter(t => t.id !== e.id) })}><X size={16} /></button>
              </div>
              <div className="cv-chips cv-chips--days" role="group" aria-label={`${e.classroom} days`}>
                {WEEK.map(d => (
                  <button type="button" key={d} aria-pressed={e.days.includes(d)}
                    onClick={() => setEntry(e.id, { days: e.days.includes(d) ? e.days.filter(x => x !== d) : [...e.days, d].sort() })}>{DAYS[d]}</button>
                ))}
              </div>
            </div>
          ))}
          <Button variant="outline" size="sm" leftIcon={<Plus size={14} />} onClick={() => set({ timeline: [...f.timeline, newEntry(options[0])] })}>
            {f.timeline.length ? "Add another class" : "Add a class"}
          </Button>
        </fieldset>

        <div className="cv-two">
          <label>Recorder brand
            <select className="yd-input" value={f.brand} onChange={e => set({ brand: e.target.value, ...(!hasAddress(e.target.value) && { custom: true }) })}>
              {[...new Set([...BRANDS, f.brand])].map(b => <option key={b}>{b}</option>)}
            </select>
          </label>
          {!f.custom && <label>Camera number<input className="yd-input" inputMode="numeric" value={f.channel} placeholder="4" onChange={e => set({ channel: e.target.value })} /></label>}
        </div>

        <div className="cv-link-box">
          <button type="button" className="cv-link-head" aria-expanded={linkOpen} onClick={() => setLinkOpen(o => !o)}>
            <b>Recorder address and login</b><ChevronDown size={16} />
          </button>
          {linkOpen && (
            <div className="cv-form">
              <label className="cv-check"><input type="checkbox" checked={f.custom} disabled={!hasAddress(f.brand)} onChange={e => set({ custom: e.target.checked })} />Type the full stream address instead</label>
              {f.custom
                ? <label>Stream address<input className="yd-input" value={f.streamUrl} placeholder="rtsp://" autoComplete="off" onChange={e => set({ streamUrl: e.target.value })} /></label>
                : (
                  <div className="cv-two cv-two--wide">
                    <label>IP address<input className="yd-input" value={f.ip} autoComplete="off" onChange={e => set({ ip: e.target.value })} /></label>
                    <label>Port<input className="yd-input" inputMode="numeric" value={f.port} onChange={e => set({ port: e.target.value })} /></label>
                  </div>
                )}
              <div className="cv-two">
                <label>Username<input className="yd-input" value={f.username} autoComplete="off" onChange={e => set({ username: e.target.value })} /></label>
                <label>Password<input className="yd-input" type="password" value={f.password} autoComplete="new-password" placeholder={cam?.password ? "Saved, leave empty to keep" : ""} onChange={e => set({ password: e.target.value })} /></label>
              </div>
            </div>
          )}
        </div>

        <div className="cv-switch"><span><b>Camera is on</b><small>When off, nobody can watch it from this page.</small></span>
          <Switch checked={f.status === "Active"} label="Camera is on" onChange={v => set({ status: v ? "Active" : "Inactive" })} /></div>

        {phase === "testing" && <p className="cv-say" role="status">Testing the camera, up to 15 seconds.</p>}
        {failedTest && <p className="cv-alert" role="alert"><b>The test failed.</b> {failedTest}</p>}
        {error && <p className="cv-alert" role="alert">{error}</p>}
      </div>
    </Drawer>
  );
}
