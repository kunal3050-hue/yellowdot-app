/**
 * MyAudits.jsx — My Franchise · head office's audits and what to fix
 * The owner adds photos as proof and sends them; head office accepts or sends
 * it back with a reason.
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Modal, useToast } from "../../components/ui";
import { mine } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted, fmtDate } from "../reportCenter/reportUtils";
import AuditPhotos from "./AuditPhotos";
import AuditView from "./AuditView";
import FixCard from "./FixCard";
import { scoreText } from "./auditUtils";

export default function MyAudits({ box, h2 }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(null);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { setData(await mine.audits()); }
    catch (e) { setError(await reportError(e, "Could not load your audits.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const active = (data?.fixes || []).filter(f => f.status !== "done");
  const done = (data?.fixes || []).filter(f => f.status === "done");
  return (
    <>
      {(active.length > 0 || done.length > 0) && (
        <section style={box}>
          <h2 style={h2}>Things to fix</h2>
          {active.length === 0 && <p style={{ ...muted, margin: "0 0 8px" }}>Everything has been fixed.</p>}
          <div style={{ display: "grid", gap: 12 }}>
            {[...active, ...(showDone ? done : [])].map(f => (
              <FixCard key={f.fixId} fix={f} loadPhoto={mine.fixPhoto}>
                {f.status === "open" && <Proof fix={f} reload={load} />}
                {f.status === "submitted" && <p style={{ ...muted, margin: 0 }}>Head office will check it.</p>}
              </FixCard>
            ))}
          </div>
          {done.length > 0 && <div style={{ marginTop: 10 }}><Button size="sm" variant="ghost" onClick={() => setShowDone(s => !s)}>{showDone ? "Hide fixed" : `Show ${done.length} fixed`}</Button></div>}
        </section>
      )}
      <section style={box}>
        <h2 style={h2}>Audits</h2>
        <ErrorLine error={error} onRetry={load} />
        {!data && !error && <p style={{ ...muted, margin: 0 }}>Loading…</p>}
        {data?.audits.length === 0 && <p style={{ ...muted, margin: 0 }}>Head office has not published an audit yet.</p>}
        {(data?.audits || []).map((a, i) => (
          <button key={a.auditId} type="button" onClick={() => setOpen(a)} style={{
            display: "flex", width: "100%", gap: 12, alignItems: "center", padding: "10px 0", background: "none", border: "none",
            borderTop: i ? "1px solid var(--yd-border)" : "none", cursor: "pointer", textAlign: "left", font: "inherit", fontSize: 14, color: "inherit",
          }}>
            <span style={{ flex: 1 }}>Visit on <strong>{fmtDate(a.visitDate)}</strong></span>
            <strong>{scoreText(a.score)}</strong>
          </button>
        ))}
      </section>
      {open && <Modal isOpen onClose={() => setOpen(null)} size="xl" title={`Audit of ${fmtDate(open.visitDate)}`}><AuditView audit={open} loadPhoto={mine.auditPhoto} /></Modal>}
    </>
  );
}

function Proof({ fix, reload }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  async function send() {
    setBusy(true);
    try { await mine.submitProof(fix.fixId, note); show("Sent to head office.", "success"); await reload(); }
    catch (e) { show(await reportError(e, "Could not send the proof."), "error"); }
    finally { setBusy(false); }
  }
  return (
    <div style={{ display: "grid", gap: 10, paddingTop: 10, borderTop: "1px solid var(--yd-border)" }}>
      <AuditPhotos ids={fix.ready} load={id => mine.fixPhoto(fix.fixId, id)} addLabel="Add proof photo" label="new photo"
        onAdd={async blob => { await mine.addProof(fix.fixId, blob); await reload(); }}
        onRemove={async id => { await mine.removeProof(fix.fixId, id); await reload(); }} />
      <textarea className="yd-input" rows={2} maxLength={1000} aria-label="Note for head office" placeholder="What you did (optional)" value={note} onChange={e => setNote(e.target.value)} style={{ fontFamily: "inherit" }} />
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
        <span style={{ ...muted, fontSize: 12 }}>Please keep children's faces out of photos.</span>
        <Button size="sm" variant="primary" loading={busy} disabled={!fix.ready.length} onClick={send}>Send proof</Button>
      </div>
    </div>
  );
}
