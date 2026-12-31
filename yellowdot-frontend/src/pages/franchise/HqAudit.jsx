/**
 * HqAudit.jsx — Franchise head office · one audit
 * A draft is a form that saves each answer as it is given; publishing shows it
 * to the school and turns every point with a date into a fix.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { PageShell, PageHeader, Button, Modal, useToast } from "../../components/ui";
import { audits as api } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, dateInput, fmtDate } from "../reportCenter/reportUtils";
import { schoolToday } from "../../utils/schoolDate";
import { addDays } from "../lessonPlans/lessonMeta";
import AuditPhotos from "./AuditPhotos";
import AuditView from "./AuditView";
import { RESULTS, scoreOf, scoreText } from "./auditUtils";

export default function HqAudit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [audit, setAudit] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setAudit(await api.get(id)); }
    catch (e) { setError(await reportError(e, "Could not load the audit.")); }
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const back = () => navigate("/franchise-hq/audits");
  if (audit?.status === "draft") return <Draft key={audit.auditId} audit={audit} onBack={back} onPublished={setAudit} />;
  return (
    <PageShell header={<PageHeader title={audit?.name || "Audit"} subtitle={audit ? `Published ${fmtDate(audit.publishedAt.slice(0, 10))}` : ""} actions={<Button size="sm" onClick={back}>All audits</Button>} />}>
      <ErrorLine error={error} onRetry={load} />
      {!audit && !error && <p style={muted}>Loading…</p>}
      {audit && <div style={{ maxWidth: 860 }}><AuditView audit={audit} loadPhoto={api.photo} /></div>}
    </PageShell>
  );
}

const pick = p => ({ result: p.result, note: p.note, dueDate: p.dueDate, photos: p.photos });
const rowKey = r => JSON.stringify([r.result, r.note, r.dueDate]);
const needsWork = r => r.result === "fail" || r.result === "partly";

function Draft({ audit, onBack, onPublished }) {
  const id = audit.auditId;
  const points = audit.sections.flatMap(s => s.points);
  const [rows, setRows] = useState(() => Object.fromEntries(points.map(p => [p.id, pick(p)])));
  const [summary, setSummary] = useState(audit.summary);
  const [unsaved, setUnsaved] = useState({});       // key → true when a save failed
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  // One queue, so an older answer can never arrive after a newer one.
  const queue = useRef(Promise.resolve());
  // What the server has, so that publishing can first send anything it lacks.
  const stored = useRef({ summary: audit.summary, ...Object.fromEntries(points.map(p => [p.id, rowKey(pick(p))])) });

  const save = (key, value, fn) => {
    queue.current = queue.current.then(fn)
      .then(() => { stored.current[key] = value; })
      .then(() => setUnsaved(u => (u[key] ? Object.fromEntries(Object.entries(u).filter(([k]) => k !== key)) : u)))
      .catch(() => setUnsaved(u => ({ ...u, [key]: true })));
    return queue.current;
  };
  const patch = (pid, p) => setRows(r => ({ ...r, [pid]: { ...r[pid], ...p } }));
  const sendRow = (pid, row) => save(pid, rowKey(row), () => api.savePoint(id, pid, { result: row.result, note: row.note, dueDate: row.dueDate }));
  const change = (pid, p) => { const row = { ...rows[pid], ...p }; patch(pid, p); sendRow(pid, row); };
  const answer = (pid, result) => change(pid, {
    result, dueDate: result === "fail" ? rows[pid].dueDate || addDays(schoolToday(), 14) : result === "partly" ? rows[pid].dueDate : "",
  });
  const saveSummary = () => save("summary", summary, () => api.saveSummary(id, summary));
  const missing = () => [...points.map(p => p.id).filter(k => stored.current[k] !== rowKey(rows[k])), ...(stored.current.summary !== summary ? ["summary"] : [])];
  /** Send whatever is not stored yet; true when everything is. */
  const flush = async () => {
    await queue.current;
    missing().forEach(k => (k === "summary" ? saveSummary() : sendRow(k, rows[k])));
    await queue.current;
    return missing().length === 0;
  };

  const list = points.map(p => rows[p.id]);
  const answered = list.filter(r => r.result).length;
  const failedToSave = Object.keys(unsaved).length > 0;
  const fixes = list.filter(r => needsWork(r) && r.dueDate).length;

  async function publish() {
    setBusy(true);
    try {
      if (!await flush()) {
        show("Some answers could not be saved, so nothing was published. Try again.", "error");
        setBusy(false); setConfirming(false);
        return;
      }
      const r = await api.publish(id);
      show(r.fixes ? `Published. The school has ${r.fixes} ${r.fixes === 1 ? "thing" : "things"} to fix.` : "Published.", "success");
      onPublished({ ...r.audit });
    } catch (e) { show(await reportError(e, "Could not publish the audit."), "error"); setBusy(false); setConfirming(false); }
  }
  async function remove() {
    if (!window.confirm("Delete this draft and its photos? This cannot be undone.")) return;
    setBusy(true);
    try { await queue.current; await api.remove(id); show("Draft deleted.", "success"); onBack(); }
    catch (e) { show(await reportError(e, "Could not delete the draft."), "error"); setBusy(false); }
  }

  return (
    <PageShell header={<PageHeader title={audit.name} subtitle={`Visit on ${fmtDate(audit.visitDate)} · draft, saved as you go`}
      actions={<div style={{ display: "flex", gap: 8 }}><Button size="sm" variant="ghost" disabled={busy} onClick={remove}>Delete draft</Button><Button size="sm" onClick={onBack}>All audits</Button></div>} />}>
      <div style={{ display: "grid", gap: 14, maxWidth: 860 }}>
        {audit.sections.map(s => (
          <section key={s.id} style={{ ...card, padding: 16 }}>
            <h2 style={{ fontSize: 15, margin: "0 0 4px" }}>{s.name}</h2>
            {s.points.map((p, i) => {
              const r = rows[p.id];
              return (
                <div key={p.id} style={{ padding: "12px 0", borderTop: i ? "1px solid var(--yd-border)" : "none", display: "grid", gap: 10 }}>
                  <div style={{ display: "flex", gap: 12, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ flex: "1 1 260px", fontSize: 14, fontWeight: 600 }}>{p.text}</span>
                    <div role="radiogroup" aria-label={p.text} style={{ display: "flex", gap: 6 }}>
                      {RESULTS.map(o => {
                        const on = r.result === o.id;
                        return (
                          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => answer(p.id, o.id)} style={{
                            padding: "6px 12px", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: on ? 700 : 500,
                            border: `1.5px solid ${on ? o.color : "var(--yd-border)"}`, background: on ? o.color : "var(--yd-surface)", color: on ? "#fff" : "var(--yd-charcoal)",
                          }}>{o.label}</button>
                        );
                      })}
                    </div>
                  </div>
                  {r.result && (
                    <>
                      <textarea className="yd-input" rows={needsWork(r) ? 2 : 1} maxLength={1000} aria-label={`Note for ${p.text}`} value={r.note} style={{ resize: "vertical", fontFamily: "inherit" }}
                        placeholder={needsWork(r) ? "What you saw and what should change" : "Note (optional)"}
                        onChange={e => patch(p.id, { note: e.target.value })} onBlur={() => { sendRow(p.id, r); }} />
                      <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                        {needsWork(r) && (
                          <label style={{ ...muted, display: "flex", alignItems: "center", gap: 6 }}>
                            Fix by{r.result === "partly" ? " (optional)" : ""}
                            <input type="date" min={schoolToday()} value={r.dueDate} style={dateInput} onChange={e => change(p.id, { dueDate: e.target.value })} />
                          </label>
                        )}
                        <AuditPhotos ids={r.photos} load={pid => api.photo(id, pid)}
                          onAdd={async blob => { const photoId = await api.addPhoto(id, p.id, blob); setRows(x => ({ ...x, [p.id]: { ...x[p.id], photos: [...x[p.id].photos, photoId] } })); }}
                          onRemove={async photoId => { await api.removePhoto(id, photoId); setRows(x => ({ ...x, [p.id]: { ...x[p.id], photos: x[p.id].photos.filter(q => q !== photoId) } })); }} />
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </section>
        ))}
        <label style={{ ...card, padding: 16, display: "grid", gap: 6, fontSize: 14, fontWeight: 600 }}>Summary for the school
          <textarea className="yd-input" rows={3} maxLength={2000} value={summary} placeholder="Optional" style={{ fontFamily: "inherit" }}
            onChange={e => setSummary(e.target.value)} onBlur={saveSummary} />
        </label>
        <p style={{ ...muted, margin: 0 }}>The school sees your notes and photos after you publish. Please keep children's faces out of photos.</p>
      </div>

      <div style={{ position: "sticky", bottom: 0, display: "flex", alignItems: "center", gap: 12, marginTop: 14, padding: "12px 14px", maxWidth: 860, ...card, boxSizing: "border-box" }}>
        <span style={{ fontSize: 14 }}><strong>{answered} of {points.length}</strong> answered · score so far <strong>{scoreText(scoreOf(list))}</strong></span>
        <span style={{ flex: 1 }} />
        {failedToSave && <span role="alert" style={{ color: "var(--yd-danger)", fontSize: 13 }}>Some answers are not saved. <Button size="xs" onClick={flush}>Try again</Button></span>}
        <Button variant="primary" disabled={answered < points.length || failedToSave} onClick={() => setConfirming(true)}>Publish</Button>
      </div>

      {confirming && (
        <Modal isOpen onClose={() => !busy && setConfirming(false)} title="Publish this audit?"
          footer={<div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Not yet</Button><Button variant="primary" loading={busy} onClick={publish}>Publish</Button></div>}>
          <p style={{ margin: "0 0 8px" }}>{audit.name} will see a score of <strong>{scoreText(scoreOf(list))}</strong>, your notes and photos, and {fixes ? <><strong>{fixes}</strong> {fixes === 1 ? "thing" : "things"} to fix</> : "nothing to fix"}.</p>
          <p style={{ ...muted, margin: 0 }}>A published audit cannot be changed.</p>
        </Modal>
      )}
    </PageShell>
  );
}
