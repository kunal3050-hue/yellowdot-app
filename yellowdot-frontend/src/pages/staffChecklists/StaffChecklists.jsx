/**
 * StaffChecklists.jsx — Staff Checklists
 * ─────────────────────────────────────────────────────────────────────
 * Tabs: My checklists (everyone) · Today · Checklists · History (managers:
 * holders of staff-checklists-manage). Staff tick items, with a note or a
 * photo; managers build checklists, start onboarding for a new joiner, and
 * follow completion. Overdue lists are chased by the server
 * (staffChecklistScheduler.js), not by this page.
 *
 * On a phone this page renders staffMobile/screens/PhoneChecklists.jsx:
 * my lists to tick. Building checklists is desktop only.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Archive, ClipboardList, Pencil, Play, Plus } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Badge, Input, Modal, Select, useToast } from "../../components/ui";
import staffChecklistService, { checklistError } from "../../services/staffChecklistService";
import PhoneChecklists from "../../staffMobile/screens/PhoneChecklists";
import RunPanel from "./RunPanel";
import ChecklistEditor from "./ChecklistEditor";
import { KIND_EMOJI, STATE, STATE_ORDER, addDays, assignText, dueText, fmtDate, localToday, peopleText, scheduleText } from "./checklistMeta";

export default function StaffChecklists() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState("");

  const loadMeta = useCallback(async () => {
    setMetaError("");
    try { setMeta(await staffChecklistService.meta()); }
    catch (e) { setMetaError(checklistError(e, "Could not open checklists.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadMeta(); }, [loadMeta]);

  const manage = !!meta?.can?.manage;
  const wanted = params.get("tab") || "mine";
  const tab = manage || wanted === "mine" ? wanted : "mine";
  const pickTab = t => setParams(t === "mine" ? {} : { tab: t }, { replace: true });

  if (isMobile) return <PhoneChecklists />;

  const header = <PageHeader title="Checklists" tag="Staff" subtitle="Daily duties, safety audits, onboarding and one-off lists" />;
  if (metaError) {
    return <PageShell header={header}><div style={errorBox}>{metaError} <Button size="xs" variant="ghost" onClick={loadMeta}>Try again</Button></div></PageShell>;
  }

  return (
    <PageShell header={header}>
      <div style={{ marginBottom: 16 }}>
        <Tabs
          tabs={[
            { id: "mine", label: "My checklists" },
            ...(manage ? [{ id: "today", label: "Today" }, { id: "checklists", label: "Checklists" }, { id: "history", label: "History" }] : []),
          ]}
          activeTab={tab} onChange={pickTab}
        />
      </div>
      {!meta ? <p style={muted}>Loading…</p>
        : tab === "today" ? <TodayTab toast={toast} />
        : tab === "checklists" ? <ChecklistsTab meta={meta} toast={toast} />
        : tab === "history" ? <HistoryTab meta={meta} toast={toast} />
        : <MineTab toast={toast} />}
    </PageShell>
  );
}

// ── My checklists ────────────────────────────────────────────────────

function MineTab({ toast }) {
  const [runs, setRuns] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setRuns(await staffChecklistService.mine()); }
    catch (e) { setError(checklistError(e, "Could not load your checklists.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (error) return <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  if (!runs) return <p style={muted}>Loading…</p>;
  if (!runs.length) return <Empty icon>Nothing to do right now. Lists assigned to you show up here on the day they are due.</Empty>;
  const replace = r => setRuns(list => list.map(x => (x.id === r.id ? r : x)));
  const left = runs.filter(r => r.status !== "done").length;
  return (
    <>
      <p style={{ ...muted, marginBottom: 12 }}>{left ? `${left} ${left === 1 ? "list" : "lists"} to finish.` : "All done for today. 🎉"}</p>
      <div style={{ display: "grid", gap: 12, maxWidth: 820 }}>
        {runs.map(r => <RunPanel key={r.id} run={r} onChange={replace} toast={toast} />)}
      </div>
    </>
  );
}

// ── Today ────────────────────────────────────────────────────────────

function TodayTab({ toast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    setError("");
    try { setData(await staffChecklistService.today()); }
    catch (e) { setError(checklistError(e, "Could not load today's lists.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (error) return <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  const t = data?.totals;
  const rows = (data?.runs || []).filter(r => !filter || r.state === filter)
    .sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.dueAt.localeCompare(b.dueAt));
  return (
    <>
      <KpiRow maxWidth={900}>
        <KpiCard label="Lists today" value={t?.total ?? "—"} loading={!data} />
        <KpiCard label="Done" value={t ? t.done + t.late : "—"} loading={!data} />
        <KpiCard label="Overdue" value={t?.overdue ?? "—"} loading={!data} />
        <KpiCard label="Still to do" value={t?.open ?? "—"} loading={!data} />
      </KpiRow>
      <div style={toolbar}>
        <div style={{ width: 180 }}>
          <Select aria-label="Show" value={filter} placeholder="Every list" options={STATE_ORDER.map(s => ({ value: s, label: STATE[s].label }))}
            onChange={e => setFilter(e.target.value)} />
        </div>
        <div style={{ flex: 1 }} />
        <Button size="sm" variant="ghost" onClick={load}>Refresh</Button>
      </div>
      {!data ? <p style={muted}>Loading…</p> : rows.length === 0 ? (
        <Empty icon>{data.runs.length ? "No lists in this state." : "No lists are due today. Create one on the Checklists tab."}</Empty>
      ) : (
        <RunTable rows={rows} onOpen={setOpen} />
      )}
      {open && (
        <Modal isOpen onClose={() => { setOpen(null); load(); }} size="wide" title={open.title}>
          <RunPanel run={open} showPeople toast={toast} onChange={r => { setOpen(r); setData(d => ({ ...d, runs: d.runs.map(x => (x.id === r.id ? r : x)) })); }} />
        </Modal>
      )}
    </>
  );
}

function RunTable({ rows, onOpen }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={table}>
        <thead>
          <tr>{["Checklist", "Who", "Due", "Progress", "Status"].map(h => <th key={h} style={th}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => onOpen(r)} tabIndex={0} onKeyDown={e => { if (e.key === "Enter") onOpen(r); }}>
              <td style={td}><span aria-hidden="true">{KIND_EMOJI[r.kind]} </span><strong>{r.title}</strong>{r.className && <div style={muted}>{r.className}</div>}</td>
              <td style={td}>{peopleText(r)}</td>
              <td style={td}>{dueText(r)}</td>
              <td style={td}>{r.doneCount} / {r.total}</td>
              <td style={td}><Badge variant={(STATE[r.state] || STATE.open).variant} dot>{(STATE[r.state] || STATE.open).label}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Checklists ───────────────────────────────────────────────────────

function ChecklistsTab({ meta, toast }) {
  const [list, setList] = useState(null);
  const [options, setOptions] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);        // checklist, or {} for new
  const [starting, setStarting] = useState(null);
  // Someone just hired: the page they were added on links here with their name.
  const [params] = useSearchParams();
  const joiner = params.get("joiner") || "";
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [l, o] = await Promise.all([staffChecklistService.checklists(showArchived), staffChecklistService.options()]);
      setList(l); setOptions(o);
    } catch (e) { setError(checklistError(e, "Could not load checklists.")); }
  }, [showArchived]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const archive = async c => {
    if (!window.confirm(`Archive “${c.title}”? No new lists will be made from it. Past lists stay in History.`)) return;
    try { await staffChecklistService.archive(c.id); toast("Checklist archived.", "success"); load(); }
    catch (e) { toast(checklistError(e), "error"); }
  };

  if (error) return <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  const groups = meta.kinds.map(k => ({ ...k, items: (list || []).filter(c => c.kind === k.id) })).filter(g => g.items.length);

  return (
    <>
      <div style={toolbar}>
        <label style={{ ...muted, display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
          <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> Show archived
        </label>
        <div style={{ flex: 1 }} />
        {meta.can.create && <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} disabled={!options} onClick={() => setEditing({})}>New checklist</Button>}
      </div>
      {joiner && list && (
        <p style={{ ...muted, fontSize: 13, marginBottom: 12 }}>
          {list.some(c => c.kind === "onboarding" && c.status === "active") ? `Press “Start for a new joiner” to begin ${joiner}'s onboarding.` : `Create an onboarding checklist first, then start it for ${joiner}.`}
        </p>
      )}
      {!list ? <p style={muted}>Loading…</p> : list.length === 0 ? (
        <Empty icon>No checklists yet. Start with your opening and closing duties: New checklist.</Empty>
      ) : groups.map(g => (
        <section key={g.id} style={{ marginBottom: 20 }}>
          <h3 style={h3}>{KIND_EMOJI[g.id]} {g.label}</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {g.items.map(c => (
              <div key={c.id} style={{ ...panel, display: "flex", gap: 12, alignItems: "center", opacity: c.status === "archived" ? 0.6 : 1 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>{c.title}</strong>
                    {c.status === "archived" && <Badge>Archived</Badge>}
                  </div>
                  <div style={muted}>{c.items.length} items · {scheduleText(c, meta.days)} · {assignText(c, meta.roles, options?.staff)}</div>
                </div>
                {c.status === "active" && (
                  <div style={{ display: "flex", gap: 4 }}>
                    {c.kind === "onboarding" && meta.can.create && (
                      <Button size="sm" variant="outline" leftIcon={<Play size={14} />} onClick={() => setStarting(c)}>Start for a new joiner</Button>
                    )}
                    {meta.can.edit && <Button size="sm" variant="ghost" leftIcon={<Pencil size={14} />} onClick={() => setEditing(c)}>Edit</Button>}
                    {meta.can.delete && <Button size="sm" variant="ghost" leftIcon={<Archive size={14} />} onClick={() => archive(c)}>Archive</Button>}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
      {editing && (
        <ChecklistEditor checklist={editing.id ? editing : null} meta={meta} options={options} toast={toast}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {starting && <StartOnboarding checklist={starting} joiner={joiner} options={options} toast={toast} onClose={() => setStarting(null)} />}
    </>
  );
}

function StartOnboarding({ checklist, joiner, options, toast, onClose }) {
  const [who, setWho] = useState("");
  const [name, setName] = useState(joiner);
  const [dueDate, setDueDate] = useState(() => addDays(localToday(), 7));
  const [saving, setSaving] = useState(false);
  const start = async () => {
    setSaving(true);
    try {
      await staffChecklistService.startOnboarding(checklist.id, who ? { subjectUserId: who, dueDate } : { subjectName: name, dueDate });
      toast("Onboarding started. It is on the assignees' lists now.", "success");
      onClose();
    } catch (e) { toast(checklistError(e), "error"); }
    finally { setSaving(false); }
  };
  return (
    <Modal isOpen onClose={onClose} title={`Start “${checklist.title}”`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={(!who && !name.trim()) || !dueDate} onClick={start}>Start</Button></>}>
      <Select label="New joiner who already has a login" value={who} placeholder="Not in the app yet"
        options={(options?.staff || []).map(s => ({ value: s.userId, label: s.name }))} onChange={e => setWho(e.target.value)} />
      {!who && <div style={{ marginTop: 10 }}><Input label="Their name" value={name} maxLength={80} placeholder="Kavya Patil" onChange={e => setName(e.target.value)} /></div>}
      <div style={{ marginTop: 10, width: 200 }}><Input label="Finish by" type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} /></div>
    </Modal>
  );
}

// ── History ──────────────────────────────────────────────────────────

function HistoryTab({ meta, toast }) {
  const today = localToday();
  const [from, setFrom] = useState(() => addDays(today, -29));
  const [to, setTo] = useState(today);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(null);
  const [view, setView] = useState("checklists");

  const load = useCallback(async () => {
    setError(""); setData(null);
    try { setData(await staffChecklistService.compliance(from, to)); }
    catch (e) { setError(checklistError(e, "Could not load the history.")); }
  }, [from, to]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const t = data?.totals;
  const tableRows = useMemo(() => (view === "people" ? data?.byPerson : data?.byChecklist) || [], [data, view]);

  return (
    <>
      <div style={toolbar}>
        <div style={{ width: 160 }}><Input label="From" type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div style={{ width: 160 }}><Input label="To" type="date" value={to} min={from} max={today} onChange={e => setTo(e.target.value)} /></div>
        <div style={{ flex: 1 }} />
        <Link to="/report-center?tab=checklists" style={{ fontSize: 13 }}>Download in Report Center</Link>
      </div>
      {error ? <div style={errorBox}>{error}</div> : (
        <>
          <KpiRow maxWidth={900}>
            <KpiCard label="Lists" value={t?.total ?? "—"} loading={!data} />
            <KpiCard label="Completed" value={t ? `${t.rate}%` : "—"} loading={!data} />
            <KpiCard label="On time" value={t ? `${t.onTimeRate}%` : "—"} loading={!data} />
            <KpiCard label="Missed or overdue" value={t ? t.missed + t.overdue : "—"} loading={!data} />
          </KpiRow>
          <div style={{ margin: "8px 0 12px" }}>
            <Tabs variant="pill" tabs={[{ id: "checklists", label: "By checklist" }, { id: "people", label: "By person" }, { id: "runs", label: "Every list" }]} activeTab={view} onChange={setView} />
          </div>
          {!data ? <p style={muted}>Loading…</p> : data.runs.length === 0 ? <Empty icon>No lists were due in these dates.</Empty>
            : view === "runs" ? <RunTable rows={data.runs} onOpen={setOpen} /> : (
              <div style={{ overflowX: "auto" }}>
                <table style={table}>
                  <thead><tr>{[view === "people" ? "Name" : "Checklist", "Lists", "On time", "Late", "Overdue", "Missed", "Completed", "On time %"].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>
                    {tableRows.map(r => (
                      <tr key={r.checklistId || r.userId}>
                        <td style={td}><strong>{r.title || r.name || "—"}</strong>{r.kind && <span style={muted}> · {meta.kinds.find(k => k.id === r.kind)?.label}</span>}</td>
                        <td style={td}>{r.total}</td><td style={td}>{r.done}</td><td style={td}>{r.late}</td>
                        <td style={td}>{r.overdue}</td><td style={td}>{r.missed}</td>
                        <td style={td}><Rate value={r.rate} /></td><td style={td}>{r.onTimeRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p style={{ ...muted, marginTop: 8 }}>Lists not yet due are left out of the percentages. {fmtDate(data.from)} – {fmtDate(data.to)}.</p>
              </div>
            )}
        </>
      )}
      {open && (
        <Modal isOpen onClose={() => { setOpen(null); load(); }} size="wide" title={open.title}>
          <RunPanel run={open} showPeople toast={toast} onChange={setOpen} />
        </Modal>
      )}
    </>
  );
}

function Rate({ value }) {
  const color = value >= 90 ? "var(--yd-success)" : value >= 70 ? "var(--yd-warning, #B45309)" : "var(--yd-danger)";
  return <strong style={{ color }}>{value}%</strong>;
}

function Empty({ icon, children }) {
  return (
    <div style={empty}>
      {icon && <ClipboardList size={28} style={{ opacity: 0.6, marginBottom: 8 }} />}
      <p style={{ margin: 0 }}>{children}</p>
    </div>
  );
}

const muted    = { color: "var(--yd-text-muted)", fontSize: 12 };
const h3       = { fontSize: 14, fontWeight: 700, color: "var(--yd-charcoal)", margin: "0 0 8px" };
const toolbar  = { display: "flex", alignItems: "flex-end", gap: 12, margin: "14px 0", flexWrap: "wrap" };
const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const empty    = { textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
const panel    = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: "12px 14px", background: "var(--yd-surface)" };
const table    = { width: "100%", borderCollapse: "collapse", fontSize: 13, background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12 };
const th       = { textAlign: "left", padding: "10px 12px", fontSize: 12, color: "var(--yd-text-muted)", fontWeight: 600, borderBottom: "1px solid var(--yd-border)" };
const td       = { padding: "10px 12px", borderBottom: "1px solid var(--yd-border)", color: "var(--yd-charcoal)", verticalAlign: "top" };
