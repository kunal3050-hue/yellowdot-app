/**
 * Admissions.jsx — Enquiries (module 37; the page was called Admissions until 2026-12-31)
 * ─────────────────────────────────────────────────────────────────────
 * Every family who asks about the school and what to do next with each.
 *
 * The stage strip is the filter (All open, then each stage, then Admitted
 * and Lost this month). Each family is one row with how far they got, the
 * next step and one button for it. The side column lists who to call today
 * and how this month went. Board (a column per stage, drag to move) and
 * Numbers (the funnel by period) are the other two views.
 *
 * URL: ?tab=board|numbers, ?tab=followups (the morning alert) shows the
 * calls due, ?open=<id> opens a family. The Admit, Lost and Book tour
 * dialogs live here so the rows, board and panel share them.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { UserPlus, Search, Phone, BarChart3 } from "lucide-react";
import { PageHeader, Button, Modal, Select, Input, useToast } from "../../components/ui";
import enquiryService, { enquiryError } from "../../services/enquiryService";
import { schoolToday } from "../../utils/schoolDate";
import EnquiryForm from "./EnquiryForm";
import EnquiryDrawer from "./EnquiryDrawer";
import PipelineBoard from "./PipelineBoard";
import FunnelNumbers from "./FunnelNumbers";
import Face from "./Face";
import {
  labelOf, fmtDate, blankEnquiry, fieldsOf, addDays, dayText, ageText, nextStep, byUrgency, OPEN_FLOW,
} from "./admissionsMeta";
import "./admissions.css";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** To call today: late, due today, or new with no date set yet. */
const isDue = r => r.followUp === "today" || r.followUp === "overdue" || (r.stage === "new" && !r.nextFollowUpAt);

