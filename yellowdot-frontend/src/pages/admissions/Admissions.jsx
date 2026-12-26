/**
 * Admissions.jsx — Admissions & Enquiries (module 37)
 * ─────────────────────────────────────────────────────────────────────
 * Every family who asks about the school: when they called or walked in,
 * who is following up and when, whether they toured, and how it ended:
 * admitted (through the Add Student wizard, prefilled) or lost, with why.
 *
 * Tabs: Enquiries (the list, filtered) · Board (a column per stage, drag to
 * move) · Follow-ups (due today and late) · Numbers (the funnel).
 * One drawer shows an enquiry; the Admit and Lost dialogs live here so the
 * board can use them too.
 *
 * URL: ?tab=board|followups|numbers, ?open=<id> opens an enquiry (the
 * morning alert links to ?tab=followups).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { UserPlus, Search, Inbox } from "lucide-react";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Modal, Select, Badge, useToast } from "../../components/ui";
import enquiryService, { enquiryError } from "../../services/enquiryService";
import { schoolToday } from "../../utils/schoolDate";
import EnquiryForm from "./EnquiryForm";
import EnquiryDrawer from "./EnquiryDrawer";
import PipelineBoard from "./PipelineBoard";
import FunnelNumbers from "./FunnelNumbers";
import { STAGE_STYLE, labelOf, fmtDate, followUpText, blankEnquiry, fieldsOf, card, muted, errorBox } from "./admissionsMeta";

const TABS = ["list", "board", "followups", "numbers"];

export default function Admissions() {
  const navigate = useNavigate();
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get("tab")) ? params.get("tab") : "list";
  const openId = params.get("open") || "";

  const [meta, setMeta] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ stage: "open", source: "", assignedTo: "", q: "" });
  const [mineOnly, setMineOnly] = useState(false);

  const [form, setForm] = useState(null);           // { editing: enquiry | null, initial }
  const [saving, setSaving] = useState(false);
  const [admitting, setAdmitting] = useState(null);
  const [losing, setLosing] = useState(null);       // { enquiry, after }
  const [lost, setLost] = useState({ lostReason: "", note: "" });

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: key === "open" ? false : true });
  };

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [m, list] = await Promise.all([enquiryService.meta(), enquiryService.list()]);
      setMeta(m); setRows(list);
    } catch (e) { setError(enquiryError(e, "Could not load enquiries.")); }
    finally { setLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const today = schoolToday();
  /** Keep the list in step after any change; follow-up state is worked out here as on the server. */
  const upsert = useCallback(saved => {
    if (!saved) return;
    const open = ["new", "contacted", "tour_booked", "toured", "form_given"].includes(saved.stage);
    const followUp = !open || !saved.nextFollowUpAt ? "" : saved.nextFollowUpAt < today ? "overdue" : saved.nextFollowUpAt === today ? "today" : "later";
    const row = { ...saved, followUp };
    setRows(list => (list.some(r => r.id === row.id) ? list.map(r => (r.id === row.id ? row : r)) : [row, ...list]));
  }, [today]);

  // ── Derived ────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    const month = today.slice(0, 7);
    return {
      open: rows.filter(r => meta?.openStages.includes(r.stage)).length,
      due: rows.filter(r => r.followUp === "today" || r.followUp === "overdue").length,
      late: rows.filter(r => r.followUp === "overdue").length,
      newThisMonth: rows.filter(r => r.createdAt.slice(0, 7) === month).length,
      admittedThisMonth: rows.filter(r => r.stage === "admitted" && r.admittedAt.slice(0, 7) === month).length,
    };
  }, [rows, meta, today]);

  const shown = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return rows.filter(r => {
      if (filters.stage === "open" ? !meta?.openStages.includes(r.stage) : filters.stage && r.stage !== filters.stage) return false;
      if (filters.source && r.source !== filters.source) return false;
      if (filters.assignedTo === "none" ? !!r.assignedTo : filters.assignedTo && r.assignedTo?.id !== filters.assignedTo) return false;
      if (q) {
        const hay = `${r.childName} ${r.parentName} ${r.email} ${r.locality}`.toLowerCase();
        if (!hay.includes(q) && !(digits.length >= 3 && r.phone.replace(/\D/g, "").includes(digits))) return false;
      }
      return true;
    });
  }, [rows, filters, meta]);

  const followUps = useMemo(() => {
    const due = rows.filter(r => (r.followUp === "today" || r.followUp === "overdue") && (!mineOnly || r.assignedTo?.id === meta?.me));
    due.sort((a, b) => a.nextFollowUpAt.localeCompare(b.nextFollowUpAt));
    return { overdue: due.filter(r => r.followUp === "overdue"), today: due.filter(r => r.followUp === "today") };
  }, [rows, mineOnly, meta]);

  // ── Actions ────────────────────────────────────────────────────────
  async function saveForm(f) {
    setSaving(true);
    try {
      const body = { ...f, assignedTo: f.assignedTo || null };
      const saved = form.editing ? await enquiryService.update(form.editing.id, body) : await enquiryService.create(body);
      upsert(saved);
      toast(form.editing ? "Enquiry updated." : `Enquiry for ${saved.childName} logged.`, "success");
      setForm(null);
      if (!form.editing) setParam("open", saved.id);
    } catch (e) { toast(enquiryError(e, "Could not save the enquiry."), "error"); }
    finally { setSaving(false); }
  }

  async function moveOnBoard(e, stage) {
    if (stage === "admitted") return setAdmitting(e);
    if (stage === "lost") return startLosing(e);
    if (e.stage === "admitted" || e.stage === "lost") return toast("Open the enquiry to reopen it first.", "error");
    upsert({ ...e, stage });   // feels instant; put back if the server refuses
    try { upsert(await enquiryService.move(e.id, { stage })); }
    catch (err) { upsert(e); toast(enquiryError(err, "Could not move the enquiry."), "error"); }
  }

  function startLosing(e, after) {
    setLost({ lostReason: "", note: "" });
    setLosing({ enquiry: e, after });
  }

  async function confirmLost() {
    setSaving(true);
    try {
      const saved = await enquiryService.move(losing.enquiry.id, { stage: "lost", lostReason: lost.lostReason, note: lost.note });
      upsert(saved);
      await losing.after?.();
      toast(`${saved.childName}'s enquiry marked lost.`, "success");
      setLosing(null);
    } catch (e) { toast(enquiryError(e, "Could not close the enquiry."), "error"); }
    finally { setSaving(false); }
  }

  const goAdmit = e => navigate(`/students/new?fromEnquiry=${encodeURIComponent(e.id)}`);

  // ── Render ─────────────────────────────────────────────────────────
  const can = meta?.can || {};
  const header = (
    <PageHeader
      title="Admissions"
      subtitle="Every family who has asked about the school, and where each one stands"
      onRefresh={load}
      actions={can.create && meta && (
        <Button variant="primary" size="sm" leftIcon={<UserPlus size={14} />} onClick={() => setForm({ editing: null, initial: blankEnquiry(meta) })}>
          New enquiry
        </Button>
      )}
    />
  );

  return (
    <PageShell
      header={header}
      kpis={
        <KpiRow maxWidth={960}>
          <KpiCard label="Open enquiries" value={counts.open} loading={loading} onClick={() => { setFilters(f => ({ ...f, stage: "open" })); setParam("tab", ""); }} />
          <KpiCard label="Follow-ups due" value={counts.due} loading={loading}
            comparison={counts.late ? `${counts.late} late` : undefined} onClick={() => setParam("tab", "followups")} />
          <KpiCard label="New this month" value={counts.newThisMonth} loading={loading} />
          <KpiCard label="Admitted this month" value={counts.admittedThisMonth} loading={loading} onClick={() => setParam("tab", "numbers")} />
        </KpiRow>
      }
    >
      <div style={{ marginBottom: 16 }}>
        <Tabs
          tabs={[
            { id: "list", label: "Enquiries" },
            { id: "board", label: "Board" },
            { id: "followups", label: "Follow-ups", count: counts.due || undefined },
            { id: "numbers", label: "Numbers" },
          ]}
          activeTab={tab} onChange={id => setParam("tab", id === "list" ? "" : id)}
        />
      </div>

      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>}
      {loading && !meta && <p style={muted}>Loading…</p>}

      {meta && tab === "list" && (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
            <div style={{ position: "relative" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--yd-text-muted)" }} />
              <input className="yd-input" style={{ paddingLeft: 30, width: 240 }} aria-label="Search enquiries"
                placeholder="Child, parent or phone" value={filters.q} onChange={e => setFilters(f => ({ ...f, q: e.target.value }))} />
            </div>
            <Select aria-label="Stage" style={{ width: 170 }} value={filters.stage} onChange={e => setFilters(f => ({ ...f, stage: e.target.value }))}
              options={[{ value: "open", label: "All open" }, { value: "", label: "Every stage" }, ...meta.stages.map(s => ({ value: s.id, label: s.label }))]} />
            <Select aria-label="Source" style={{ width: 170 }} value={filters.source} onChange={e => setFilters(f => ({ ...f, source: e.target.value }))}
              options={[{ value: "", label: "Any source" }, ...meta.sources.map(s => ({ value: s.id, label: s.label }))]} />
            <Select aria-label="Assigned to" style={{ width: 180 }} value={filters.assignedTo} onChange={e => setFilters(f => ({ ...f, assignedTo: e.target.value }))}
              options={[{ value: "", label: "Anyone" }, { value: "none", label: "Nobody" }, ...meta.assignees.map(a => ({ value: a.id, label: a.id === meta.me ? `${a.name} (me)` : a.name }))]} />
            <span style={{ ...muted, marginLeft: "auto" }}>{shown.length} shown</span>
          </div>
          {shown.length === 0
            ? <Empty text={rows.length ? "No enquiries match these filters." : "No enquiries yet. Log the next call or walk-in with New enquiry."} />
            : <EnquiryTable rows={shown} meta={meta} onOpen={id => setParam("open", id)} />}
        </>
      )}

      {meta && tab === "board" && (
        <PipelineBoard enquiries={rows} meta={meta} canMove={!!can.edit} onOpen={id => setParam("open", id)} onDrop={moveOnBoard} />
      )}

      {meta && tab === "followups" && (
        <>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, marginBottom: 14, cursor: "pointer" }}>
            <input type="checkbox" checked={mineOnly} onChange={e => setMineOnly(e.target.checked)} /> Only mine
          </label>
          {!followUps.overdue.length && !followUps.today.length
            ? <Empty text={mineOnly ? "Nothing for you to follow up today." : "No follow-ups due today. Well done."} />
            : (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                {[["Late", followUps.overdue], ["Due today", followUps.today]].filter(([, l]) => l.length).map(([title, list]) => (
                  <div key={title}>
                    <h3 style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "var(--yd-charcoal)" }}>{title} · {list.length}</h3>
                    <EnquiryTable rows={list} meta={meta} onOpen={id => setParam("open", id)} />
                  </div>
                ))}
              </div>
            )}
        </>
      )}

      {meta && tab === "numbers" && <FunnelNumbers meta={meta} />}

      {meta && (
        <EnquiryDrawer
          id={openId} meta={meta} onClose={() => setParam("open", "")} onChanged={upsert}
          onEdit={e => setForm({ editing: e, initial: fieldsOf(e) })}
          onAdmit={setAdmitting} onLose={startLosing}
        />
      )}

      {form && meta && (
        <EnquiryForm open editing={form.editing} initial={form.initial} meta={meta} saving={saving}
          onClose={() => setForm(null)} onSave={saveForm} />
      )}

      <Modal
        isOpen={!!admitting} onClose={() => setAdmitting(null)} title={admitting ? `Admit ${admitting.childName}?` : ""}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="sm" onClick={() => setAdmitting(null)}>Not yet</Button>
            <Button variant="primary" size="sm" onClick={() => goAdmit(admitting)}>Open Add Student</Button>
          </div>
        }
      >
        <p style={{ marginTop: 0, fontSize: 14 }}>
          Add Student opens with the child's and parent's details from this enquiry filled in.
          Check them, add the rest, and save. The enquiry is then marked Admitted and linked to the new student.
        </p>
      </Modal>

      <Modal
        isOpen={!!losing} onClose={() => !saving && setLosing(null)} title={losing ? `Mark ${losing.enquiry.childName}'s enquiry lost` : ""}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="sm" onClick={() => setLosing(null)} disabled={saving}>Cancel</Button>
            <Button variant="danger" size="sm" onClick={confirmLost} loading={saving} disabled={!lost.lostReason}>Mark lost</Button>
          </div>
        }
      >
        {meta && (
          <div style={{ display: "grid", gap: 12 }}>
            <Select label="Why? *" placeholder="Pick a reason" value={lost.lostReason}
              options={meta.lostReasons.map(r => ({ value: r.id, label: r.label }))}
              onChange={e => setLost(l => ({ ...l, lostReason: e.target.value }))} />
            <div>
              <label className="yd-label" htmlFor="lost-note">Anything to add</label>
              <textarea id="lost-note" className="yd-input" rows={3} maxLength={1000} style={{ resize: "vertical", height: "auto", width: "100%" }}
                value={lost.note} onChange={e => setLost(l => ({ ...l, note: e.target.value }))} placeholder="Optional" />
            </div>
            <p style={{ ...muted, margin: 0 }}>It stays in the list and the numbers, and can be reopened.</p>
          </div>
        )}
      </Modal>
    </PageShell>
  );
}

