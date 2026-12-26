/**
 * Assessments.jsx — Assessments & Progress Reports
 * ─────────────────────────────────────────────────────────────────────
 * Once a term the class teacher rates each child on the skills checklist for
 * the class's age group, writes remarks, picks moments from Child Journey and
 * submits the report. The principal (admin tier) reads it, sends it back with
 * a note or publishes it; parents are told and can download it as a PDF.
 *
 * Tabs: Class (every child and where their report stands) · Review (admin:
 * reports waiting across the school) · Setup (admin: terms, each class's age
 * group, the skills checklist).
 *
 * This page owns the data and every action. On a phone it renders
 * staffMobile/screens/PhoneAssessments.jsx with the same editor.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardCheck, Eye, Plus, Trash2, Settings2, ListChecks, Search } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Input, Select, Badge, useToast } from "../../components/ui";
import assessmentService, { assessmentError, openPdf } from "../../services/assessmentService";
import PhoneAssessments from "../../staffMobile/screens/PhoneAssessments";
import ReportEditor from "./ReportEditor";
import { AREAS, AREA, AGE_GROUPS, AGE, STATUS, fmtWhen, termLabel, pdfName } from "./assessmentMeta";

export default function Assessments() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();

  const [meta, setMeta]       = useState(null);
  const [metaError, setMetaError] = useState("");
  const [tab, setTab]         = useState("class");
  const [classId, setClassId] = useState("");
  const [termId, setTermId]   = useState("");
  const [overview, setOverview] = useState(null);
  const [ovLoading, setOvLoading] = useState(true);
  const [ovError, setOvError] = useState("");
  const [review, setReview]   = useState(null);
  const [open, setOpen]       = useState(null);      // { report, observations, term }
  const [opening, setOpening] = useState("");
  const [busy, setBusy]       = useState("");

  const canManage = !!meta?.canManage;
  const classes = useMemo(() => meta?.classes || [], [meta]);
  const term = meta?.terms.find(t => t.id === termId);

  const loadMeta = useCallback(async () => {
    setMetaError("");
    try {
      const m = await assessmentService.meta();
      setMeta(m);
      setTermId(t => t || m.currentTermId || m.terms[m.terms.length - 1]?.id || "");
      setClassId(c => c || m.classes[0]?.id || "");
    } catch (e) { setMetaError(assessmentError(e, "Could not load assessments.")); setOvLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadMeta(); }, [loadMeta]);

  const loadOverview = useCallback(async () => {
    if (!classId || !termId) { setOvLoading(false); return; }
    setOvLoading(true); setOvError("");
    try { setOverview(await assessmentService.classOverview(classId, termId)); }
    catch (e) { setOvError(assessmentError(e, "Could not load the class.")); }
    finally { setOvLoading(false); }
  }, [classId, termId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadOverview(); }, [loadOverview]);

  const loadReview = useCallback(async () => {
    if (!canManage || !termId) return;
    try { setReview(await assessmentService.review(termId)); }
    catch (e) { toast(assessmentError(e, "Could not load the review queue."), "error"); setReview([]); }
  }, [canManage, termId, toast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadReview(); }, [loadReview]);

  const openChild = async studentId => {
    setOpening(studentId);
    try { setOpen(await assessmentService.child(studentId, termId)); }
    catch (e) { toast(assessmentError(e, "Could not open the report."), "error"); }
    finally { setOpening(""); }
  };
  const closeChild = () => { setOpen(null); loadOverview(); loadReview(); };

  const run = async (key, fn, done) => {
    setBusy(key);
    try { const out = await fn(); if (done) done(out); return out || true; }
    catch (e) { toast(assessmentError(e), "error"); return null; }
    finally { setBusy(""); }
  };
  const replace = report => setOpen(o => ({ ...o, report }));
  const r = open?.report;
  const editorKey = open ? `${r.id}-${r.status}-${r.updatedAt}` : "";
  const editorProps = open && {
    report: r, observations: open.observations, term: open.term, canManage, maxHighlights: meta?.maxHighlights, busy,
    onBack: closeChild,
    onSave: draft => run("save", () => assessmentService.save(r.studentId, termId, draft), rep => { replace(rep); toast("Saved.", "success"); }),
    onSubmit: () => run("submit", () => assessmentService.submit(r.id), rep => { replace(rep); toast("Sent to the principal for review.", "success"); }),
    onPublish: () => run("publish", () => assessmentService.publish(r.id), rep => { replace(rep); toast("Published. The parents have been told.", "success"); }),
    onWithdraw: () => run("withdraw", () => assessmentService.withdraw(r.id), rep => { replace(rep); toast("Withdrawn. Parents no longer see it.", "success"); }),
    onSendBack: note => run("return", () => assessmentService.sendBack(r.id, note), rep => { replace(rep); toast("Sent back to the teacher.", "success"); }),
    onPdf: () => run("pdf", () => assessmentService.pdf(r.id), blob => openPdf(blob, pdfName(r))),
  };

  const publishAll = () => {
    const n = overview?.counts.submitted || 0;
    if (!window.confirm(`Publish ${n} ${n === 1 ? "report" : "reports"} to parents now? Each family is told.`)) return;
    run("publishAll", () => assessmentService.publishClass(classId, termId), ({ published }) => {
      toast(`Published ${published} ${published === 1 ? "report" : "reports"}.`, "success"); loadOverview(); loadReview();
    });
  };

  // ── Phone ──────────────────────────────────────────────────────────────────
  if (isMobile) {
    return (
      <PhoneAssessments
        meta={meta} classes={classes} classId={classId} onClass={setClassId} termId={termId} onTerm={setTermId}
        overview={overview} loading={ovLoading || !meta} error={metaError || ovError} onRetry={meta ? loadOverview : loadMeta}
        opening={opening} onOpen={openChild} editor={editorProps ? <ReportEditor key={editorKey} {...editorProps} compact /> : null}
      />
    );
  }

  const header = (
    <PageHeader title="Assessments" tag="Progress reports"
      subtitle="Rate each child's skills once a term, review, and publish progress reports to parents"
      onRefresh={() => { loadOverview(); loadReview(); }} />
  );
  if (metaError) {
    return <PageShell header={header}><div style={errorBox}>{metaError} <Button size="xs" variant="ghost" onClick={loadMeta}>Try again</Button></div></PageShell>;
  }

  const c = overview?.counts;
  const termOptions = (meta?.terms || []).map(t => ({ value: t.id, label: `${termLabel(t)}${t.id === meta.currentTermId ? " · now" : ""}` }));

  return (
    <PageShell
      header={header}
      kpis={tab === "class" && !open && (
        <KpiRow maxWidth={1100}>
          <KpiCard label="Children" value={overview?.rows.length ?? 0} loading={ovLoading} />
          <KpiCard label="In progress" value={c ? c.draft + c.returned : 0} comparison={c ? `${c.not_started} not started` : undefined} loading={ovLoading} />
          <KpiCard label="Waiting review" value={c?.submitted ?? 0} loading={ovLoading} />
          <KpiCard label="Published" value={c?.published ?? 0} comparison={overview ? `of ${overview.rows.length}` : undefined} loading={ovLoading} />
        </KpiRow>
      )}
    >
      {open ? <ReportEditor key={editorKey} {...editorProps} /> : (
        <>
          <div style={{ marginBottom: 16 }}>
            <Tabs
              tabs={[
                { id: "class", label: "Class" },
                ...(canManage ? [{ id: "review", label: "Review", count: review ? review.length : undefined }, { id: "setup", label: "Setup" }] : []),
              ]}
              activeTab={tab} onChange={setTab}
            />
          </div>

          {tab !== "setup" && (
            <div style={toolbar}>
              {tab === "class" && (
                <div style={{ width: 210 }}>
                  <Select aria-label="Class" value={classId} options={classes.map(x => ({ value: x.id, label: x.name }))} onChange={e => setClassId(e.target.value)} />
                </div>
              )}
              <div style={{ width: 300 }}>
                <Select aria-label="Term" value={termId} options={termOptions} onChange={e => setTermId(e.target.value)} />
              </div>
              <div style={{ flex: 1 }} />
              {tab === "class" && canManage && c?.submitted > 0 && (
                <Button size="sm" variant="primary" leftIcon={<Eye size={14} />} loading={busy === "publishAll"} onClick={publishAll}>
                  Publish {c.submitted} waiting
                </Button>
              )}
            </div>
          )}

          {tab === "class" && (
            classes.length === 0 && meta ? <Empty text="No classes are set up yet. Add classes under Academics first." />
            : ovError ? (
              <div style={errorBox}>{ovError} <Button size="xs" variant="ghost" onClick={loadOverview}>Try again</Button></div>
            ) : ovLoading || !overview ? <p style={muted}>Loading…</p> : (
              <>
                {!overview.ageGroup && (
                  <div style={{ ...errorBox, background: "var(--yd-warn-soft, #FEF3C7)", color: "var(--yd-charcoal)", borderColor: "var(--yd-warn, #F59E0B)" }}>
                    {overview.class.name} has no age group yet, so there is no checklist to rate.{" "}
                    {canManage ? <Button size="xs" variant="ghost" onClick={() => setTab("setup")}>Set it in Setup</Button> : "Ask the principal to set it."}
                  </div>
                )}
                <p style={{ ...muted, margin: "0 0 10px" }}>
                  {overview.class.name}{overview.ageGroup ? ` · ${AGE[overview.ageGroup]?.label}` : ""} · {termLabel(term)} · {fmtDateRange(term)}
                </p>
                {overview.rows.length === 0 ? <Empty text={`No children in ${overview.class.name}.`} /> : (
                  <div style={tableWrap}>
                    <table style={table}>
                      <thead><tr><th style={th}>Child</th><th style={th}>Report</th><th style={th}>Skills rated</th><th style={th}>Last change</th><th style={th} /></tr></thead>
                      <tbody>
                        {overview.rows.map(row => {
                          const st = STATUS[row.status];
                          return (
                            <tr key={row.studentId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                              <td style={{ ...td, fontWeight: 600 }}>{row.studentName}</td>
                              <td style={td}><Badge variant={st.badge} dot>{st.label}</Badge></td>
                              <td style={td}>{row.progress ? <Progress {...row.progress} /> : <span style={muted}>—</span>}</td>
                              <td style={{ ...td, ...muted }}>{row.updatedByName ? `${row.updatedByName}, ${fmtWhen(row.updatedAt)}` : ""}</td>
                              <td style={{ ...td, textAlign: "right" }}>
                                <Button size="xs" variant={row.status === "not_started" ? "outline" : "ghost"} loading={opening === row.studentId}
                                  disabled={!overview.ageGroup && row.status === "not_started"} onClick={() => openChild(row.studentId)}>
                                  {row.status === "not_started" ? "Start" : row.status === "submitted" && canManage ? "Review" : "Open"}
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )
          )}

          {tab === "review" && canManage && (
            review === null ? <p style={muted}>Loading…</p> : review.length === 0 ? (
              <Empty icon={ClipboardCheck} text={`No reports are waiting for review for ${term ? `${term.label} ${term.academicYear}` : "this term"}.`} />
            ) : (
              <div style={tableWrap}>
                <table style={table}>
                  <thead><tr><th style={th}>Child</th><th style={th}>Class</th><th style={th}>Submitted</th><th style={th} /></tr></thead>
                  <tbody>
                    {review.map(rep => (
                      <tr key={rep.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        <td style={{ ...td, fontWeight: 600 }}>{rep.studentName}</td>
                        <td style={td}>{rep.className}</td>
                        <td style={{ ...td, ...muted }}>{rep.submittedByName}, {fmtWhen(rep.submittedAt)}</td>
                        <td style={{ ...td, textAlign: "right" }}>
                          <Button size="xs" variant="outline" loading={opening === rep.studentId} onClick={() => openChild(rep.studentId)}>Review</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {tab === "setup" && canManage && meta && (
            <SetupTab meta={meta} classes={classes} toast={toast} onSaved={settings => { setMeta(m => ({ ...m, settings })); loadOverview(); }} onTermsChanged={loadMeta} />
          )}
        </>
      )}
    </PageShell>
  );
}

function fmtDateRange(t) {
  if (!t) return "";
  const f = iso => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return `${f(t.start)} – ${f(t.end)}`;
}

function Progress({ rated, total }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <span style={{ width: 80, height: 6, borderRadius: 3, background: "var(--yd-bg-sunken)", overflow: "hidden" }}>
        <span style={{ display: "block", height: "100%", width: `${total ? (rated / total) * 100 : 0}%`, background: rated === total ? "var(--yd-success)" : "var(--yd-yellow-500, #F5C518)" }} />
      </span>
      <span style={muted}>{rated}/{total}</span>
    </span>
  );
}

/** Terms, each class's age group, and the checklist. Admin tier. */
function SetupTab({ meta, classes, toast, onSaved, onTermsChanged }) {
  const [ages, setAges] = useState(meta.settings.classAgeGroups);
  const [savingAges, setSavingAges] = useState(false);
  const [skills, setSkills] = useState(null);
  const [age, setAge] = useState("nursery");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(null);   // { area, label }

  const loadSkills = useCallback(async () => {
    try { setSkills(await assessmentService.skills()); }
    catch (e) { toast(assessmentError(e, "Could not load the checklist."), "error"); setSkills([]); }
  }, [toast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadSkills(); }, [loadSkills]);

  const save = async (patch, ok) => {
    try { const s = await assessmentService.saveSettings(patch); onSaved(s); toast(ok, "success"); return s; }
    catch (e) { toast(assessmentError(e), "error"); return null; }
  };
  const changeTerms = async n => {
    if (!window.confirm(`Split the year into ${n} terms? This changes the terms for this year.`)) return;
    if (await save({ termCount: n }, `The year now has ${n} terms.`)) onTermsChanged();
  };
  const toggleHidden = async s => {
    const hidden = new Set(meta.settings.hiddenSkillIds);
    if (s.hidden) hidden.delete(s.id); else hidden.add(s.id);
    if (await save({ hiddenSkillIds: [...hidden] }, s.hidden ? "Skill back on the checklist." : "Skill hidden from new reports.")) loadSkills();
  };
  const addSkill = async () => {
    try { await assessmentService.addSkill({ ...adding, ageGroup: age }); setAdding(null); loadSkills(); toast("Skill added.", "success"); }
    catch (e) { toast(assessmentError(e), "error"); }
  };
  const removeSkill = async s => {
    if (!window.confirm(`Delete “${s.label}”? Reports already started keep it.`)) return;
    try { await assessmentService.removeSkill(s.id); loadSkills(); }
    catch (e) { toast(assessmentError(e), "error"); }
  };

  const list = (skills || []).filter(s => s.ageGroup === age && (!q || s.label.toLowerCase().includes(q.toLowerCase())));
  const agesDirty = JSON.stringify(ages) !== JSON.stringify(meta.settings.classAgeGroups);

  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", alignItems: "start" }}>
      <section style={panel}>
        <h3 style={h3}><Settings2 size={16} /> Terms</h3>
        <p style={lead}>The academic year runs April to March. How many progress reports go home each year?</p>
        <div style={{ display: "flex", gap: 8 }}>
          {meta.termCounts.map(n => (
            <Button key={n} size="sm" variant={meta.settings.termCount === n ? "primary" : "outline"} onClick={() => meta.settings.termCount !== n && changeTerms(n)}>{n} terms</Button>
          ))}
        </div>
        <ul style={{ ...muted, margin: "10px 0 0", paddingLeft: 18 }}>
          {meta.terms.filter(t => t.academicYear === meta.terms[meta.terms.length - 1].academicYear).map(t => <li key={t.id}>{t.label}: {fmtDateRange(t)}</li>)}
        </ul>
        <p style={{ ...muted, marginBottom: 0 }}>Once a year has reports, its number of terms is fixed.</p>

        <h3 style={{ ...h3, marginTop: 20 }}><ListChecks size={16} /> Age group of each class</h3>
        <p style={lead}>Decides which skills a class's children are rated on.</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {classes.map(cl => (
            <div key={cl.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ flex: 1, fontSize: 13.5 }}>{cl.name}</span>
              <div style={{ width: 190 }}>
                <Select aria-label={`Age group for ${cl.name}`} value={ages[cl.id] || ""}
                  options={[{ value: "", label: "Not set" }, ...AGE_GROUPS.map(a => ({ value: a.id, label: a.label }))]}
                  onChange={e => setAges(a => ({ ...a, [cl.id]: e.target.value || undefined }))} />
              </div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
          <Button size="sm" variant="primary" disabled={!agesDirty} loading={savingAges}
            onClick={async () => { setSavingAges(true); await save({ classAgeGroups: Object.fromEntries(Object.entries(ages).filter(([, v]) => v)) }, "Age groups saved."); setSavingAges(false); }}>
            Save age groups
          </Button>
        </div>
      </section>

      <section style={panel}>
        <h3 style={h3}><ClipboardCheck size={16} /> Skills checklist</h3>
        <p style={lead}>Built-in skills for every age group and learning area. Hide the ones you do not use, or add your own. Reports already started keep their skills.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          {AGE_GROUPS.map(a => <Button key={a.id} size="xs" variant={age === a.id ? "primary" : "ghost"} onClick={() => setAge(a.id)}>{a.label}</Button>)}
        </div>
        <Input aria-label="Search skills" placeholder="Search skills" value={q} onChange={e => setQ(e.target.value)} icon={<Search size={14} />} />
        {skills === null ? <p style={muted}>Loading…</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
            {AREAS.map(area => {
              const inArea = list.filter(s => s.area === area.id);
              if (!inArea.length && q) return null;
              return (
                <div key={area.id}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: AREA[area.id].color, marginBottom: 4 }}>{area.emoji} {area.label}</div>
                  {inArea.map(s => (
                    <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderTop: "1px solid var(--yd-border)", opacity: s.hidden ? 0.5 : 1 }}>
                      <span style={{ flex: 1, fontSize: 13, textDecoration: s.hidden ? "line-through" : "none" }}>{s.label}</span>
                      {!s.builtIn && <Badge variant="yellow">Ours</Badge>}
                      {s.builtIn
                        ? <Button size="xs" variant="ghost" onClick={() => toggleHidden(s)}>{s.hidden ? "Show" : "Hide"}</Button>
                        : <Button size="xs" variant="ghost" aria-label={`Delete ${s.label}`} onClick={() => removeSkill(s)}><Trash2 size={13} /></Button>}
                    </div>
                  ))}
                  {adding?.area === area.id ? (
                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      <div style={{ flex: 1 }}><Input autoFocus aria-label="New skill" placeholder="What the child can do" value={adding.label} maxLength={160}
                        onChange={e => setAdding(a => ({ ...a, label: e.target.value }))} onKeyDown={e => e.key === "Enter" && adding.label.trim() && addSkill()} /></div>
                      <Button size="sm" variant="primary" disabled={!adding.label.trim()} onClick={addSkill}>Add</Button>
                      <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>Cancel</Button>
                    </div>
                  ) : (
                    <button style={linkBtn} onClick={() => setAdding({ area: area.id, label: "" })}><Plus size={12} /> Add a skill</button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function Empty({ icon: Icon = ClipboardCheck, text }) {
  return (
    <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14 }}>
      <Icon size={28} style={{ marginBottom: 8, opacity: 0.6 }} />
      <p style={{ margin: 0, fontSize: 14 }}>{text}</p>
    </div>
  );
}

const lead      = { marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)", lineHeight: 1.5 };
const muted     = { color: "var(--yd-text-muted)", fontSize: 12 };
const h3        = { margin: "0 0 8px", fontSize: 15, display: "flex", alignItems: "center", gap: 8 };
const errorBox  = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const panel     = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 16, background: "var(--yd-surface)" };
const linkBtn   = { display: "inline-flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: "6px 0 0", cursor: "pointer", color: "var(--yd-text-soft)", fontSize: 12 };
const toolbar   = { display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" };
const tableWrap = { border: "1px solid var(--yd-border)", borderRadius: 12, overflow: "auto", background: "var(--yd-surface)" };
const table     = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th        = { textAlign: "left", padding: "10px 12px", fontSize: 12, fontWeight: 600, color: "var(--yd-text-muted)", background: "var(--yd-bg-sunken)" };
const td        = { padding: "8px 12px", color: "var(--yd-charcoal)", verticalAlign: "middle" };