export default function Admissions() {
  const navigate = useNavigate();
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const view = tabParam === "board" ? "board" : tabParam === "numbers" ? "numbers" : "list";
  const openId = params.get("open") || "";

  const [meta, setMeta] = useState(null);
  const [rows, setRows] = useState([]);
  const [month, setMonth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stage, setStage] = useState(tabParam === "followups" ? "due" : "open");
  const [source, setSource] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [q, setQ] = useState("");

  const [form, setForm] = useState(null);            // { editing: enquiry | null, initial }
  const [saving, setSaving] = useState(false);
  const [admitting, setAdmitting] = useState(null);
  const [losing, setLosing] = useState(null);        // { enquiry, after }
  const [lost, setLost] = useState({ lostReason: "", note: "" });
  const [touring, setTouring] = useState(null);      // { enquiry, date }
  const [busyId, setBusyId] = useState("");

  const today = schoolToday();
  const thisMonth = today.slice(0, 7);

  const setParam = useCallback((key, value) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: key !== "open" });
  }, [setParams]);

  const loadMonth = useCallback(() => {
    enquiryService.summary().then(setMonth).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [m, list] = await Promise.all([enquiryService.meta(), enquiryService.list()]);
      setMeta(m); setRows(list);
    } catch (e) { setError(enquiryError(e, "Could not load enquiries.")); }
    finally { setLoading(false); }
    loadMonth();
  }, [loadMonth]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  /** Keep the list in step after any change; follow-up state is worked out here as on the server. */
  const upsert = useCallback(saved => {
    if (!saved) return;
    const open = OPEN_FLOW.includes(saved.stage);
    const followUp = !open || !saved.nextFollowUpAt ? "" : saved.nextFollowUpAt < today ? "overdue" : saved.nextFollowUpAt === today ? "today" : "later";
    const row = { ...saved, followUp };
    setRows(list => (list.some(r => r.id === row.id) ? list.map(r => (r.id === row.id ? row : r)) : [row, ...list]));
    loadMonth();
  }, [today, loadMonth]);

  // ── Derived ────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    const c = { open: 0, due: 0, late: 0, admitted: 0, lost: 0 };
    OPEN_FLOW.forEach(s => { c[s] = 0; });
    rows.forEach(r => {
      if (OPEN_FLOW.includes(r.stage)) {
        c.open += 1; c[r.stage] += 1;
        if (isDue(r)) c.due += 1;
        if (r.followUp === "overdue") c.late += 1;
      }
      if (r.stage === "admitted" && (r.admittedAt || "").slice(0, 7) === thisMonth) c.admitted += 1;
      if (r.stage === "lost" && (r.lostAt || "").slice(0, 7) === thisMonth) c.lost += 1;
    });
    return c;
  }, [rows, thisMonth]);

  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    const digits = text.replace(/\D/g, "");
    return rows.filter(r => {
      const open = OPEN_FLOW.includes(r.stage);
      if (stage === "open" && !open) return false;
      if (stage === "due" && !(open && isDue(r))) return false;
      if (stage === "admitted" && !(r.stage === "admitted" && (r.admittedAt || "").slice(0, 7) === thisMonth)) return false;
      if (stage === "lost" && !(r.stage === "lost" && (r.lostAt || "").slice(0, 7) === thisMonth)) return false;
      if (OPEN_FLOW.includes(stage) && r.stage !== stage) return false;
      if (source && r.source !== source) return false;
      if (assignedTo === "me" ? r.assignedTo?.id !== meta?.me : assignedTo === "none" ? !!r.assignedTo : assignedTo && r.assignedTo?.id !== assignedTo) return false;
      if (text) {
        const hay = `${r.childName} ${r.parentName} ${r.email} ${r.locality}`.toLowerCase();
        if (!hay.includes(text) && !(digits.length >= 3 && r.phone.replace(/\D/g, "").includes(digits))) return false;
      }
      return true;
    }).sort(stage === "admitted" || stage === "lost"
      ? (a, b) => (b.stageChangedAt || "").localeCompare(a.stageChangedAt || "")
      : byUrgency);
  }, [rows, stage, source, assignedTo, q, meta, thisMonth]);

  const openRow = rows.find(r => r.id === openId);
  const openKey = openRow ? [openRow.stage, openRow.nextFollowUpAt, openRow.updatedAt, openRow.lastActivityAt, openRow.lostAt].join("|") : "";

  const callToday = useMemo(() => rows.filter(r => OPEN_FLOW.includes(r.stage) && isDue(r)).sort(byUrgency), [rows]);

  // ── Actions ────────────────────────────────────────────────────────
  const openFamily = id => setParam("open", id);

  async function saveForm(f) {
    setSaving(true);
    try {
      const body = { ...f, assignedTo: f.assignedTo || null };
      const saved = form.editing ? await enquiryService.update(form.editing.id, body) : await enquiryService.create(body);
      upsert(saved);
      toast(form.editing ? "Enquiry updated." : `Enquiry for ${saved.childName} saved.`, "success");
      setForm(null);
      if (!form.editing) openFamily(saved.id);
    } catch (e) { toast(enquiryError(e, "Could not save the enquiry."), "error"); }
    finally { setSaving(false); }
  }

  /** Move to an open stage. Toured and Form given set a call back two days on. */
  async function moveTo(e, to, extra = {}) {
    setBusyId(e.id);
    try {
      const body = { stage: to, ...extra };
      if (body.nextFollowUpAt === undefined && (to === "toured" || to === "form_given")) body.nextFollowUpAt = addDays(today, 2);
      const saved = await enquiryService.move(e.id, body);
      upsert(saved);
      const back = saved.nextFollowUpAt && to !== "tour_booked" ? ` Call back ${dayText(saved.nextFollowUpAt, today)}.` : "";
      toast(to === "tour_booked" ? `Tour booked for ${dayText(saved.nextFollowUpAt, today)}.` : `${saved.childName}: ${labelOf(meta.stages, to)}.${back}`, "success");
      return saved;
    } catch (err) { toast(enquiryError(err, "Could not move the enquiry."), "error"); return null; }
    finally { setBusyId(""); }
  }

  /** The one button on a row (and in the panel's Next box). */
  function act(e, action) {
    if (!action) return;
    if (action.kind === "call") return openFamily(e.id);
    if (action.kind === "tour") return setTouring({ enquiry: e, date: addDays(today, 1) });
    if (action.kind === "admit") return setAdmitting(e);
    return moveTo(e, action.stage);
  }

  async function confirmTour() {
    const saved = await moveTo(touring.enquiry, "tour_booked", { nextFollowUpAt: touring.date });
    if (saved) setTouring(null);
  }

  async function moveOnBoard(e, to) {
    if (to === "admitted") return setAdmitting(e);
    if (to === "lost") return startLosing(e);
    if (e.stage === "admitted" || e.stage === "lost") return toast("Open the family to reopen it first.", "error");
    if (to === "tour_booked") return setTouring({ enquiry: e, date: addDays(today, 1) });
    upsert({ ...e, stage: to });   // feels instant; put back if the server refuses
    const saved = await moveTo(e, to);
    if (!saved) upsert(e);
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
  const newEnquiry = () => setForm({ editing: null, initial: blankEnquiry(meta) });

  // ── Render ─────────────────────────────────────────────────────────
  const can = meta?.can || {};
  const d = new Date(`${today}T00:00:00Z`);
  const monthName = MONTH_NAMES[d.getUTCMonth()];
  const subtitle = meta
    ? `${DAY_NAMES[d.getUTCDay()].slice(0, 3)} ${fmtDate(today)} · ${counts.open} ${counts.open === 1 ? "family" : "families"} asking · ${counts.due} to call today`
    : "Every family who has asked about the school";

  const strip = [
    { id: "open", n: counts.open, label: "All open" },
    ...OPEN_FLOW.map(s => ({ id: s, n: counts[s], label: labelOf(meta?.stages, s) })),
  ];

  return (
    <div className="ad">
      <PageHeader
        title="Enquiries"
        subtitle={subtitle}
        actions={meta && (
          <>
            {view === "numbers"
              ? <button type="button" className="ad-btn" onClick={() => setParam("tab", "")}>Back to families</button>
              : <button type="button" className="ad-btn" onClick={() => setParam("tab", "numbers")}><BarChart3 size={15} /> Numbers</button>}
            {can.create && <button type="button" className="ad-btn ad-btn--main" onClick={newEnquiry}><UserPlus size={15} /> New enquiry</button>}
          </>
        )}
      />

      {error && <div className="ad-error">{error} <button type="button" className="ad-link" onClick={load}>Try again</button></div>}
      {loading && !meta && <p className="ad-soft">Loading…</p>}

      {meta && view === "numbers" && <FunnelNumbers meta={meta} />}

      {meta && view !== "numbers" && (
        <>
          <div className="ad-strip" role="group" aria-label="Show families by stage">
            {strip.map(s => (
              <button key={s.id} type="button" aria-pressed={stage === s.id}
                className={`ad-st ad-st--flow${stage === s.id ? " ad-st--on" : ""}`}
                onClick={() => { setStage(s.id); if (view === "board") setParam("tab", ""); }}>
                <b>{s.n}</b><span>{s.label}</span>
              </button>
            ))}
            <span className="ad-strip-gap" />
            {[["admitted", counts.admitted, `Admitted in ${monthName.slice(0, 3)}`], ["lost", counts.lost, `Lost in ${monthName.slice(0, 3)}`]].map(([id, n, label]) => (
              <button key={id} type="button" aria-pressed={stage === id}
                className={`ad-st ad-st--end${stage === id ? " ad-st--on" : ""}`}
                onClick={() => { setStage(id); if (view === "board") setParam("tab", ""); }}>
                <b>{n}</b><span>{label}</span>
              </button>
            ))}
          </div>

          <div className={`ad-body${view === "board" ? " ad-body--full" : ""}`}>
            <div>
              <div className="ad-tools">
                <label className="ad-search">
                  <Search size={15} aria-hidden="true" />
                  <input aria-label="Search families" placeholder="Child, parent or phone" value={q} onChange={e => setQ(e.target.value)} />
                </label>
                <select aria-label="Assigned to" value={assignedTo} onChange={e => setAssignedTo(e.target.value)}>
                  <option value="">Anyone's</option>
                  {meta.assignees.some(a => a.id === meta.me) && <option value="me">Mine</option>}
                  <option value="none">Not assigned</option>
                  {meta.assignees.filter(a => a.id !== meta.me).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <select aria-label="How they heard of us" value={source} onChange={e => setSource(e.target.value)}>
                  <option value="">Any source</option>
                  {meta.sources.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
                <div className="ad-seg" role="group" aria-label="View">
                  <button type="button" aria-pressed={view === "list"} onClick={() => setParam("tab", "")}>List</button>
                  <button type="button" aria-pressed={view === "board"} onClick={() => setParam("tab", "board")}>Board</button>
                </div>
              </div>

              {view === "list" && stage === "due" && (
                <p className="ad-filter-note">Showing who to call today. <button type="button" className="ad-link" onClick={() => setStage("open")}>Show all open</button></p>
              )}

              {view === "board" ? (
                <PipelineBoard enquiries={rows} meta={meta} canMove={!!can.edit} onOpen={openFamily} onDrop={moveOnBoard} />
              ) : (
                <div className="ad-card ad-list">
                  {shown.length === 0 ? (
                    <Empty rows={rows} stage={stage} filtered={!!(q || source || assignedTo)} canCreate={can.create} onNew={newEnquiry} />
                  ) : shown.map(r => (
                    <FamilyRow key={r.id} e={r} meta={meta} today={today} busy={busyId === r.id}
                      onOpen={() => openFamily(r.id)} onAct={act} />
                  ))}
                </div>
              )}
            </div>

            {view === "list" && <aside className="ad-side">
              <section className="ad-card" aria-label="Call today">
                <h3>
                  <button type="button" onClick={() => { setStage("due"); setParam("tab", ""); }}>Call today</button>
                  {counts.late > 0 && <span className="ad-pill">{counts.late} late</span>}
                </h3>
                {callToday.length === 0
                  ? <p className="ad-side-empty">Nobody to call today.</p>
                  : callToday.slice(0, 6).map(r => {
                    const step = nextStep(r, today);
                    return (
                      <div key={r.id} className="ad-call" role="button" tabIndex={0}
                        onClick={() => openFamily(r.id)} onKeyDown={ev => { if (ev.key === "Enter") openFamily(r.id); }}>
                        <Face name={r.parentName || r.childName} size={34} />
                        <div className="g">
                          <b>{r.parentName}</b>
                          <small className={`ad-${r.followUp === "overdue" ? "late" : "due"}`}>
                            {r.childName} · {r.followUp === "overdue" ? `due ${dayText(r.nextFollowUpAt, today)}` : step.title.toLowerCase()}
                          </small>
                        </div>
                        {r.phone && <a className="ad-ph" href={`tel:${r.phone.replace(/\s/g, "")}`} aria-label={`Call ${r.parentName}`} onClick={ev => ev.stopPropagation()}><Phone size={15} /></a>}
                      </div>
                    );
                  })}
                {callToday.length > 6 && (
                  <p className="ad-side-empty"><button type="button" className="ad-link" onClick={() => setStage("due")}>See all {callToday.length}</button></p>
                )}
              </section>

              <MonthCard month={month} meta={meta} monthName={monthName} />
            </aside>}
          </div>
        </>
      )}

      {meta && (
        <EnquiryDrawer
          id={openId} refreshKey={openKey} meta={meta} onClose={() => setParam("open", "")} onChanged={upsert}
          onEdit={e => setForm({ editing: e, initial: fieldsOf(e) })}
          onAct={act} onMove={moveTo} onLose={startLosing}
        />
      )}

      {form && meta && (
        <EnquiryForm open editing={form.editing} initial={form.initial} meta={meta} saving={saving}
          onClose={() => setForm(null)} onSave={saveForm}
          onOpenExisting={id => { setForm(null); openFamily(id); }} />
      )}

      <Modal
        isOpen={!!touring} onClose={() => !busyId && setTouring(null)} title={touring ? `Book a tour for ${touring.enquiry.childName}` : ""}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="sm" onClick={() => setTouring(null)} disabled={!!busyId}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={confirmTour} loading={!!busyId} disabled={!touring?.date}>Book tour</Button>
          </div>
        }
      >
        {touring && (
          <div style={{ display: "grid", gap: 10 }}>
            <Input label="Tour date" type="date" value={touring.date} min={today}
              onChange={e => setTouring(t => ({ ...t, date: e.target.value }))} />
            <p className="ad-soft" style={{ margin: 0 }}>It shows on the list on the day, so whoever is at the desk knows they are coming.</p>
          </div>
        )}
      </Modal>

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
            <p className="ad-soft" style={{ margin: 0 }}>It stays in the numbers, and can be reopened.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

function FamilyRow({ e, meta, today, busy, onOpen, onAct }) {
  const step = nextStep(e, today);
  const at = OPEN_FLOW.indexOf(e.stage);
  const can = meta.can;
  const action = step.action && (step.action.kind === "admit" ? can.approve : can.edit) ? step.action : null;
  const urgent = step.tone !== "calm";
  const age = ageText(e.childDob, today);
  const about = [e.classSought, age].filter(Boolean).join(" · ") || "Programme not decided";
  return (
    <div className="ad-row" role="button" tabIndex={0} onClick={onOpen}
      onKeyDown={ev => { if (ev.key === "Enter" && ev.target === ev.currentTarget) onOpen(); }}>
      <Face name={e.childName} />
      <div className="ad-who"><b>{e.childName}</b><small>{about}</small></div>
      <div className="ad-par"><b>{e.parentName}</b><small>{e.phone}</small></div>
      <span className="ad-dots" aria-label={`Stage: ${labelOf(meta.stages, e.stage)}`}>
        {at >= 0
          ? OPEN_FLOW.map((s, i) => <i key={s} className={i < at ? "on" : i === at ? "now" : ""} />)
          : OPEN_FLOW.map(s => <i key={s} className={e.stage === "admitted" ? "on" : ""} />)}
        <em>{labelOf(meta.stages, e.stage)}</em>
      </span>
      <div className={`ad-next ad-${step.tone}`}>
        <b>{step.title}</b>
        <small className={`ad-${step.tone}`}>{step.sub}</small>
      </div>
      {action && (
        <button type="button" className={`ad-btn ad-btn--sm${urgent ? " ad-btn--main" : ""}`} disabled={busy}
          onClick={ev => { ev.stopPropagation(); onAct(e, action); }}>
          {action.label}
        </button>
      )}
    </div>
  );
}

function MonthCard({ month, meta, monthName }) {
  if (!month) return null;
  const steps = [["Asked", month.received], ["Toured", month.reached?.toured || 0], ["Form given", month.reached?.form_given || 0], ["Admitted", month.admitted]];
  const max = Math.max(1, month.received);
  const topSource = Object.entries(month.bySource || {}).sort((a, b) => b[1] - a[1])[0];
  const topLost = Object.entries(month.lostReasons || {}).sort((a, b) => b[1] - a[1])[0];
  return (
    <section className="ad-card" aria-label={`${monthName} so far`}>
      <h3>{monthName}</h3>
      <div className="ad-month">
        {month.received === 0 ? (
          <p style={{ margin: 0 }}>No new enquiries yet this month.</p>
        ) : (
          <>
            <small className="ad-soft">How far this month's families got</small>
            <ul className="ad-fun">
              {steps.map(([label, n]) => (
                <li key={label} title={`${label}: ${n} of ${month.received}`}>
                  <span>{label}</span><i style={{ width: `${Math.round((n / max) * 150)}px` }} /><em>{n}</em>
                </li>
              ))}
            </ul>
            <p>
              {topSource && topSource[1] > 0 && <>Most came by <b>{labelOf(meta.sources, topSource[0])}</b></>}
              {month.lost > 0 && topLost && <> · {month.lost} lost, mostly to {labelOf(meta.lostReasons, topLost[0]).toLowerCase()}</>}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function Empty({ rows, stage, filtered, canCreate, onNew }) {
  if (!rows.length) {
    return (
      <div className="ad-empty">
        <b>No enquiries yet</b>
        <p style={{ margin: "0 0 14px" }}>Save the next call or walk-in here. Parents signed in at the gate as prospective parents are offered here too.</p>
        {canCreate && <button type="button" className="ad-btn ad-btn--main" onClick={onNew}><UserPlus size={15} /> New enquiry</button>}
      </div>
    );
  }
  const text = filtered ? "No families match this search."
    : stage === "due" ? "Nobody to call today."
    : stage === "admitted" ? "Nobody admitted yet this month."
    : stage === "lost" ? "No enquiries lost this month."
    : stage === "open" ? "No open enquiries." : "No families at this stage.";
  return <div className="ad-empty"><p style={{ margin: 0 }}>{text}</p></div>;
}