function EnquiryTable({ rows, meta, onOpen }) {
  return (
    <div style={{ ...card, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: "left", color: "var(--yd-text-muted)", fontSize: 12 }}>
            {["Child", "Parent", "Programme", "Stage", "Follow-up", "Assigned", "Source", "Logged"].map(h => <th key={h} style={th}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id} onClick={() => onOpen(r.id)} style={{ cursor: "pointer", borderTop: "1px solid var(--yd-border)" }}
              onKeyDown={e => { if (e.key === "Enter") onOpen(r.id); }} tabIndex={0}>
              <td style={{ ...td, fontWeight: 600, color: "var(--yd-charcoal)" }}>{r.childName}</td>
              <td style={td}>{r.parentName}<div style={{ ...muted, fontSize: 12 }}>{r.phone}</div></td>
              <td style={td}>{r.classSought || "—"}</td>
              <td style={td}><Badge variant={STAGE_STYLE[r.stage]?.badge}>{labelOf(meta.stages, r.stage)}</Badge></td>
              <td style={{ ...td, color: r.followUp === "overdue" ? "var(--yd-danger)" : r.followUp === "today" ? "var(--yd-charcoal)" : "var(--yd-text-muted)", fontWeight: r.followUp === "overdue" || r.followUp === "today" ? 600 : 400 }}>
                {r.followUp ? followUpText(r) : "—"}
              </td>
              <td style={td}>{r.assignedTo?.name || <span style={muted}>Nobody</span>}</td>
              <td style={td}>{labelOf(meta.sources, r.source)}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(r.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Empty({ text }) {
  return (
    <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14 }}>
      <Inbox size={28} style={{ marginBottom: 8, opacity: 0.6 }} />
      <p style={{ margin: 0, fontSize: 14 }}>{text}</p>
    </div>
  );
}

const th = { padding: "10px 12px", fontWeight: 600 };
const td = { padding: "10px 12px", verticalAlign: "top" };
