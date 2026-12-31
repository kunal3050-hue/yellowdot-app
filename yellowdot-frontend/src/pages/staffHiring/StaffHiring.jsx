/**
 * StaffHiring.jsx — Staff Hiring (desktop only; owners and admins)
 * ─────────────────────────────────────────────────────────────────────
 * Tabs: Applicants (board by stage) · Openings (with the public apply link)
 * · Interviews. Hiring someone opens Add Employee filled in from the
 * application; saving it there marks the applicant hired.
 *
 * URL: /staff/hiring?tab=openings|interviews&applicant=<id>
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Copy, ExternalLink, Monitor, Pencil, Plus, Trash2 } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, Tabs, Button, Badge, Input, Modal, Select, useToast } from "../../components/ui";
import hiringService, { hiringError } from "../../services/hiringService";
import ApplicantBoard from "./ApplicantBoard";
import ApplicantDrawer from "./ApplicantDrawer";
import ApplicantForm from "./ApplicantForm";
import OpeningEditor from "./OpeningEditor";
import { applyLink, area, empty, errorBox, fmtDate, fmtTime, labelOf, muted, panel, toolbar } from "./hiringMeta";

export default function StaffHiring() {
  return useIsMobile() ? <UseAComputer /> : <HiringDesktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open Hiring on a computer</h1>
      <p style={muted}>Openings, applicants and interviews are managed on a laptop or desktop. Sign in there with the same account.</p>
    </div>
  );
}

function HiringDesktop() {
  const { show: toast } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [openings, setOpenings] = useState(null);
  const [applicants, setApplicants] = useState(null);
  const [error, setError] = useState("");
  const [rejecting, setRejecting] = useState(null);
  const [form, setForm] = useState(null);              // applicant to edit, or {} for new
  const [drawerTick, setDrawerTick] = useState(0);

  const tab = params.get("tab") || "applicants";
  const openId = params.get("applicant") || "";
  const setParam = (key, value) => setParams(p => { if (value) p.set(key, value); else p.delete(key); return p; }, { replace: true });

  const load = useCallback(async () => {
    setError("");
    try {
      const [m, o, a] = await Promise.all([hiringService.meta(), hiringService.openings(), hiringService.applicants()]);
      setMeta(m); setOpenings(o); setApplicants(a);
    } catch (e) { setError(hiringError(e, "Could not open hiring.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const changed = () => { load(); setDrawerTick(n => n + 1); };
  const hire = a => navigate(`/staff/employees/new?fromApplicant=${encodeURIComponent(a.id)}`);
  const move = async (a, stage) => {
    if (stage === "rejected") { setRejecting(a); return; }
    if (stage === "hired") { hire(a); return; }
    try { await hiringService.move(a.id, { stage }); toast(`${a.name} moved to ${labelOf(meta.stages, stage)}.`, "success"); }
    catch (e) { toast(hiringError(e), "error"); }
    changed();
  };

  const ready = meta && openings && applicants;
  return (
    <PageShell header={<PageHeader title="Hiring" tag="Staff" subtitle="Openings, applicants and interviews" />}>
      <div style={{ marginBottom: 16 }}>
        <Tabs variant="pill" tabs={[{ id: "applicants", label: "Applicants" }, { id: "openings", label: "Openings" }, { id: "interviews", label: "Interviews" }]}
          activeTab={tab} onChange={t => setParam("tab", t === "applicants" ? "" : t)} />
      </div>
      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>}
      {!ready ? !error && <p style={muted}>Loading…</p>
        : tab === "openings" ? <OpeningsTab openings={openings} meta={meta} toast={toast} reload={load} />
        : tab === "interviews" ? <InterviewsTab applicants={applicants} meta={meta} onOpen={id => setParam("applicant", id)} />
        : <ApplicantsTab applicants={applicants} openings={openings} meta={meta} onOpen={id => setParam("applicant", id)} onMove={move} onAdd={() => setForm({})} />}
      {ready && openId && (
        <ApplicantDrawer key={openId} id={openId} tick={drawerTick} meta={meta} onClose={() => setParam("applicant", "")} onOpen={id => setParam("applicant", id)}
          onChanged={load} onMove={move} onEdit={setForm} onHire={hire} />
      )}
      {rejecting && <RejectDialog applicant={rejecting} meta={meta} toast={toast} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); changed(); }} />}
      {form && <ApplicantForm applicant={form.id ? form : null} openings={openings} meta={meta} toast={toast} onClose={() => setForm(null)}
        onSaved={a => { setForm(null); changed(); setParam("applicant", a.id); }} />}
    </PageShell>
  );
}

// ── Applicants ───────────────────────────────────────────────────────

function ApplicantsTab({ applicants, openings, meta, onOpen, onMove, onAdd }) {
  const [openingId, setOpeningId] = useState("");
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase();
  const digits = words.replace(/\D/g, "");
  const shown = applicants.filter(a => (!openingId || a.openingId === openingId)
    && (!words || `${a.name} ${a.email} ${a.city} ${a.qualification}`.toLowerCase().includes(words) || (digits.length >= 3 && a.phoneKey.includes(digits))));
  return (
    <>
      <div style={toolbar}>
        <div style={{ width: 220 }}>
          <Select aria-label="Opening" value={openingId} onChange={e => setOpeningId(e.target.value)}
            options={[{ value: "", label: "Every opening" }, ...openings.map(o => ({ value: o.id, label: o.title }))]} />
        </div>
        <div style={{ width: 240 }}><Input aria-label="Search applicants" placeholder="Name, phone or city" value={q} onChange={e => setQ(e.target.value)} /></div>
        <div style={{ flex: 1 }} />
        {meta.can.create && <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} disabled={!openings.length} onClick={onAdd}>Add applicant</Button>}
      </div>
      {!openings.length ? <div style={empty}>Start on the Openings tab: add a job, then share its link on WhatsApp.</div>
        : !applicants.length ? <div style={empty}>Nobody has applied yet. Share an opening's link, or add an applicant yourself.</div>
        : <ApplicantBoard applicants={shown} meta={meta} onOpen={onOpen} onDrop={onMove} />}
    </>
  );
}

function RejectDialog({ applicant, meta, toast, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await hiringService.move(applicant.id, { stage: "rejected", reason, note }); toast("Marked as not selected.", "success"); onDone(); }
    catch (e) { toast(hiringError(e), "error"); setSaving(false); }
  };
  return (
    <Modal isOpen onClose={onClose} title={`${applicant.name}: not selected`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!reason} onClick={save}>Save</Button></>}>
      <Select label="Reason" value={reason} placeholder="Pick a reason" options={meta.rejectReasons.map(r => ({ value: r.id, label: r.label }))} onChange={e => setReason(e.target.value)} />
      <label className="yd-label" htmlFor="reject-note" style={{ display: "block", margin: "12px 0 6px" }}>Note (optional)</label>
      <textarea id="reject-note" className="yd-input" rows={3} maxLength={300} style={area} value={note} onChange={e => setNote(e.target.value)} />
      <p style={{ ...muted, marginTop: 8 }}>Only your team sees this. The applicant is not messaged.</p>
    </Modal>
  );
}

// ── Openings ─────────────────────────────────────────────────────────

const STATUS = { open: { label: "Open", variant: "success" }, draft: { label: "Draft", variant: "neutral" }, closed: { label: "Closed", variant: "neutral" } };

function OpeningsTab({ openings, meta, toast, reload }) {
  const [editing, setEditing] = useState(null);
  const copy = async o => {
    try { await navigator.clipboard.writeText(applyLink(o.id)); toast("Link copied. Paste it in WhatsApp.", "success"); }
    catch { window.prompt("Copy this link", applyLink(o.id)); }
  };
  const remove = async o => {
    if (!window.confirm(`Delete “${o.title}”? This cannot be undone.`)) return;
    try { await hiringService.removeOpening(o.id); toast("Opening deleted.", "success"); reload(); }
    catch (e) { toast(hiringError(e), "error"); }
  };
  return (
    <>
      <div style={toolbar}>
        <div style={{ flex: 1 }} />
        {meta.can.create && <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} onClick={() => setEditing({})}>New opening</Button>}
      </div>
      {!openings.length ? <div style={empty}>No openings yet. Add the job you are hiring for.</div> : (
        <div style={{ display: "grid", gap: 8 }}>
          {openings.map(o => (
            <div key={o.id} style={{ ...panel, display: "flex", gap: 12, alignItems: "center", opacity: o.status === "closed" ? 0.7 : 1 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>{o.title}</strong>
                  <Badge variant={STATUS[o.status].variant}>{STATUS[o.status].label}</Badge>
                  {o.counts.fresh > 0 && <Badge variant="info">{o.counts.fresh} new</Badge>}
                </div>
                <div style={muted}>
                  {[labelOf(meta.employmentTypes, o.employmentType), `${o.counts.hired} of ${o.positions} hired`,
                    `${o.counts.total} ${o.counts.total === 1 ? "applicant" : "applicants"}`, o.lastDate && `last date ${fmtDate(o.lastDate)}`].filter(Boolean).join(" · ")}
                </div>
                {o.status === "open" && !o.takesOnline && <div style={{ ...muted, color: "var(--yd-warning, #B45309)" }}>{o.acceptOnline ? "The last date has passed, so the link is off." : "The apply link is off."}</div>}
              </div>
              {o.takesOnline && <>
                <Button size="sm" variant="outline" leftIcon={<Copy size={14} />} onClick={() => copy(o)}>Copy link</Button>
                <Button size="sm" variant="ghost" leftIcon={<ExternalLink size={14} />} onClick={() => window.open(applyLink(o.id), "_blank", "noopener")}>View</Button>
              </>}
              {meta.can.edit && <Button size="sm" variant="ghost" leftIcon={<Pencil size={14} />} onClick={() => setEditing(o)}>Edit</Button>}
              {meta.can.delete && o.counts.total === 0 && <Button size="sm" variant="ghost" aria-label={`Delete ${o.title}`} onClick={() => remove(o)}><Trash2 size={14} /></Button>}
            </div>
          ))}
        </div>
      )}
      {editing && <OpeningEditor opening={editing.id ? editing : null} meta={meta} toast={toast} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

// ── Interviews ───────────────────────────────────────────────────────

function InterviewsTab({ applicants, meta, onOpen }) {
  const rows = applicants.filter(a => meta.openStages.includes(a.stage))
    .flatMap(a => a.interviews.filter(i => i.result === "pending").map(i => ({ ...i, a })))
    .sort((x, y) => `${x.date} ${x.time}`.localeCompare(`${y.date} ${y.time}`));
  if (!rows.length) return <div style={empty}>No interviews are waiting. Set one from an applicant's card.</div>;
  return (
    <div style={{ display: "grid", gap: 8, maxWidth: 820 }}>
      {rows.map(i => (
        <button key={i.id} type="button" onClick={() => onOpen(i.a.id)} style={{ ...panel, textAlign: "left", cursor: "pointer", font: "inherit", display: "flex", gap: 16, alignItems: "center" }}>
          <span style={{ width: 120, fontWeight: 700, fontSize: 13, color: "var(--yd-charcoal)" }}>{fmtDate(i.date)}<br />{fmtTime(i.time)}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 600, fontSize: 14, color: "var(--yd-charcoal)" }}>{i.a.name}</span>
            <span style={muted}>{[i.a.openingTitle, labelOf(meta.interviewModes, i.mode), i.place, i.interviewerName && `with ${i.interviewerName}`].filter(Boolean).join(" · ")}</span>
          </span>
        </button>
      ))}
      <p style={muted}>An interview stays here until you record how it went.</p>
    </div>
  );
}
