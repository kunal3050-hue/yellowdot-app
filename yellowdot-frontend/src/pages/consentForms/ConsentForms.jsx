/**
 * ConsentForms.jsx — Digital Forms & Consent
 * ─────────────────────────────────────────────────────────────────────
 * Replaces paper consent slips for trips, photos and medical care. The admin
 * tier writes a form (usually from a template), picks the classes and sends
 * it; parents agree or decline and sign on their phone. Everyone holding the
 * page sees, class by class, who has agreed, declined or not answered, can
 * remind the parents who have not, and can record a paper slip a parent sent
 * back instead (PaperSlipDialog.jsx).
 *
 * Saved on the server (/api/consent-forms). A draft changes freely; a sent
 * form's wording is frozen (signatures refer to it), only its due date moves.
 * Duplicate a sent form to make a new version.
 *
 * This page owns the data and every action. On a phone it renders
 * staffMobile/screens/PhoneConsentForms.jsx: the tracker and reminders.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowUp, BellRing, Copy, Download, FilePlus2, FileSignature, FileText, Lock, Pencil, Plus, Search, Send, Trash2, Unlock,
} from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { schoolToday } from "../../utils/schoolDate";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Modal, Input, Select, Switch, Badge, useToast } from "../../components/ui";
import consentFormService, { consentError } from "../../services/consentFormService";
import PhoneConsentForms from "../../staffMobile/screens/PhoneConsentForms";
import PaperSlipDialog from "./PaperSlipDialog";
import {
  CATEGORY, CATEGORY_OPTIONS, QUESTION_TYPES, ANSWER, fmtDay, fmtWhen, audienceText, dueText, isOverdue, answerText, trackerCsv,
} from "./consentMeta";

const newQuestion = () => ({ id: "", type: "yes_no", label: "", required: true, options: [] });

export default function ConsentForms() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();

  const [forms, setForms]       = useState([]);
  const [meta, setMeta]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [view, setView]         = useState("published");
  const [search, setSearch]     = useState("");

  const [openId, setOpenId]     = useState(null);   // the form whose tracker is shown
  const [detail, setDetail]     = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [picking, setPicking]   = useState(false);  // template picker
  const [editing, setEditing]   = useState(null);   // the draft being written
  const [confirmSend, setConfirmSend] = useState(null);
  const [dueEdit, setDueEdit]   = useState(null);   // { form, value, reopen }
  const [busy, setBusy]         = useState("");

  const canManage = !!meta?.canManage;

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setForms((await consentFormService.list()).forms); }
    catch (e) { setError(consentError(e, "Could not load forms.")); }
    finally { setLoading(false); }
  }, []);

  const loadDetail = useCallback(async (id) => {
    setDetailLoading(true);
    try { setDetail(await consentFormService.detail(id)); }
    catch (e) { toast(consentError(e, "Could not load the form."), "error"); setOpenId(null); }
    finally { setDetailLoading(false); }
  }, [toast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  useEffect(() => { consentFormService.meta().then(setMeta).catch(() => setMeta({ templates: [], classes: [], canManage: false })); }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    if (openId) loadDetail(openId); else setDetail(null);
  }, [openId, loadDetail]);

  const refresh = () => { load(); if (openId) loadDetail(openId); };

  // ── Derived ────────────────────────────────────────────────────────────────
  const byStatus = useMemo(() => ({
    published: forms.filter(f => f.status === "published"),
    draft:     forms.filter(f => f.status === "draft"),
    closed:    forms.filter(f => f.status === "closed"),
  }), [forms]);
  const kpis = {
    open: byStatus.published.length,
    waiting: byStatus.published.reduce((n, f) => n + (f.counts?.pending || 0), 0),
    overdue: byStatus.published.filter(f => isOverdue(f) && f.counts?.pending).length,
  };
  const q = search.trim().toLowerCase();
  const shown = byStatus[view].filter(f => !q || f.title.toLowerCase().includes(q) || audienceText(f).toLowerCase().includes(q));

  // ── Actions ────────────────────────────────────────────────────────────────
  const run = async (key, fn, done) => {
    setBusy(key);
    try { const out = await fn(); if (done) done(out); }
    catch (e) { toast(consentError(e), "error"); }
    finally { setBusy(""); }
  };

  const startFrom = templateId => run("create", () => consentFormService.create({ templateId }), form => {
    setPicking(false); setEditing(form); load();
  });
  const duplicate = f => run(`dup-${f.id}`, () => consentFormService.create({ copyFrom: f.id }), form => {
    toast("Copied as a new draft.", "success"); setOpenId(null); setEditing(form); setView("draft"); load();
  });
  const openDraft = f => setEditing({ ...f });
  const deleteDraft = f => {
    if (!window.confirm(`Delete the draft “${f.title || "Untitled form"}”?`)) return;
    run(`del-${f.id}`, () => consentFormService.remove(f.id), () => { toast("Draft deleted.", "success"); setEditing(null); load(); });
  };

  async function saveDraft(draft, { thenSend } = {}) {
    setBusy("save");
    try {
      const saved = await consentFormService.update(draft.id, {
        title: draft.title, description: draft.description, category: draft.category,
        questions: draft.questions, allowDecline: draft.allowDecline, requireSignature: draft.requireSignature,
        dueDate: draft.dueDate, appliesTo: draft.appliesTo, classIds: draft.classIds,
      });
      load();
      if (thenSend) { setConfirmSend(saved); }
      else { toast("Draft saved.", "success"); setEditing(null); }
    } catch (e) { toast(consentError(e, "Could not save the form."), "error"); }
    finally { setBusy(""); }
  }

  const send = f => run("send", () => consentFormService.publish(f.id), ({ form, asked }) => {
    toast(`Sent to the parents of ${asked} ${asked === 1 ? "child" : "children"}.`, "success");
    setConfirmSend(null); setEditing(null); setView("published"); setOpenId(form.id); load();
  });
  const remind = f => run(`remind-${f.id}`, () => consentFormService.remind(f.id), ({ reminded }) => {
    toast(`Reminder sent to the parents of ${reminded} ${reminded === 1 ? "child" : "children"}.`, "success"); refresh();
  });
  const closeForm = f => {
    if (!window.confirm(`Close “${f.title}”? Parents will not be able to answer or change their answer.`)) return;
    run(`close-${f.id}`, () => consentFormService.close(f.id), () => { toast("Form closed.", "success"); refresh(); });
  };
  const saveDue = () => run("due", () => (dueEdit.reopen
    ? consentFormService.reopen(dueEdit.form.id, { dueDate: dueEdit.value })
    : consentFormService.update(dueEdit.form.id, { dueDate: dueEdit.value })), () => {
    toast(dueEdit.reopen ? "Form reopened." : "Due date changed.", "success"); setDueEdit(null); refresh();
  });

  const dialogs = (
    <>
      <TemplatePicker open={picking} templates={meta?.templates || []} busy={busy === "create"}
        onPick={startFrom} onClose={() => setPicking(false)} />
      {editing && (
        <Builder
          draft={editing} meta={meta} busy={busy}
          onClose={() => !busy && setEditing(null)}
          onSave={d => saveDraft(d)} onSend={d => saveDraft(d, { thenSend: true })} onDelete={deleteDraft}
        />
      )}
      <Modal
        isOpen={!!confirmSend} onClose={() => busy !== "send" && setConfirmSend(null)} title="Send to parents?"
        footer={<div style={footerRow}>
          <Button variant="ghost" onClick={() => setConfirmSend(null)} disabled={busy === "send"}>Not yet</Button>
          <Button variant="primary" leftIcon={<Send size={14} />} loading={busy === "send"} onClick={() => send(confirmSend)}>Send now</Button>
        </div>}
      >
        {confirmSend && (
          <p style={lead}>
            Parents of children in <strong>{audienceText(confirmSend)}</strong> get a notification asking them to sign
            “{confirmSend.title}”{confirmSend.dueDate ? ` by ${fmtDay(confirmSend.dueDate)}` : ""}.
            <br /><br />
            Once sent, the wording and questions cannot change, so every signature refers to the same text.
          </p>
        )}
      </Modal>
      <Modal
        isOpen={!!dueEdit} onClose={() => busy !== "due" && setDueEdit(null)}
        title={dueEdit?.reopen ? "Reopen this form" : "Change the due date"}
        footer={<div style={footerRow}>
          <Button variant="ghost" onClick={() => setDueEdit(null)} disabled={busy === "due"}>Cancel</Button>
          <Button variant="primary" loading={busy === "due"} onClick={saveDue}>{dueEdit?.reopen ? "Reopen" : "Save"}</Button>
        </div>}
      >
        {dueEdit && (
          <div style={{ display: "grid", gap: 10 }}>
            {dueEdit.reopen && <p style={lead}>Parents can answer, or change their answer, again.</p>}
            <Input label="Due date" type="date" min={schoolToday()} value={dueEdit.value}
              onChange={e => setDueEdit(d => ({ ...d, value: e.target.value }))} hint="Leave blank for no due date." />
          </div>
        )}
      </Modal>
    </>
  );

  // ── Phone ──────────────────────────────────────────────────────────────────
  if (isMobile) {
    return (
      <>
        <PhoneConsentForms
          forms={byStatus.published.concat(byStatus.closed)} loading={loading} error={error} onRetry={load}
          openId={openId} onOpen={setOpenId} detail={detail} detailLoading={detailLoading}
          busy={busy} onRemind={remind} onChanged={refresh} toast={toast}
        />
        {dialogs}
      </>
    );
  }

  // ── Desktop: one form's tracker ─────────────────────────────────────────────
  if (openId) {
    return (
      <PageShell
        header={
          <PageHeader
            title={detail?.form.title || "Form"}
            tag={detail ? CATEGORY[detail.form.category]?.label : undefined}
            subtitle={detail ? `${audienceText(detail.form)} · ${dueText(detail.form)}` : ""}
            onRefresh={refresh}
            actions={
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="ghost" size="sm" leftIcon={<ArrowLeft size={14} />} onClick={() => setOpenId(null)}>All forms</Button>
                {detail?.form.status === "published" && detail.counts.pending > 0 && (
                  <Button variant="primary" size="sm" leftIcon={<BellRing size={14} />} loading={busy === `remind-${detail.form.id}`} onClick={() => remind(detail.form)}>
                    Remind {detail.counts.pending}
                  </Button>
                )}
              </div>
            }
          />
        }
      >
        {detail && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
            <TrackerActions d={detail} busy={busy} canManage={canManage} onClose={closeForm} onDuplicate={duplicate}
              onDue={(form, reopen) => setDueEdit({ form, value: form.dueDate || "", reopen })} />
          </div>
        )}
        {detailLoading && !detail ? <p style={muted}>Loading…</p> : detail && <Tracker d={detail} onChanged={refresh} toast={toast} />}
        {dialogs}
      </PageShell>
    );
  }

  // ── Desktop: every form ─────────────────────────────────────────────────────
  return (
    <PageShell
      header={
        <PageHeader
          title="Forms & Consent"
          tag="Parents"
          subtitle="Trip, photo and medical consent, signed on the parent's phone"
          onRefresh={load}
          actions={canManage && (
            <Button variant="primary" size="sm" leftIcon={<FilePlus2 size={14} />} onClick={() => setPicking(true)}>New form</Button>
          )}
        />
      }
      kpis={
        <KpiRow maxWidth={720}>
          <KpiCard label="Open forms" value={kpis.open} loading={loading} onClick={() => setView("published")} />
          <KpiCard label="Answers awaited" value={kpis.waiting} loading={loading} />
          <KpiCard label="Overdue forms" value={kpis.overdue} loading={loading} />
        </KpiRow>
      }
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <Tabs
          tabs={[
            { id: "published", label: "Open", count: byStatus.published.length || undefined },
            // Drafts are only for those who can write forms.
            ...(canManage ? [{ id: "draft", label: "Drafts", count: byStatus.draft.length || undefined }] : []),
            { id: "closed", label: "Closed" },
          ]}
          activeTab={view} onChange={setView}
        />
        <div style={{ position: "relative" }}>
          <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--yd-text-muted)" }} />
          <input className="yd-input" style={{ paddingLeft: 30, width: 230 }} aria-label="Search forms"
            placeholder="Title or class" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {error && (
        <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>
      )}

      {loading ? <p style={muted}>Loading…</p>
        : shown.length === 0 ? (
          <Empty text={search ? "No forms match your search." : {
            published: "No forms are waiting on parents.",
            draft: "No drafts.",
            closed: "No closed forms yet.",
          }[view]} action={canManage && view !== "closed" && !search
            ? <Button variant="outline" size="sm" leftIcon={<FilePlus2 size={14} />} onClick={() => setPicking(true)}>New form</Button> : null} />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {shown.map(f => (
              <FormCard key={f.id} f={f} busy={busy} canManage={canManage}
                onOpen={() => (f.status === "draft" ? openDraft(f) : setOpenId(f.id))}
                onRemind={remind} onDelete={deleteDraft} />
            ))}
          </div>
        )}
      {dialogs}
    </PageShell>
  );
}

// ── List ────────────────────────────────────────────────────────────────────

function Progress({ counts }) {
  if (!counts || !counts.total) return null;
  const pct = n => `${(n / counts.total) * 100}%`;
  return (
    <div style={{ minWidth: 200 }}>
      <div style={{ display: "flex", height: 8, borderRadius: 99, overflow: "hidden", background: "var(--yd-bg-sunken)" }}
        role="img" aria-label={`${counts.agreed} agreed, ${counts.declined} declined, ${counts.pending} not answered`}>
        <span style={{ width: pct(counts.agreed), background: "var(--yd-success)" }} />
        <span style={{ width: pct(counts.declined), background: "var(--yd-danger)" }} />
      </div>
      <div style={{ fontSize: 12, color: "var(--yd-text-soft)", marginTop: 4 }}>
        {counts.agreed} agreed · {counts.declined} declined · <strong style={{ color: counts.pending ? "var(--yd-charcoal)" : undefined }}>{counts.pending} not answered</strong>
      </div>
    </div>
  );
}

function FormCard({ f, busy, canManage, onOpen, onRemind, onDelete }) {
  const overdue = isOverdue(f) && f.counts?.pending > 0;
  return (
    <div style={card(f.status, overdue)}>
      <button onClick={onOpen} style={cardOpen} aria-label={`Open ${f.title || "Untitled form"}`}>
        <span style={{ fontSize: 22 }} aria-hidden="true">{CATEGORY[f.category]?.emoji}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontWeight: 700, color: "var(--yd-charcoal)" }}>{f.title || "Untitled form"}</span>
          <span style={{ display: "block", fontSize: 12, color: overdue ? "var(--yd-danger)" : "var(--yd-text-muted)", marginTop: 2 }}>
            {[CATEGORY[f.category]?.label, audienceText(f), f.status === "closed" ? `Closed ${fmtWhen(f.closedAt)}` : dueText(f)].join(" · ")}
          </span>
        </span>
      </button>
      {f.status !== "draft" && <Progress counts={f.counts} />}
      {f.status === "draft" && <Badge variant="neutral">Draft</Badge>}
      <div style={{ display: "flex", gap: 6 }}>
        {f.status === "published" && f.counts?.pending > 0 && (
          <Button size="sm" variant="outline" leftIcon={<BellRing size={13} />} loading={busy === `remind-${f.id}`} onClick={() => onRemind(f)}>Remind</Button>
        )}
        {f.status === "draft" && canManage && (
          <>
            <Button size="sm" variant="ghost" leftIcon={<Trash2 size={13} />} loading={busy === `del-${f.id}`} onClick={() => onDelete(f)}>Delete</Button>
            <Button size="sm" variant="primary" leftIcon={<Pencil size={13} />} onClick={onOpen}>Continue</Button>
          </>
        )}
        {f.status !== "draft" && <Button size="sm" variant="ghost" onClick={onOpen}>View</Button>}
      </div>
    </div>
  );
}

// ── Tracker ─────────────────────────────────────────────────────────────────

function TrackerActions({ d, busy, canManage, onClose, onDuplicate, onDue }) {
  const f = d.form;
  const download = () => {
    const blob = new Blob(["\ufeff" + trackerCsv(f, d.rows)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${f.title.replace(/[^\w -]/g, "").trim() || "form"} - answers.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <>
      <Button variant="ghost" size="sm" leftIcon={<Download size={14} />} onClick={download}>Download</Button>
      {canManage && <Button variant="ghost" size="sm" leftIcon={<Copy size={14} />} loading={busy === `dup-${f.id}`} onClick={() => onDuplicate(f)}>Duplicate</Button>}
      {canManage && f.status === "published" && (
        <>
          <Button variant="ghost" size="sm" onClick={() => onDue(f, false)}>Change due date</Button>
          <Button variant="outline" size="sm" leftIcon={<Lock size={14} />} loading={busy === `close-${f.id}`} onClick={() => onClose(f)}>Close</Button>
        </>
      )}
      {canManage && f.status === "closed" && (
        <Button variant="outline" size="sm" leftIcon={<Unlock size={14} />} onClick={() => onDue(f, true)}>Reopen</Button>
      )}
    </>
  );
}

function Tracker({ d, onChanged, toast }) {
  const { form, counts, rows } = d;
  const [slipRow, setSlipRow] = useState(null);   // the child whose paper slip is being recorded
  const [removing, setRemoving] = useState("");
  const open = form.status === "published";
  const [filter, setFilter]   = useState(counts.pending ? "pending" : "all");
  const [classId, setClassId] = useState("");
  const [search, setSearch]   = useState("");
  const [openRow, setOpenRow] = useState(null);
  const [sig, setSig]         = useState(null);   // { row, src }
  const [showText, setShowText] = useState(false);

  const classes = useMemo(() => {
    const m = new Map();
    rows.forEach(r => { const key = r.classId || r.className; if (key) m.set(key, r.className || key); });
    return [...m.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [rows]);
  const q = search.trim().toLowerCase();
  const shown = rows.filter(r =>
    (filter === "all" || r.status === filter) &&
    (!classId || (r.classId || r.className) === classId) &&
    (!q || r.studentName.toLowerCase().includes(q) || (r.response?.signedName || "").toLowerCase().includes(q)));

  async function viewSignature(row) {
    setSig({ row, src: null });
    try { setSig({ row, src: (await consentFormService.signature(form.id, row.studentId)) || "" }); }
    catch { setSig({ row, src: "" }); }
  }

  async function removeSlip(row) {
    if (!window.confirm(`Remove the paper slip recorded for ${row.studentName}? They go back to “not answered”.`)) return;
    setRemoving(row.studentId);
    try { await consentFormService.removePaper(form.id, row.studentId); toast("Paper slip record removed.", "success"); onChanged(); }
    catch (e) { toast(consentError(e), "error"); }
    finally { setRemoving(""); }
  }

  return (
    <>
      <KpiRow maxWidth={760}>
        <KpiCard label="Agreed" value={counts.agreed} comparison={`of ${counts.total} asked`} onClick={() => setFilter("agreed")} />
        <KpiCard label="Declined" value={counts.declined} onClick={() => setFilter("declined")} />
        <KpiCard label="Not answered" value={counts.pending} onClick={() => setFilter("pending")} />
      </KpiRow>

      <div style={{ ...panel, margin: "16px 0" }}>
        <button onClick={() => setShowText(v => !v)} style={{ ...linkBtn, fontWeight: 700 }}>
          <FileSignature size={14} /> {showText ? "Hide" : "Show"} what parents are signing
        </button>
        {showText && (
          <div style={{ marginTop: 10 }}>
            <p style={{ ...lead, whiteSpace: "pre-wrap" }}>{form.description}</p>
            {form.questions.length > 0 && (
              <ol style={{ ...lead, paddingLeft: 18, marginBottom: 0 }}>
                {form.questions.map(qq => <li key={qq.id}>{qq.label}{qq.required ? "" : " (optional)"}{qq.type === "choice" ? ` — ${qq.options.join(" / ")}` : ""}</li>)}
              </ol>
            )}
            <p style={{ ...muted, marginBottom: 0 }}>
              Sent {fmtWhen(form.publishedAt)}{form.publishedByName ? ` by ${form.publishedByName}` : ""}
              {form.lastRemindedAt && ` · last reminder ${fmtWhen(form.lastRemindedAt)}${form.lastRemindedByName ? ` by ${form.lastRemindedByName}` : ""}`}
              {form.closedAt && ` · closed ${fmtWhen(form.closedAt)}`}
            </p>
          </div>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <Tabs
          tabs={[
            { id: "all", label: "Everyone", count: rows.length || undefined },
            { id: "pending", label: "Not answered", count: counts.pending || undefined },
            { id: "agreed", label: "Agreed", count: counts.agreed || undefined },
            { id: "declined", label: "Declined", count: counts.declined || undefined },
          ]}
          activeTab={filter} onChange={setFilter}
        />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {classes.length > 1 && (
            <select className="yd-input" style={{ width: 180 }} aria-label="Class" value={classId} onChange={e => setClassId(e.target.value)}>
              <option value="">All classes</option>
              {classes.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          )}
          <input className="yd-input" style={{ width: 200 }} aria-label="Search children" placeholder="Child or parent name"
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {shown.length === 0 ? <Empty text={filter === "pending" && !q ? "Every parent has answered. 🎉" : "Nobody here."} /> : (
        <div style={tableWrap}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>Child</th><th style={th}>Class</th><th style={th}>Answer</th><th style={th}>Signed by</th><th style={th}>When</th><th style={th} />
              </tr>
            </thead>
            <tbody>
              {shown.map(r => {
                const expanded = openRow === r.studentId;
                return [
                  <tr key={r.studentId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={td}><strong>{r.studentName}</strong>{r.former && <span style={muted}> · no longer asked</span>}</td>
                    <td style={td}>{r.className || "—"}</td>
                    <td style={td}><Badge variant={ANSWER[r.status].badge}>{ANSWER[r.status].label}</Badge>
                      {r.response?.changed > 0 && <span style={muted}> · changed</span>}</td>
                    <td style={td}>{r.response?.signedName || "—"}
                      {r.response?.signedVia === "paper" && <span style={muted}> · paper slip</span>}</td>
                    <td style={td}>{r.response ? fmtWhen(r.response.signedAt) : "—"}</td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {open && !r.former && !r.response && (
                        <Button size="xs" variant="ghost" leftIcon={<FileText size={12} />} onClick={() => setSlipRow(r)}>Record paper slip</Button>
                      )}
                      {r.response && (
                        <>
                          {r.response.hasSignature && <Button size="xs" variant="ghost" onClick={() => viewSignature(r)}>Signature</Button>}
                          {r.response.hasSlipPhoto && <Button size="xs" variant="ghost" onClick={() => viewSignature(r)}>Slip photo</Button>}
                          <Button size="xs" variant="ghost" onClick={() => setOpenRow(expanded ? null : r.studentId)}>{expanded ? "Hide" : "Answers"}</Button>
                        </>
                      )}
                    </td>
                  </tr>,
                  expanded && (
                    <tr key={`${r.studentId}-x`}>
                      <td colSpan={6} style={{ ...td, background: "var(--yd-bg-sunken)" }}>
                        {form.questions.length === 0 || r.status === "declined"
                          ? <span style={muted}>{r.status === "declined" ? "Declined, so no other questions were asked." : "No other questions."}</span>
                          : (
                            <dl style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: "4px 16px", margin: 0, fontSize: 13 }}>
                              {form.questions.map(qq => [
                                <dt key={`${qq.id}-q`} style={{ color: "var(--yd-text-soft)" }}>{qq.label}</dt>,
                                <dd key={`${qq.id}-a`} style={{ margin: 0, fontWeight: 600 }}>{answerText(qq, r.response.answers[qq.id])}</dd>,
                              ])}
                            </dl>
                          )}
                        {r.response.signedVia === "paper" && (
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                            <span style={muted}>Recorded from a paper slip by {r.response.recordedByName || "staff"}, {fmtWhen(r.response.signedAt)}.</span>
                            {open && !r.former && <Button size="xs" variant="ghost" onClick={() => setSlipRow(r)}>Correct</Button>}
                            <Button size="xs" variant="ghost" loading={removing === r.studentId} onClick={() => removeSlip(r)}>Remove</Button>
                          </div>
                        )}
                        {r.response.history.length > 0 && (
                          <p style={{ ...muted, margin: "8px 0 0" }}>
                            Earlier: {r.response.history.map(h => `${ANSWER[h.decision]?.label} by ${h.signedName}${h.signedVia === "paper" ? " on paper" : ""} (${fmtWhen(h.signedAt)})`).join("; ")}
                          </p>
                        )}
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}

      {slipRow && (
        <PaperSlipDialog form={form} row={slipRow} toast={toast}
          onClose={() => setSlipRow(null)} onSaved={() => { setSlipRow(null); onChanged(); }} />
      )}

      <Modal isOpen={!!sig} onClose={() => setSig(null)}
        title={sig ? `${sig.row.response.hasSlipPhoto ? "Paper slip" : "Signature"} for ${sig.row.studentName}` : ""} footer={null}>
        {sig && (sig.src === null ? <p style={muted}>Loading…</p> : sig.src ? (
          <div>
            <img src={sig.src} alt={sig.row.response.hasSlipPhoto ? "The paper slip" : `Signature of ${sig.row.response.signedName}`} style={{ width: "100%", background: "#fff", border: "1px solid var(--yd-border)", borderRadius: 10 }} />
            <p style={{ ...muted, marginBottom: 0 }}>{sig.row.response.signedName} · {fmtWhen(sig.row.response.signedAt)}</p>
          </div>
        ) : <p style={muted}>No signature was drawn.</p>)}
      </Modal>
    </>
  );
}

// ── Templates and the builder ───────────────────────────────────────────────

function TemplatePicker({ open, templates, busy, onPick, onClose }) {
  return (
    <Modal isOpen={open} onClose={() => !busy && onClose()} title="New form" size="wide" footer={null}>
      <p style={lead}>Start from a template. You can change every word before sending it.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
        {templates.map(t => (
          <button key={t.id} disabled={busy} onClick={() => onPick(t.id)} style={templateCard}>
            <span style={{ fontSize: 26 }} aria-hidden="true">{CATEGORY[t.category]?.emoji}</span>
            <span style={{ fontWeight: 700, color: "var(--yd-charcoal)" }}>{t.label}</span>
            <span style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>
              {t.id === "general" ? "Write your own" : `${t.questions.length} questions ready`}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function Builder({ draft: initial, meta, busy, onClose, onSave, onSend, onDelete }) {
  const [d, setD] = useState(() => ({ ...initial, questions: initial.questions.map(qq => ({ ...qq, options: qq.options || [] })) }));
  const set = (k, v) => setD(x => ({ ...x, [k]: v }));
  const setQ = (i, patch) => setD(x => ({ ...x, questions: x.questions.map((qq, j) => (j === i ? { ...qq, ...patch } : qq)) }));
  const moveQ = (i, by) => setD(x => {
    const qs = [...x.questions]; const [m] = qs.splice(i, 1); qs.splice(i + by, 0, m); return { ...x, questions: qs };
  });
  const classes = meta?.classes || [];
  const maxQ = meta?.maxQuestions || 10;
  const toggleClass = id => set("classIds", d.classIds.includes(id) ? d.classIds.filter(c => c !== id) : [...d.classIds, id]);
  const problems = [
    !d.title.trim() && "a title",
    d.description.trim().length < 20 && "what parents are agreeing to",
    d.appliesTo === "selected" && !d.classIds.length && "at least one class",
    d.questions.some(qq => !qq.label.trim()) && "text for every question",
    d.questions.some(qq => qq.type === "choice" && qq.options.filter(o => o.trim()).length < 2) && "two choices for each pick-one question",
  ].filter(Boolean);
  const canSave = !d.questions.some(qq => !qq.label.trim()) && !d.questions.some(qq => qq.type === "choice" && qq.options.filter(o => o.trim()).length < 2)
    && !(d.appliesTo === "selected" && !d.classIds.length);

  return (
    <Modal
      isOpen onClose={onClose} size="xl" title={d.title.trim() || "New form"}
      footer={
        <div style={{ ...footerRow, justifyContent: "space-between", width: "100%" }}>
          <Button variant="ghost" leftIcon={<Trash2 size={14} />} onClick={() => onDelete(d)} disabled={!!busy}>Delete draft</Button>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {problems.length > 0 && <span style={{ ...muted, maxWidth: 320 }}>To send, add {problems.join(", ")}.</span>}
            <Button variant="outline" loading={busy === "save"} disabled={!canSave} onClick={() => onSave(d)}>Save draft</Button>
            <Button variant="primary" leftIcon={<Send size={14} />} disabled={problems.length > 0 || !!busy} onClick={() => onSend(d)}>Send to parents</Button>
          </div>
        </div>
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 24 }}>
        <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
          <Input label="Title *" value={d.title} maxLength={120} onChange={e => set("title", e.target.value)} placeholder="e.g. Consent for the farm visit" />
          <label style={{ display: "grid", gap: 6 }}>
            <span style={fieldLabel}>What parents are agreeing to *</span>
            <textarea className="yd-input" value={d.description} maxLength={4000} rows={11}
              style={{ resize: "vertical", fontFamily: "inherit", lineHeight: 1.5, minHeight: 200 }}
              onChange={e => set("description", e.target.value)}
              placeholder="Say what is happening, when, and what the parent is allowing." />
            <span style={muted}>Fill in any blanks (place, date, times). Parents read this before signing.</span>
          </label>

          <div>
            <div style={{ ...fieldLabel, marginBottom: 8 }}>Questions for parents who agree</div>
            <div style={{ display: "grid", gap: 10 }}>
              {d.questions.map((qq, i) => (
                <div key={i} style={panel}>
                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 150px", gap: 10 }}>
                    <Input label={`Question ${i + 1}`} value={qq.label} maxLength={200} onChange={e => setQ(i, { label: e.target.value })} />
                    <Select label="Answer" value={qq.type} options={QUESTION_TYPES}
                      onChange={e => setQ(i, { type: e.target.value, options: e.target.value === "choice" && !qq.options.length ? ["", ""] : qq.options })} />
                  </div>
                  {qq.type === "choice" && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      {qq.options.map((o, k) => (
                        <input key={k} className="yd-input" style={{ width: 130 }} value={o} maxLength={80} aria-label={`Choice ${k + 1}`}
                          placeholder={`Choice ${k + 1}`}
                          onChange={e => setQ(i, { options: qq.options.map((x, m) => (m === k ? e.target.value : x)) })} />
                      ))}
                      {qq.options.length < (meta?.maxOptions || 8) && <Button size="xs" variant="ghost" onClick={() => setQ(i, { options: [...qq.options, ""] })}>+ Choice</Button>}
                      {qq.options.length > 2 && <Button size="xs" variant="ghost" onClick={() => setQ(i, { options: qq.options.slice(0, -1) })}>− Choice</Button>}
                    </div>
                  )}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                      <Switch checked={qq.required} onChange={v => setQ(i, { required: v })} label="Must be answered" /> Must be answered
                    </label>
                    <div style={{ display: "flex", gap: 2 }}>
                      <Button size="xs" variant="ghost" disabled={i === 0} onClick={() => moveQ(i, -1)} aria-label="Move up"><ArrowUp size={13} /></Button>
                      <Button size="xs" variant="ghost" disabled={i === d.questions.length - 1} onClick={() => moveQ(i, 1)} aria-label="Move down"><ArrowDown size={13} /></Button>
                      <Button size="xs" variant="ghost" onClick={() => set("questions", d.questions.filter((_, j) => j !== i))} aria-label="Remove question"><Trash2 size={13} /></Button>
                    </div>
                  </div>
                </div>
              ))}
              {d.questions.length < maxQ && (
                <Button variant="outline" size="sm" leftIcon={<Plus size={14} />} onClick={() => set("questions", [...d.questions, newQuestion()])}>Add a question</Button>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <Select label="Kind of form" value={d.category} options={CATEGORY_OPTIONS} onChange={e => set("category", e.target.value)} />
          <div>
            <div style={{ ...fieldLabel, marginBottom: 8 }}>Who is it for? *</div>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <Chip active={d.appliesTo === "all"} onClick={() => set("appliesTo", "all")}>Whole school</Chip>
              <Chip active={d.appliesTo === "selected"} onClick={() => set("appliesTo", "selected")}>Chosen classes</Chip>
            </div>
            {d.appliesTo === "selected" && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {classes.length === 0 ? <span style={muted}>No classes are set up yet.</span>
                  : classes.map(c => <Chip key={c.id} active={d.classIds.includes(c.id)} onClick={() => toggleClass(c.id)}>{c.name}</Chip>)}
              </div>
            )}
          </div>
          <Input label="Answer by" type="date" min={schoolToday()} value={d.dueDate} onChange={e => set("dueDate", e.target.value)}
            hint="Optional. Parents see it, and overdue forms stand out here." />
          <label style={switchRow}>
            <span><strong>Parents may decline</strong><br /><span style={muted}>Turn off for a notice parents only acknowledge.</span></span>
            <Switch checked={d.allowDecline} onChange={v => set("allowDecline", v)} label="Parents may decline" />
          </label>
          <label style={switchRow}>
            <span><strong>Drawn signature</strong><br /><span style={muted}>Parents sign with a finger as well as typing their name.</span></span>
            <Switch checked={d.requireSignature} onChange={v => set("requireSignature", v)} label="Drawn signature" />
          </label>
          <div style={{ ...panel, background: "var(--yd-bg-sunken)" }}>
            <div style={{ ...fieldLabel, marginBottom: 6 }}>Parents will see</div>
            <div style={{ fontSize: 13, color: "var(--yd-charcoal)" }}>
              {d.allowDecline ? "“I agree” or “I do not agree”" : "“I agree” only"}, then {d.questions.length ? `${d.questions.length} question${d.questions.length === 1 ? "" : "s"}, ` : ""}
              their typed name{d.requireSignature ? " and a signature box" : ""}.
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ── Small pieces ────────────────────────────────────────────────────────────

function Chip({ active, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} style={{
      padding: "5px 12px", borderRadius: 99, fontSize: 13, cursor: "pointer", fontWeight: active ? 700 : 500,
      border: `1.5px solid ${active ? "var(--yd-yellow)" : "var(--yd-border)"}`,
      background: active ? "var(--yd-yellow-light)" : "var(--yd-surface)", color: "var(--yd-charcoal)",
    }}>{children}</button>
  );
}

function Empty({ text, action }) {
  return (
    <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14 }}>
      <FileSignature size={28} style={{ marginBottom: 8, opacity: 0.6 }} />
      <p style={{ margin: 0, fontSize: 14 }}>{text}</p>
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </div>
  );
}

const lead       = { marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)", lineHeight: 1.5 };
const muted      = { color: "var(--yd-text-muted)", fontSize: 12 };
const fieldLabel = { fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)" };
const footerRow  = { display: "flex", gap: 8, justifyContent: "flex-end" };
const errorBox   = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const panel      = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 12, background: "var(--yd-surface)" };
const switchRow  = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, fontSize: 13, color: "var(--yd-charcoal)" };
const linkBtn    = { display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--yd-charcoal)", fontSize: 13 };
const tableWrap  = { border: "1px solid var(--yd-border)", borderRadius: 12, overflow: "auto", background: "var(--yd-surface)" };
const table      = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th         = { textAlign: "left", padding: "10px 12px", fontSize: 12, fontWeight: 600, color: "var(--yd-text-muted)", background: "var(--yd-bg-sunken)" };
const td         = { padding: "10px 12px", color: "var(--yd-charcoal)", verticalAlign: "middle" };
const cardOpen   = { display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 240, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" };
const templateCard = {
  display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, padding: 16, borderRadius: 12, cursor: "pointer",
  border: "1px solid var(--yd-border)", background: "var(--yd-surface)", textAlign: "left", boxShadow: "var(--yd-shadow-xs)",
};
const EDGE = { published: "var(--yd-info)", draft: "var(--yd-border)", closed: "var(--yd-border)" };
const card = (status, overdue) => ({
  display: "flex", alignItems: "center", gap: 16, padding: "12px 16px",
  background: status === "closed" ? "var(--yd-bg-sunken)" : "var(--yd-surface)",
  border: "1px solid var(--yd-border)", borderLeft: `4px solid ${overdue ? "var(--yd-danger)" : EDGE[status]}`,
  borderRadius: 12, boxShadow: "var(--yd-shadow-xs)", flexWrap: "wrap",
});
