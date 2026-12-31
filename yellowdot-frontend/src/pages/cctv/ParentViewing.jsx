/** ParentViewing.jsx — whether parents can watch, and between which hours. */
import { useCallback, useEffect, useState } from "react";
import { Button, Modal, Switch, useToast } from "../../components/ui";
import cctvService from "../../services/cctvService";
import { cctvError } from "./cctvMeta";

const on = v => String(v) === "true";

export default function ParentViewing() {
  const { show: toast } = useToast();
  const [ps, setPs]           = useState(null);
  const [failed, setFailed]   = useState(false);
  const [saving, setSaving]   = useState(false);
  const [asking, setAsking]   = useState(false);   // about to turn it on
  const [hours, setHours]     = useState(null);    // the hours being edited

  const load = useCallback(() => cctvService.getParentSettings()
    .then(r => { setPs(r.settings); setFailed(false); }).catch(() => setFailed(true)), []);
  useEffect(() => { load(); }, [load]);

  async function save(change, message) {
    setSaving(true);
    try {
      const r = await cctvService.saveParentSettings(change);
      setPs(r.settings); setAsking(false); setHours(null);
      toast(message, "success");
    } catch (e) {
      toast(cctvError(e, "That was not saved. Try again."), "error");
    } finally { setSaving(false); }
  }

  if (failed) {
    return <section className="cv-card"><div><b>Parent viewing did not load</b></div><Button variant="outline" size="sm" onClick={load}>Try again</Button></section>;
  }
  if (!ps) return <section className="cv-card cv-card--ghost" aria-hidden="true" />;

  const isOn = on(ps.enabled);
  const limited = on(ps.enforceHours);
  const when = limited ? `${ps.schoolOpen} to ${ps.schoolClose}, while their child is in school` : "Any time their child is in school";
  const badHours = hours?.limited && !(hours.from && hours.to && hours.from < hours.to);

  return (
    <section className="cv-card">
      <div>
        <b>{isOn ? "Parents can watch" : "Parents cannot watch"}</b>
        <p>{isOn ? when : "No parent can see live video"}</p>
      </div>
      <div className="cv-card-acts">
        {isOn && <Button variant="outline" size="sm" onClick={() => setHours({ limited, from: ps.schoolOpen, to: ps.schoolClose })}>Change hours</Button>}
        <Switch checked={isOn} disabled={saving} label="Parents can watch"
          onChange={next => (next ? setAsking(true) : save({ enabled: "false" }, "Parent viewing is off."))} />
      </div>

      <Modal isOpen={asking} onClose={() => setAsking(false)} title="Let parents watch?" footer={
        <>
          <Button variant="outline" size="sm" onClick={() => setAsking(false)}>Cancel</Button>
          <Button variant="primary" size="sm" loading={saving} onClick={() => save({ enabled: "true" }, "Parents can now watch.")}>Turn on</Button>
        </>
      }>
        <p className="cv-say">Parents will see their own child&apos;s class. {when}.</p>
      </Modal>

      <Modal isOpen={!!hours} onClose={() => setHours(null)} title="When parents can watch" footer={
        <>
          <Button variant="outline" size="sm" onClick={() => setHours(null)}>Cancel</Button>
          <Button variant="primary" size="sm" loading={saving} disabled={badHours}
            onClick={() => save({ enforceHours: String(hours.limited), schoolOpen: hours.from, schoolClose: hours.to }, "Viewing hours saved.")}>Save</Button>
        </>
      }>
        {hours && (
          <div className="cv-form">
            <label className="cv-check"><input type="checkbox" checked={hours.limited} onChange={e => setHours({ ...hours, limited: e.target.checked })} />Only between these hours</label>
            {hours.limited ? (
              <div className="cv-two">
                <label>From<input className="yd-input" type="time" value={hours.from} onChange={e => setHours({ ...hours, from: e.target.value })} /></label>
                <label>To<input className="yd-input" type="time" value={hours.to} onChange={e => setHours({ ...hours, to: e.target.value })} /></label>
              </div>
            ) : <p className="cv-say">Parents can watch at any hour, as long as their child is checked in.</p>}
            {badHours && <p className="cv-bad" role="alert">The end time must be after the start time.</p>}
          </div>
        )}
      </Modal>
    </section>
  );
}
