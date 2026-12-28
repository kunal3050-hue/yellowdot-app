/**
 * HqAudits.jsx — Franchise head office · brand audits
 * Audits: visits, newest first. Fixes: what schools were asked to put right.
 * Checklist: what every new audit checks.
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { PageShell, PageHeader, Button, Badge, Input, Modal, Select, Tabs, useToast } from "../../components/ui";
import { audits as api } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, fmtDate } from "../reportCenter/reportUtils";
import { schoolToday } from "../../utils/schoolDate";
import { addDays } from "../lessonPlans/lessonMeta";
import FixCard from "./FixCard";
import { scoreText } from "./auditUtils";

const TABS = ["audits", "fixes", "checklist"];
const right = { display: "flex", gap: 8, justifyContent: "flex-end" };

export default function HqAudits() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get("tab")) ? params.get("tab") : "audits";
  const [data, setData] = useState(null);
  const [fixes, setFixes] = useState(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [dirty, setDirty] = useState(false);      // the checklist has unsaved changes
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setError("");
    try { const [a, f] = await Promise.all([api.list(), api.fixes()]); setData(a); setFixes(f); }
    catch (e) { setError(await reportError(e, "Could not load the audits.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const toCheck = (fixes || []).filter(f => f.status === "submitted").length;
  function go(t) {
    if (dirty && !window.confirm("Leave without saving the checklist?")) return;
    setDirty(false);
    setParams(t === "audits" ? {} : { tab: t }, { replace: true });
  }

  return (
    <PageShell header={<PageHeader title="Audits" subtitle="Score a visit, then follow up what needs fixing"
      actions={<Button size="sm" variant="primary" disabled={!data?.schools.length} onClick={() => setStarting(true)}>Start an audit</Button>} />}>
      <div style={{ marginBottom: 16 }}>
        <Tabs activeTab={tab} onChange={go} tabs={[
          { id: "audits", label: "Audits" }, { id: "fixes", label: "Fixes", count: toCheck || undefined }, { id: "checklist", label: "Checklist" }]} />
      </div>
      <ErrorLine error={error} onRetry={load} />
      {tab === "checklist" ? <Checklist onDirty={setDirty} /> : !data ? !error && <p style={muted}>Loading…</p>
        : tab === "fixes" ? <Fixes fixes={fixes} reload={load} /> : <AuditList list={data.audits} schools={data.schools} open={id => navigate(`/franchise-hq/audits/${id}`)} />}
      {starting && <StartDialog schools={data.schools} drafts={data.audits.filter(a => a.status === "draft")} onClose={() => setStarting(false)} onOpen={id => navigate(`/franchise-hq/audits/${id}`)} />}
    </PageShell>
  );
}

function AuditList({ list, schools, open }) {
  if (!list.length) {
    return (
      <div style={{ ...card, padding: 32, textAlign: "center" }}>
        <p style={{ margin: "0 0 4px", fontWeight: 600 }}>{schools.length ? "No audits yet" : "No schools linked yet"}</p>
        <p style={{ ...muted, margin: 0 }}>{schools.length ? "Look over the checklist, then start an audit for the school you visited." : "Ask KUE BOXS Care to link your franchise schools to this account."}</p>
      </div>
    );
  }
  return (
    <div style={{ ...card, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead><tr style={{ textAlign: "left" }}>
          <th scope="col" style={th}>Franchise</th><th scope="col" style={th}>Visit</th><th scope="col" style={th}>Status</th>
          <th scope="col" style={{ ...th, textAlign: "right" }}>Score</th><th scope="col" style={{ ...th, textAlign: "right" }}>Failed</th>
          <th scope="col" style={th}><span className="sr-only">Open</span></th>
        </tr></thead>
        <tbody>
          {list.map(a => (
            <tr key={a.auditId} style={{ borderTop: "1px solid var(--yd-border)" }}>
              <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 600 }}>{a.name}</th>
              <td style={td}>{fmtDate(a.visitDate)}</td>
              <td style={td}>{a.status === "draft" ? <Badge variant="neutral">Draft, {a.answered} of {a.points} answered</Badge> : <Badge variant="success">Published</Badge>}</td>
              <td style={{ ...td, textAlign: "right", fontWeight: 700 }}>{scoreText(a.score)}</td>
              <td style={{ ...td, textAlign: "right" }}>{a.failed}</td>
              <td style={{ ...td, textAlign: "right" }}><Button size="sm" onClick={() => open(a.auditId)}>{a.status === "draft" ? "Continue" : "Open"}</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StartDialog({ schools, drafts, onClose, onOpen }) {
  const [schoolId, setSchoolId] = useState(schools[0].schoolId);
  const [visitDate, setVisitDate] = useState(schoolToday());
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  const draft = drafts.find(d => d.schoolId === schoolId);
  async function start() {
    setBusy(true);
    try { onOpen((await api.start({ schoolId, visitDate })).auditId); }
    catch (e) { show(await reportError(e, "Could not start the audit."), "error"); setBusy(false); }
  }
  return (
    <Modal isOpen onClose={() => !busy && onClose()} title="Start an audit"
      footer={<div style={right}><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} disabled={!visitDate} onClick={start}>Start</Button></div>}>
      <div style={{ display: "grid", gap: 14 }}>
        <Select label="Franchise" value={schoolId} onChange={e => setSchoolId(e.target.value)} options={schools.map(s => ({ value: s.schoolId, label: s.name }))} />
        <Input label="Day of the visit" type="date" value={visitDate} max={schoolToday()} onChange={e => setVisitDate(e.target.value)} />
        {draft && <p style={{ margin: 0, fontSize: 13 }}>There is already a draft for the visit on {fmtDate(draft.visitDate)}. <Button size="xs" variant="ghost" onClick={() => onOpen(draft.auditId)}>Continue it</Button></p>}
        <p style={{ ...muted, margin: 0 }}>It uses your checklist as it is now. The school sees nothing until you publish.</p>
      </div>
    </Modal>
  );
}

// ── Fixes ───────────────────────────────────────────────────────────────────

function Fixes({ fixes, reload }) {
  const waiting = fixes.some(f => f.status === "submitted");
  const [status, setStatus] = useState(waiting ? "submitted" : "open");
  const [school, setSchool] = useState("");
  const [back, setBack] = useState(null);
  const [busy, setBusy] = useState("");
  const { show } = useToast();
  const schools = [...new Map(fixes.map(f => [f.schoolId, f.name])).entries()];
  const mine = fixes.filter(f => !school || f.schoolId === school);
  const shown = mine.filter(f => f.status === status);
  const count = s => mine.filter(f => f.status === s).length;

  async function accept(f) {
    if (f.status === "open" && !window.confirm("Mark this fixed without proof from the school?")) return;
    setBusy(f.fixId);
    try { await api.acceptFix(f.fixId); show("Marked fixed.", "success"); await reload(); }
    catch (e) { show(await reportError(e, "Could not mark it fixed."), "error"); }
    finally { setBusy(""); }
  }
  return (
    <>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
        <Tabs variant="pill" activeTab={status} onChange={setStatus} tabs={[
          { id: "submitted", label: "To check", count: count("submitted") }, { id: "open", label: "Waiting for the school", count: count("open") }, { id: "done", label: "Fixed", count: count("done") }]} />
        {schools.length > 1 && <div style={{ width: 220 }}><Select aria-label="Franchise" value={school} onChange={e => setSchool(e.target.value)}
          options={[{ value: "", label: "Every franchise" }, ...schools.map(([value, label]) => ({ value, label }))]} /></div>}
      </div>
      {shown.length === 0 && <p style={muted}>{status === "submitted" ? "No proof is waiting to be checked." : status === "open" ? "No school has anything left to fix." : "Nothing has been fixed yet."}</p>}
      <div style={{ display: "grid", gap: 12 }}>
        {shown.map(f => (
          <FixCard key={f.fixId} fix={f} loadPhoto={api.fixPhoto} showSchool>
            {f.status !== "done" && (
              <div style={right}>
                {f.status === "submitted" && <Button size="sm" disabled={!!busy} onClick={() => setBack(f)}>Send back</Button>}
                <Button size="sm" variant={f.status === "submitted" ? "primary" : "ghost"} loading={busy === f.fixId} onClick={() => accept(f)}>Mark fixed</Button>
              </div>
            )}
          </FixCard>
        ))}
      </div>
      {back && <SendBack fix={back} onClose={() => setBack(null)} onDone={() => { setBack(null); reload(); }} />}
    </>
  );
}

function SendBack({ fix, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [dueDate, setDueDate] = useState(addDays(schoolToday(), 7));
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  async function send() {
    setBusy(true);
    try { await api.returnFix(fix.fixId, { reason, dueDate }); show("Sent back to the school.", "success"); onDone(); }
    catch (e) { show(await reportError(e, "Could not send it back."), "error"); setBusy(false); }
  }
  return (
    <Modal isOpen onClose={() => !busy && onClose()} title="Send back"
      footer={<div style={right}><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} disabled={!reason.trim() || !dueDate} onClick={send}>Send back</Button></div>}>
      <div style={{ display: "grid", gap: 14 }}>
        <p style={{ margin: 0, fontWeight: 600 }}>{fix.text}</p>
        <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 600 }}>What still needs to be done
          <textarea className="yd-input" rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
        </label>
        <Input label="Fix by" type="date" min={schoolToday()} value={dueDate} onChange={e => setDueDate(e.target.value)} />
      </div>
    </Modal>
  );
}

// ── Checklist ───────────────────────────────────────────────────────────────

let key = 0;
const withKey = x => ({ ...x, k: ++key });
const toForm = sections => sections.map(s => withKey({ ...s, points: s.points.map(withKey) }));
const move = (list, i, by) => { const l = [...list]; const [m] = l.splice(i, 1); l.splice(i + by, 0, m); return l; };

function Checklist({ onDirty }) {
  const [form, setForm] = useState(null);
  const [starter, setStarter] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    try { const t = await api.template(); setForm(toForm(t.sections)); setStarter(t.starter); }
    catch (e) { setError(await reportError(e, "Could not load the checklist.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const edit = fn => { setForm(fn); setChanged(true); onDirty(true); };
  const section = (i, patch) => edit(f => f.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const points = (i, fn) => edit(f => f.map((s, j) => (j === i ? { ...s, points: fn(s.points) } : s)));

  async function save() {
    setBusy(true);
    try {
      const t = await api.saveTemplate(form.map(s => ({ id: s.id, name: s.name, points: s.points.map(p => ({ id: p.id, text: p.text })) })));
      setForm(toForm(t.sections)); setStarter(false); setChanged(false); onDirty(false);
      show("Checklist saved. New audits will use it.", "success");
    } catch (e) { show(await reportError(e, "Could not save the checklist."), "error"); }
    finally { setBusy(false); }
  }

  if (!form) return error ? <ErrorLine error={error} onRetry={load} /> : <p style={muted}>Loading…</p>;
  return (
    <div style={{ display: "grid", gap: 14, maxWidth: 860 }}>
      <p style={{ margin: 0, fontSize: 14 }}>{starter ? "This is a starting checklist. Change it to match your brand. " : ""}Changes apply to audits you start from now on.</p>
      {form.map((s, i) => (
        <section key={s.k} style={{ ...card, padding: 16, display: "grid", gap: 8 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input className="yd-input" style={{ fontWeight: 700 }} aria-label={`Section ${i + 1} name`} placeholder="Section name" maxLength={80} value={s.name} onChange={e => section(i, { name: e.target.value })} />
            <RowButtons what={`section ${s.name}`} onUp={i > 0 && (() => edit(f => move(f, i, -1)))} onDown={i < form.length - 1 && (() => edit(f => move(f, i, 1)))}
              onRemove={() => { if (!s.points.some(p => p.text) || window.confirm(`Remove “${s.name}” and its ${s.points.length} points?`)) edit(f => f.filter((_, j) => j !== i)); }} />
          </div>
          {s.points.map((p, n) => (
            <div key={p.k} style={{ display: "flex", gap: 6, alignItems: "center", paddingLeft: 16 }}>
              <input className="yd-input" aria-label={`Point ${n + 1} in ${s.name}`} placeholder="What to check" maxLength={200} value={p.text}
                onChange={e => points(i, l => l.map((x, j) => (j === n ? { ...x, text: e.target.value } : x)))} />
              <RowButtons what={`point ${p.text}`} onUp={n > 0 && (() => points(i, l => move(l, n, -1)))} onDown={n < s.points.length - 1 && (() => points(i, l => move(l, n, 1)))}
                onRemove={() => points(i, l => l.filter((_, j) => j !== n))} />
            </div>
          ))}
          <div style={{ paddingLeft: 16 }}><Button size="sm" variant="ghost" leftIcon={<Plus size={14} />} onClick={() => points(i, l => [...l, withKey({ text: "" })])}>Add point</Button></div>
        </section>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <Button variant="outline" leftIcon={<Plus size={14} />} onClick={() => edit(f => [...f, withKey({ name: "", points: [withKey({ text: "" })] })])}>Add section</Button>
        <Button variant="primary" loading={busy} disabled={!changed} onClick={save}>Save checklist</Button>
      </div>
    </div>
  );
}

function RowButtons({ what, onUp, onDown, onRemove }) {
  return (
    <span style={{ display: "flex", flexShrink: 0 }}>
      <Button size="xs" variant="ghost" disabled={!onUp} onClick={onUp || undefined} aria-label={`Move ${what} up`}><ArrowUp size={13} /></Button>
      <Button size="xs" variant="ghost" disabled={!onDown} onClick={onDown || undefined} aria-label={`Move ${what} down`}><ArrowDown size={13} /></Button>
      <Button size="xs" variant="ghost" onClick={onRemove} aria-label={`Remove ${what}`}><X size={13} /></Button>
    </span>
  );
}
