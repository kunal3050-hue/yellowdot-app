/**
 * LessonPlans.jsx — Lesson Plans & Curriculum
 * ─────────────────────────────────────────────────────────────────────
 * Teachers plan each week in the app: activities day by day, picked from the
 * activity library or written in, ticked off as they are done, and shared
 * with the class's parents. Above the week sit the month plan (a theme and
 * goals per learning area) and the year plan (a theme per month); the year
 * plan is written by the admin tier.
 *
 * Tabs: Week · Month · Year · Activity library, and at a franchise "From head
 * office": plans sent to the school, ready to use.
 *
 * A franchise head office uses the same page for the plans it sends out
 * (pages/franchise/HqCurriculum.jsx). It passes its own `api` and
 * `renderSend`; plans are then per age group, and ticking and sharing with
 * parents are off.
 *
 * Saved on the server (/api/lesson-plans). There is one plan per level,
 * class and period, so saving always writes the same plan. A tick is made
 * straight away and is never undone by saving the week.
 *
 * This page owns the data and every action. On a phone it renders
 * staffMobile/screens/PhoneLessonPlans.jsx: a day's activities to tick.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowDown, ArrowUp, CalendarRange, Check, ChevronLeft, ChevronRight, Copy, EyeOff, Library, NotebookPen,
  Pencil, Plus, Search, Share2, Trash2, X,
} from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Modal, Input, Select, Badge, useToast } from "../../components/ui";
import lessonPlanService, { lessonError } from "../../services/lessonPlanService";
import { fromOffice } from "../../services/franchiseService";
import FromHeadOffice from "./FromHeadOffice";
import { Chip, Empty, Section } from "./lessonParts";
import PhoneLessonPlans from "../../staffMobile/screens/PhoneLessonPlans";
import {
  AREAS, AREA, AGE_GROUPS, AGE, DAYS, addDays, addMonths, weekStart, dateOfDay, fmtShort, weekLabel, monthLabel, monthShort,
  yearLabel, fmtWhen, emptyDays, itemFromActivity, dayMinutes, academicYearOf, themeFor,
} from "./lessonMeta";

const blankWeek = (classId, period) => ({ id: null, level: "week", classId, period, theme: "", goals: "", notes: "", days: emptyDays(), shared: false, counts: { total: 0, done: 0 } });

export default function LessonPlans({ api = lessonPlanService, renderSend = null }) {
  const office = !!renderSend;
  const isMobile = useIsMobile();
  const { show: toast } = useToast();

  const [meta, setMeta]         = useState(null);
  const [metaError, setMetaError] = useState("");
  const [params]                = useSearchParams();
  const [tab, setTab]           = useState(params.get("tab") === "office" ? "office" : "week");
  const [inbox, setInbox]       = useState(null);      // what head office sent, at a franchise
  const [library, setLibrary]   = useState(null);
  const [classId, setClassId]   = useState("");

  // Week
  const [week, setWeek]         = useState(null);
  const [weekPlans, setWeekPlans] = useState([]);
  const [framePlans, setFramePlans] = useState({ month: [], year: [] });
  const [weekLoading, setWeekLoading] = useState(true);
  const [weekError, setWeekError] = useState("");
  const [editing, setEditing]   = useState(null);     // the week draft being edited
  const [copying, setCopying]   = useState(false);
  const [showSat, setShowSat]   = useState(false);
  const [busy, setBusy]         = useState("");

  const canManage = !!meta?.canManage;
  const classes = useMemo(() => meta?.classes || [], [meta]);

  const loadMeta = useCallback(async () => {
    setMetaError("");
    try {
      const m = await api.meta();
      setMeta(m);
      setWeek(w => w || m.current.week);
      setClassId(c => c || m.classes[0]?.id || "");
    } catch (e) { setMetaError(lessonError(e, "Could not load lesson plans.")); setWeekLoading(false); }
  }, [api]);
  const loadLibrary = useCallback(async () => {
    try { setLibrary(await api.activities()); }
    catch (e) { toast(lessonError(e, "Could not load the activity library."), "error"); setLibrary([]); }
  }, [api, toast]);
  // Most schools are not a franchise, or their package has none: no tab then.
  const loadInbox = useCallback(async () => {
    try { const r = await fromOffice.list(); setInbox(r.linked ? r : null); }
    catch { setInbox(null); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { if (!office && !isMobile) loadInbox(); }, [office, isMobile, loadInbox]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadMeta(); loadLibrary(); }, [loadMeta, loadLibrary]);

  const loadWeek = useCallback(async () => {
    if (!week) return;
    setWeekLoading(true); setWeekError("");
    try {
      const [w, m, y] = await Promise.all([
        api.list("week", week),
        api.list("month", week.slice(0, 7)),
        api.list("year", academicYearOf(week)),
      ]);
      setWeekPlans(w.plans); setFramePlans({ month: m.plans, year: y.plans });
    } catch (e) { setWeekError(lessonError(e, "Could not load the week.")); }
    finally { setWeekLoading(false); }
  }, [api, week]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadWeek(); }, [loadWeek]);

  const plan = useMemo(() => weekPlans.find(p => p.classId === classId) || (week && classId ? blankWeek(classId, week) : null), [weekPlans, classId, week]);
  const frame = classId && week ? themeFor(classId, framePlans.month, framePlans.year, week.slice(0, 7)) : null;
  const replacePlan = p => setWeekPlans(list => [...list.filter(x => x.id !== p.id), p]);

  const run = async (key, fn, done) => {
    setBusy(key);
    try { const out = await fn(); if (done) done(out); }
    catch (e) { toast(lessonError(e), "error"); }
    finally { setBusy(""); }
  };

  const toggle = (item) => {
    if (!plan?.id) return;
    // Optimistic: the tick shows at once; the server's copy replaces it.
    const flip = p => ({ ...p, days: Object.fromEntries(Object.entries(p.days).map(([k, l]) => [k, l.map(i => (i.id === item.id ? { ...i, done: !item.done } : i))])) });
    setWeekPlans(list => list.map(p => (p.id === plan.id ? flip(p) : p)));
    lessonPlanService.markDone(plan.id, item.id, !item.done).then(replacePlan).catch(e => { toast(lessonError(e), "error"); loadWeek(); });
  };

  const saveWeek = draft => run("save", () => api.save({
    level: "week", classId: draft.classId, period: draft.period, theme: draft.theme, goals: draft.goals, notes: draft.notes, days: draft.days,
  }), saved => { replacePlan(saved); setEditing(null); toast("Week saved.", "success"); });

  const share = () => run("share", () => lessonPlanService.share(plan.id), ({ plan: p, notified }) => {
    replacePlan(p);
    toast(notified ? `Shared. The parents of ${notified} ${notified === 1 ? "child" : "children"} were told.` : "Shared with parents again.", "success");
  });
  const unshare = () => run("share", () => lessonPlanService.unshare(plan.id), p => { replacePlan(p); toast("Parents no longer see this week.", "success"); });
  const removeWeek = () => {
    if (!window.confirm(office ? "Delete this week's plan? Schools keep the copies you sent." : "Delete this week's plan for the class? Ticks and notes are lost.")) return;
    run("delete", () => api.remove(plan.id), () => { setWeekPlans(l => l.filter(p => p.id !== plan.id)); toast("Week deleted.", "success"); });
  };

  // ── Phone ──────────────────────────────────────────────────────────────────
  if (isMobile) {
    return (
      <PhoneLessonPlans
        classes={classes} classId={classId} onClass={setClassId}
        week={week} today={meta?.current.today} onWeek={setWeek}
        plan={plan} frame={frame} loading={weekLoading || !meta} error={metaError || weekError} onRetry={meta ? loadWeek : loadMeta}
        onToggle={toggle}
      />
    );
  }

  const header = (
    <PageHeader
      title={office ? "Curriculum" : "Lesson Plans"}
      tag={office ? undefined : "Curriculum"}
      subtitle={office ? "Write plans once and send them to your schools. Each school gets its own copy." : "Plan each week, tick off what was done and share it with parents"}
      onRefresh={() => { loadWeek(); loadLibrary(); if (!office) loadInbox(); }}
    />
  );

  if (metaError) {
    return <PageShell header={header}><div style={errorBox}>{metaError} <Button size="xs" variant="ghost" onClick={loadMeta}>Try again</Button></div></PageShell>;
  }

  const shown = tab === "office" && !inbox ? "week" : tab;
  const waiting = (inbox?.items || []).filter(i => !i.usedAt).length;
  const items = plan ? DAYS.flatMap(d => plan.days[d.id] || []) : [];
  const shownDays = DAYS.filter(d => d.id !== "sat" || showSat || (plan?.days.sat || []).length || (editing?.days.sat || []).length);

  return (
    <PageShell
      header={header}
      kpis={!office && shown === "week" && (
        <KpiRow maxWidth={760}>
          <KpiCard label="Activities this week" value={items.length} loading={weekLoading} />
          <KpiCard label="Done" value={items.filter(i => i.done).length} comparison={items.length ? `of ${items.length}` : undefined} loading={weekLoading} />
          <KpiCard label="Classes shared with parents" value={weekPlans.filter(p => p.shared).length} comparison={`of ${classes.length}`} loading={weekLoading} />
        </KpiRow>
      )}
    >
      <div style={{ marginBottom: 16 }}>
        <Tabs
          tabs={[
            { id: "week", label: "Week" },
            { id: "month", label: "Month" },
            { id: "year", label: "Year" },
            { id: "library", label: "Activity library", count: library ? library.length : undefined },
            ...(inbox ? [{ id: "office", label: "From head office", count: waiting || undefined }] : []),
          ]}
          activeTab={shown} onChange={t => { if (editing && !window.confirm("Leave without saving the week?")) return; setEditing(null); setTab(t); }}
        />
      </div>

      {shown === "week" && (
        <>
          <div style={toolbar}>
            <ClassPicker classes={classes} office={office} value={classId} onChange={v => { if (editing && !window.confirm("Leave without saving the week?")) return; setEditing(null); setClassId(v); }} />
            <PeriodNav
              label={week ? weekLabel(week) : ""}
              onPrev={() => setWeek(w => addDays(w, -7))} onNext={() => setWeek(w => addDays(w, 7))}
              onToday={meta && week !== meta.current.week ? () => setWeek(meta.current.week) : null} todayLabel="This week"
              disabled={!!editing}
            />
            <div style={{ flex: 1 }} />
            {plan && !editing && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {plan.id && canManage && <Button size="sm" variant="ghost" leftIcon={<Trash2 size={14} />} loading={busy === "delete"} onClick={removeWeek}>Delete</Button>}
                {plan.id && <Button size="sm" variant="ghost" leftIcon={<Copy size={14} />} onClick={() => setCopying(true)}>Copy</Button>}
                {office ? items.length > 0 && renderSend({ kind: "plan", id: plan.id, title: `${plan.theme || "Week plan"} · ${plan.className}` }) : plan.id && (plan.shared
                  ? <Button size="sm" variant="outline" leftIcon={<EyeOff size={14} />} loading={busy === "share"} onClick={unshare}>Stop sharing</Button>
                  : <Button size="sm" variant="outline" leftIcon={<Share2 size={14} />} loading={busy === "share"} disabled={!items.length} onClick={share}>Share with parents</Button>)}
                <Button size="sm" variant="primary" leftIcon={<Pencil size={14} />} onClick={() => setEditing(structuredClone(plan))}>
                  {items.length ? "Edit week" : "Plan this week"}
                </Button>
              </div>
            )}
          </div>

          {classes.length === 0 && meta ? (
            <Empty icon={NotebookPen} text="No classes are set up yet. Add classes under Academics first." />
          ) : weekError ? (
            <div style={errorBox}>{weekError} <Button size="xs" variant="ghost" onClick={loadWeek}>Try again</Button></div>
          ) : weekLoading || !plan ? <p style={muted}>Loading…</p> : (
            <>
              <WeekHeader plan={editing || plan} frame={frame} editing={!!editing} office={office} onChange={patch => setEditing(d => ({ ...d, ...patch }))} />
              {!editing && !items.length ? (
                <Empty icon={NotebookPen} text={`Nothing planned for ${plan.className || (office ? "this age group" : "this class")} this week yet.`}
                  action={<Button variant="outline" size="sm" leftIcon={<Plus size={14} />} onClick={() => setEditing(structuredClone(plan))}>Plan this week</Button>} />
              ) : (
                <WeekGrid
                  days={shownDays} week={week} today={meta?.current.today}
                  plan={editing || plan} editing={!!editing} library={library || []} meta={meta}
                  onToggle={office ? null : toggle}
                  onChangeDays={days => setEditing(d => ({ ...d, days }))}
                />
              )}
              {!shownDays.some(d => d.id === "sat") && (
                <button style={{ ...linkBtn, marginTop: 10 }} onClick={() => setShowSat(true)}><Plus size={13} /> Show Saturday</button>
              )}
              {editing && (
                <div style={stickyBar}>
                  <span style={muted}>{DAYS.reduce((n, d) => n + editing.days[d.id].length, 0)} activities</span>
                  <div style={{ flex: 1 }} />
                  <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy === "save"}>Cancel</Button>
                  <Button variant="primary" leftIcon={<Check size={14} />} loading={busy === "save"} onClick={() => saveWeek(editing)}>Save week</Button>
                </div>
              )}
              {!editing && plan.id && (
                <p style={{ ...muted, marginTop: 14 }}>
                  {office ? "Schools see this only after you send it." : plan.shared ? `Parents can see this week · shared by ${plan.sharedByName || "staff"} ${fmtWhen(plan.sharedAt)}` : "Only staff can see this week."}
                  {plan.updatedByName ? ` · Last changed by ${plan.updatedByName} ${fmtWhen(plan.updatedAt)}` : ""}
                </p>
              )}
            </>
          )}
          {copying && plan?.id && (
            <CopyDialog office={office} plan={plan} classes={classes} busy={busy === "copy"} onClose={() => setCopying(false)}
              onCopy={body => run("copy", () => api.copy(plan.id, body), ({ copied, skipped }) => {
                setCopying(false); loadWeek();
                const names = id => classes.find(c => c.id === id)?.name || id;
                const msg = [copied.length && `Copied to ${copied.length} ${copied.length === 1 ? "plan" : "plans"}`,
                  skipped.filter(s => s.reason === "exists").length && `skipped ${skipped.filter(s => s.reason === "exists").map(s => names(s.classId)).join(", ")} (already planned)`]
                  .filter(Boolean).join("; ");
                toast(msg || "Nothing to copy.", copied.length ? "success" : "info");
              })} />
          )}
        </>
      )}

      {shown === "month" && meta && <MonthTab api={api} renderSend={renderSend} meta={meta} classes={classes} canManage={canManage} toast={toast} />}
      {shown === "year" && meta && <YearTab api={api} renderSend={renderSend} meta={meta} classes={classes} canManage={canManage} toast={toast} />}
      {shown === "office" && meta && (
        <FromHeadOffice inbox={inbox} classes={classes} canManage={canManage} toast={toast}
          onUsed={() => { loadInbox(); loadWeek(); loadLibrary(); }} />
      )}
      {shown === "library" && meta && (
        <LibraryTab api={api} renderSend={renderSend} library={library} canManage={canManage} me={meta.me} toast={toast} onChanged={loadLibrary} />
      )}
    </PageShell>
  );
}

// ── Pickers ─────────────────────────────────────────────────────────────────

function ClassPicker({ classes, value, onChange, allowAll, office }) {
  const options = [...(allowAll ? [{ value: "", label: office ? "All ages" : "Whole school" }] : []), ...classes.map(c => ({ value: c.id, label: c.name }))];
  return (
    <div style={{ width: 210 }}>
      <Select aria-label={office ? "Age group" : "Class"} value={value} options={options} onChange={e => onChange(e.target.value)} />
    </div>
  );
}

function PeriodNav({ label, onPrev, onNext, onToday, todayLabel, disabled }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
      <Button size="sm" variant="ghost" onClick={onPrev} disabled={disabled} aria-label="Previous"><ChevronLeft size={16} /></Button>
      <span style={{ minWidth: 150, textAlign: "center", fontWeight: 700, fontSize: 14, color: "var(--yd-charcoal)" }}>{label}</span>
      <Button size="sm" variant="ghost" onClick={onNext} disabled={disabled} aria-label="Next"><ChevronRight size={16} /></Button>
      {onToday && <Button size="sm" variant="ghost" onClick={onToday} disabled={disabled}>{todayLabel}</Button>}
    </div>
  );
}

// ── Week ────────────────────────────────────────────────────────────────────

function WeekHeader({ plan, frame, editing, office, onChange }) {
  return (
    <div style={{ ...panel, marginBottom: 14, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 280px" }}>
          {editing
            ? <Input label="This week's theme" value={plan.theme} maxLength={120} placeholder="e.g. Fruits and vegetables" onChange={e => onChange({ theme: e.target.value })} />
            : <>
                <div style={smallCaps}>This week</div>
                <div style={{ fontSize: 17, fontWeight: 700, color: "var(--yd-charcoal)" }}>{plan.theme || <span style={muted}>No theme set</span>}</div>
              </>}
        </div>
        <div style={{ flex: "1 1 240px" }}>
          <div style={smallCaps}>{frame?.from === "year" ? "From the year plan" : "This month"}</div>
          <div style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>{frame?.theme || <span style={muted}>No month theme yet</span>}</div>
          {frame?.goals && <div style={{ ...muted, marginTop: 2, whiteSpace: "pre-line" }}>{frame.goals}</div>}
        </div>
        {!editing && !office && <Badge variant={plan.shared ? "success" : "neutral"} dot>{plan.shared ? "Parents can see" : "Staff only"}</Badge>}
      </div>
      {editing ? (
        <label style={{ display: "grid", gap: 6 }}>
          <span style={fieldLabel}>Goals for the week</span>
          <textarea className="yd-input" rows={2} maxLength={2000} value={plan.goals} style={textarea}
            placeholder="What the children should be able to do by Friday" onChange={e => onChange({ goals: e.target.value })} />
        </label>
      ) : plan.goals ? <div style={{ fontSize: 13, color: "var(--yd-charcoal)", whiteSpace: "pre-line" }}><strong>Goals:</strong> {plan.goals}</div> : null}
    </div>
  );
}

function WeekGrid({ days, week, today, plan, editing, library, meta, onToggle, onChangeDays }) {
  const [adding, setAdding] = useState(null);       // day id the picker adds to
  const [noteFor, setNoteFor] = useState(null);     // { day, index }
  const max = meta?.maxItemsPerDay || 12;
  const setDay = (day, list) => onChangeDays({ ...plan.days, [day]: list });
  const move = (day, i, by) => {
    const list = [...plan.days[day]]; const [m] = list.splice(i, 1); list.splice(i + by, 0, m); setDay(day, list);
  };

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 10 }}>
        {days.map(d => {
          const list = plan.days[d.id] || [];
          const date = dateOfDay(week, d.id);
          const isToday = date === today;
          return (
            <section key={d.id} style={{ ...dayCol, ...(isToday ? { borderColor: "var(--yd-yellow)", boxShadow: "0 0 0 2px var(--yd-yellow-light)" } : null) }} aria-label={d.label}>
              <header style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontWeight: 700, color: "var(--yd-charcoal)" }}>{d.short} <span style={{ ...muted, fontWeight: 500 }}>{fmtShort(date)}</span></span>
                {isToday ? <Badge variant="yellow">Today</Badge> : list.length > 0 && <span style={muted}>{dayMinutes(list) ? `${dayMinutes(list)} min` : ""}</span>}
              </header>
              <div style={{ display: "grid", gap: 6 }}>
                {list.length === 0 && !editing && <p style={{ ...muted, margin: "4px 0" }}>Nothing planned.</p>}
                {list.map((it, i) => (
                  <ItemCard key={it.id || `n${i}`} it={it} editing={editing}
                    onToggle={onToggle && (() => onToggle(it))}
                    onRemove={() => setDay(d.id, list.filter((_, j) => j !== i))}
                    onUp={i > 0 ? () => move(d.id, i, -1) : null}
                    onDown={i < list.length - 1 ? () => move(d.id, i, 1) : null}
                    onNote={() => setNoteFor({ day: d.id, index: i, value: it.note || "" })}
                  />
                ))}
                {editing && list.length < max && (
                  <button style={addBtn} onClick={() => setAdding(d.id)}><Plus size={14} /> Add activity</button>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {adding && (
        <ActivityPicker library={library} dayLabel={DAYS.find(x => x.id === adding).label} onClose={() => setAdding(null)}
          onPick={item => { setDay(adding, [...plan.days[adding], item]); setAdding(null); }} />
      )}
      <Modal isOpen={!!noteFor} onClose={() => setNoteFor(null)} title="Note for this activity"
        footer={<div style={footerRow}>
          <Button variant="ghost" onClick={() => setNoteFor(null)}>Cancel</Button>
          <Button variant="primary" onClick={() => {
            const list = plan.days[noteFor.day].map((x, j) => (j === noteFor.index ? { ...x, note: noteFor.value } : x));
            setDay(noteFor.day, list); setNoteFor(null);
          }}>Done</Button>
        </div>}>
        {noteFor && (
          <textarea className="yd-input" rows={3} maxLength={500} autoFocus value={noteFor.value} style={textarea}
            placeholder="e.g. Use the vegetable market picture; Diya's group goes first"
            onChange={e => setNoteFor(n => ({ ...n, value: e.target.value }))} />
        )}
      </Modal>
    </>
  );
}

function ItemCard({ it, editing, onToggle, onRemove, onUp, onDown, onNote }) {
  const area = AREA[it.learningArea];
  return (
    <div style={{ ...itemCard, borderLeftColor: area?.color || "var(--yd-border)", opacity: !editing && it.done ? 0.75 : 1 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        {!editing && it.id && onToggle && (
          <button onClick={onToggle} aria-pressed={!!it.done} aria-label={`${it.done ? "Untick" : "Tick"} ${it.title}`} style={tick(it.done)}>
            {it.done && <Check size={12} strokeWidth={3} />}
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)", textDecoration: !editing && it.done ? "line-through" : "none" }}>{it.title}</div>
          <div style={{ fontSize: 11, color: "var(--yd-text-muted)", marginTop: 2 }}>
            {area ? `${area.emoji} ${area.label}` : "Other"}{it.durationMins ? ` · ${it.durationMins} min` : ""}
          </div>
          {it.note && <div style={{ fontSize: 12, color: "var(--yd-text-soft)", marginTop: 4, whiteSpace: "pre-line" }}>{it.note}</div>}
          {!editing && it.done && it.doneByName && <div style={{ fontSize: 11, color: "var(--yd-success)", marginTop: 4 }}>Done · {it.doneByName}</div>}
        </div>
      </div>
      {editing && (
        <div style={{ display: "flex", gap: 2, marginTop: 6, justifyContent: "flex-end" }}>
          <Button size="xs" variant="ghost" onClick={onNote} aria-label="Note"><Pencil size={12} /></Button>
          <Button size="xs" variant="ghost" disabled={!onUp} onClick={onUp} aria-label="Move up"><ArrowUp size={12} /></Button>
          <Button size="xs" variant="ghost" disabled={!onDown} onClick={onDown} aria-label="Move down"><ArrowDown size={12} /></Button>
          <Button size="xs" variant="ghost" onClick={onRemove} aria-label="Remove"><X size={12} /></Button>
        </div>
      )}
    </div>
  );
}

function ActivityPicker({ library, dayLabel, onPick, onClose }) {
  const [q, setQ]       = useState("");
  const [area, setArea] = useState("");
  const [age, setAge]   = useState("");
  const [own, setOwn]   = useState({ title: "", learningArea: "language", durationMins: 15 });
  const ql = q.trim().toLowerCase();
  const shown = library.filter(a => (!area || a.learningArea === area) && (!age || a.ageGroups.includes(age))
    && (!ql || a.title.toLowerCase().includes(ql) || a.objective.toLowerCase().includes(ql)));
  return (
    <Modal isOpen onClose={onClose} size="lg" title={`Add to ${dayLabel}`}>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <SearchBox value={q} onChange={setQ} placeholder="Search activities" />
          <div style={{ width: 190 }}><Select aria-label="Learning area" value={area} onChange={e => setArea(e.target.value)}
            options={[{ value: "", label: "Every area" }, ...AREAS.map(a => ({ value: a.id, label: `${a.emoji} ${a.label}` }))]} /></div>
          <div style={{ width: 170 }}><Select aria-label="Age group" value={age} onChange={e => setAge(e.target.value)}
            options={[{ value: "", label: "Every age" }, ...AGE_GROUPS.map(a => ({ value: a.id, label: a.label }))]} /></div>
        </div>
        <div style={{ maxHeight: 340, overflowY: "auto", display: "grid", gap: 6 }}>
          {shown.length === 0 && <p style={muted}>No activity matches. Write your own below.</p>}
          {shown.map(a => (
            <button key={a.id} style={pickRow} onClick={() => onPick(itemFromActivity(a))}>
              <span style={{ fontSize: 18 }} aria-hidden="true">{AREA[a.learningArea]?.emoji}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 600, color: "var(--yd-charcoal)" }}>{a.title}{!a.builtIn && <span style={{ ...muted, fontWeight: 500 }}> · yours</span>}</span>
                <span style={{ display: "block", fontSize: 12, color: "var(--yd-text-muted)" }}>{a.objective}</span>
              </span>
              <span style={{ ...muted, whiteSpace: "nowrap" }}>{a.ageGroups.map(g => AGE[g]?.short).join(" · ")}{a.durationMins ? ` · ${a.durationMins} min` : ""}</span>
            </button>
          ))}
        </div>
        <div style={{ ...panel, background: "var(--yd-bg-sunken)" }}>
          <div style={{ ...fieldLabel, marginBottom: 8 }}>Or write your own</div>
          <Input aria-label="Activity" placeholder="e.g. Visit to the school garden" value={own.title} maxLength={120} onChange={e => setOwn(o => ({ ...o, title: e.target.value }))} />
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 90px auto", gap: 8, alignItems: "end", marginTop: 8 }}>
            <Select aria-label="Learning area" value={own.learningArea} onChange={e => setOwn(o => ({ ...o, learningArea: e.target.value }))}
              options={AREAS.map(a => ({ value: a.id, label: `${a.emoji} ${a.label}` }))} />
            <Input aria-label="Minutes" type="number" min={0} max={240} value={own.durationMins} onChange={e => setOwn(o => ({ ...o, durationMins: e.target.value }))} />
            <Button variant="primary" disabled={!own.title.trim()} onClick={() => onPick({ id: "", activityId: "", note: "", ...own, title: own.title.trim(), durationMins: Number(own.durationMins) || 0 })}>Add</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function CopyDialog({ office, plan, classes, busy, onClose, onCopy }) {
  const [toPeriod, setToPeriod] = useState(addDays(plan.period, 7));
  const [toClassIds, setToClassIds] = useState([plan.classId]);
  const [replace, setReplace] = useState(false);
  const toggle = id => setToClassIds(l => (l.includes(id) ? l.filter(x => x !== id) : [...l, id]));
  return (
    <Modal isOpen onClose={onClose} title="Copy this week"
      footer={<div style={footerRow}>
        <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" leftIcon={<Copy size={14} />} loading={busy} disabled={!toClassIds.length}
          onClick={() => onCopy({ toPeriod, toClassIds, replace })}>Copy</Button>
      </div>}>
      <div style={{ display: "grid", gap: 14 }}>
        <p style={lead}>Activities, theme and goals are copied{office ? "." : "; ticks and sharing are not."}</p>
        <Input label="To the week of" type="date" value={toPeriod} onChange={e => setToPeriod(e.target.value ? weekStart(e.target.value) : toPeriod)}
          hint={weekLabel(toPeriod)} />
        <div>
          <div style={{ ...fieldLabel, marginBottom: 8 }}>{office ? "For these age groups" : "For these classes"}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {classes.map(c => <Chip key={c.id} active={toClassIds.includes(c.id)} onClick={() => toggle(c.id)}>{c.name}</Chip>)}
          </div>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
          <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /> Replace weeks that are already planned
        </label>
      </div>
    </Modal>
  );
}

// ── Month ───────────────────────────────────────────────────────────────────

function useLevelPlan(api, level, period, classId, toast) {
  const [plans, setPlans]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]   = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setPlans((await api.list(level, period)).plans); }
    catch (e) { setError(lessonError(e, "Could not load the plan.")); }
    finally { setLoading(false); }
  }, [api, level, period]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  const plan = plans.find(p => p.classId === classId) || null;
  const save = async body => {
    const saved = await api.save({ level, period, classId, ...body });
    setPlans(l => [...l.filter(p => p.id !== saved.id), saved]);
    toast("Plan saved.", "success");
    return saved;
  };
  const remove = async () => {
    await api.remove(plan.id);
    setPlans(l => l.filter(p => p.id !== plan.id));
    toast("Plan deleted.", "success");
  };
  return { plans, plan, loading, error, load, save, remove };
}

const sendTitle = (plan, what) => `${plan.theme || what} · ${plan.classId ? plan.className : "All ages"}`;

function MonthTab({ api, renderSend, meta, classes, canManage, toast }) {
  const [month, setMonth] = useState(meta.current.month);
  const [classId, setClassId] = useState("");
  const { plans, plan, loading, error, load, save, remove } = useLevelPlan(api, "month", month, classId, toast);
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the form follows the loaded plan
  useEffect(() => { setD(plan ? { theme: plan.theme, goals: plan.goals, notes: plan.notes, areaGoals: { ...plan.areaGoals } } : { theme: "", goals: "", notes: "", areaGoals: {} }); }, [plan, month, classId]);

  const submit = async () => { setBusy(true); try { await save(d); } catch (e) { toast(lessonError(e), "error"); } finally { setBusy(false); } };
  const del = async () => {
    if (!window.confirm("Delete this month's plan?")) return;
    setBusy(true); try { await remove(); } catch (e) { toast(lessonError(e), "error"); } finally { setBusy(false); }
  };

  return (
    <>
      <div style={toolbar}>
        <ClassPicker classes={classes} office={!!renderSend} value={classId} onChange={setClassId} allowAll />
        <PeriodNav label={monthLabel(month)} onPrev={() => setMonth(m => addMonths(m, -1))} onNext={() => setMonth(m => addMonths(m, 1))}
          onToday={month !== meta.current.month ? () => setMonth(meta.current.month) : null} todayLabel="This month" />
        <div style={{ flex: 1 }} />
        <span style={muted}>{plans.length ? `Planned for: ${plans.map(p => (renderSend && !p.classId ? "All ages" : p.className)).join(", ")}` : "No month plans yet"}</span>
      </div>
      {error ? <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>
        : loading || !d ? <p style={muted}>Loading…</p> : (
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ ...panel, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)", gap: 14 }}>
              <Input label="Theme of the month" value={d.theme} maxLength={120} placeholder="e.g. Food we eat" onChange={e => setD(x => ({ ...x, theme: e.target.value }))} />
              <label style={{ display: "grid", gap: 6 }}>
                <span style={fieldLabel}>What the children will work towards</span>
                <textarea className="yd-input" rows={2} maxLength={2000} value={d.goals} style={textarea} onChange={e => setD(x => ({ ...x, goals: e.target.value }))} />
              </label>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>
              {AREAS.map(a => (
                <label key={a.id} style={{ ...panel, borderTop: `3px solid ${a.color}`, display: "grid", gap: 6 }}>
                  <span style={fieldLabel}>{a.emoji} {a.label}</span>
                  <textarea className="yd-input" rows={3} maxLength={600} value={d.areaGoals[a.id] || ""} style={textarea}
                    placeholder="Goals for this area" onChange={e => setD(x => ({ ...x, areaGoals: { ...x.areaGoals, [a.id]: e.target.value } }))} />
                </label>
              ))}
            </div>
            <label style={{ display: "grid", gap: 6 }}>
              <span style={fieldLabel}>Notes</span>
              <textarea className="yd-input" rows={2} maxLength={2000} value={d.notes} style={textarea} placeholder="Events, festivals, resources to collect"
                onChange={e => setD(x => ({ ...x, notes: e.target.value }))} />
            </label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {plan?.updatedByName && <span style={muted}>Last changed by {plan.updatedByName} {fmtWhen(plan.updatedAt)}</span>}
              <div style={{ flex: 1 }} />
              {plan && canManage && <Button variant="ghost" leftIcon={<Trash2 size={14} />} disabled={busy} onClick={del}>Delete</Button>}
              {plan && renderSend?.({ kind: "plan", id: plan.id, title: sendTitle(plan, "Month plan"), unsaved: ["theme", "goals", "notes"].some(k => d[k] !== plan[k]) || AREAS.some(a => (d.areaGoals[a.id] || "") !== (plan.areaGoals[a.id] || "")) })}
              <Button variant="primary" leftIcon={<Check size={14} />} loading={busy} onClick={submit}>Save month plan</Button>
            </div>
          </div>
        )}
    </>
  );
}

// ── Year ────────────────────────────────────────────────────────────────────

function YearTab({ api, renderSend, meta, classes, canManage, toast }) {
  const [year, setYear] = useState(meta.current.year);
  const [classId, setClassId] = useState("");
  const { plan, loading, error, load, save, remove } = useLevelPlan(api, "year", year, classId, toast);
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => addMonths(`${year}-04`, i)), [year]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the form follows the loaded plan
  useEffect(() => { setD({ theme: plan?.theme || "", goals: plan?.goals || "", months: months.map(m => plan?.months?.find(r => r.month === m) || { month: m, theme: "", focus: "" }) }); }, [plan, months]);
  const setRow = (i, patch) => setD(x => ({ ...x, months: x.months.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const ro = !canManage;

  const submit = async () => { setBusy(true); try { await save(d); } catch (e) { toast(lessonError(e), "error"); } finally { setBusy(false); } };
  const del = async () => {
    if (!window.confirm("Delete the year plan?")) return;
    setBusy(true); try { await remove(); } catch (e) { toast(lessonError(e), "error"); } finally { setBusy(false); }
  };

  return (
    <>
      <div style={toolbar}>
        <ClassPicker classes={classes} office={!!renderSend} value={classId} onChange={setClassId} allowAll />
        <PeriodNav label={`Academic year ${yearLabel(year)}`} onPrev={() => setYear(y => String(Number(y) - 1))} onNext={() => setYear(y => String(Number(y) + 1))}
          onToday={year !== meta.current.year ? () => setYear(meta.current.year) : null} todayLabel="This year" />
        <div style={{ flex: 1 }} />
        {ro && <span style={muted}>The principal or centre admin writes the year plan.</span>}
      </div>
      {error ? <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>
        : loading || !d ? <p style={muted}>Loading…</p> : ro && !plan ? (
          <Empty icon={CalendarRange} text="No year plan has been written for this year yet." />
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ ...panel, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)", gap: 14 }}>
              <Input label="Theme of the year" value={d.theme} maxLength={120} disabled={ro} placeholder="e.g. Curious explorers" onChange={e => setD(x => ({ ...x, theme: e.target.value }))} />
              <label style={{ display: "grid", gap: 6 }}>
                <span style={fieldLabel}>Aims for the year</span>
                <textarea className="yd-input" rows={2} maxLength={2000} disabled={ro} value={d.goals} style={textarea} onChange={e => setD(x => ({ ...x, goals: e.target.value }))} />
              </label>
            </div>
            <div style={tableWrap}>
              <table style={table}>
                <thead><tr><th style={{ ...th, width: 90 }}>Month</th><th style={{ ...th, width: "32%" }}>Theme</th><th style={th}>Focus</th></tr></thead>
                <tbody>
                  {d.months.map((r, i) => (
                    <tr key={r.month} style={{ borderTop: "1px solid var(--yd-border)", background: r.month === meta.current.month ? "var(--yd-yellow-light)" : undefined }}>
                      <td style={{ ...td, fontWeight: 700 }}>{monthShort(r.month)} <span style={muted}>{r.month.slice(2, 4)}</span></td>
                      <td style={td}>{ro ? r.theme || <span style={muted}>—</span>
                        : <input className="yd-input" aria-label={`Theme for ${monthLabel(r.month)}`} value={r.theme} maxLength={120} onChange={e => setRow(i, { theme: e.target.value })} />}</td>
                      <td style={td}>{ro ? r.focus || <span style={muted}>—</span>
                        : <input className="yd-input" aria-label={`Focus for ${monthLabel(r.month)}`} value={r.focus} maxLength={600} onChange={e => setRow(i, { focus: e.target.value })} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!ro && (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {plan?.updatedByName && <span style={muted}>Last changed by {plan.updatedByName} {fmtWhen(plan.updatedAt)}</span>}
                <div style={{ flex: 1 }} />
                {plan && <Button variant="ghost" leftIcon={<Trash2 size={14} />} disabled={busy} onClick={del}>Delete</Button>}
                {plan && renderSend?.({ kind: "plan", id: plan.id, title: sendTitle(plan, "Year plan"), unsaved: d.theme !== plan.theme || d.goals !== plan.goals || JSON.stringify(d.months) !== JSON.stringify(plan.months) })}
                <Button variant="primary" leftIcon={<Check size={14} />} loading={busy} onClick={submit}>Save year plan</Button>
              </div>
            )}
          </div>
        )}
    </>
  );
}

// ── Activity library ────────────────────────────────────────────────────────

const blankActivity = () => ({ title: "", learningArea: "language", ageGroups: [], durationMins: 15, objective: "", materials: "", steps: "" });

function LibraryTab({ api, renderSend, library, canManage, me, toast, onChanged }) {
  const [q, setQ]         = useState("");
  const [area, setArea]   = useState("");
  const [age, setAge]     = useState("");
  const [source, setSource] = useState("all");
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);    // { id?, ...fields }
  const [busy, setBusy]   = useState(false);

  if (!library) return <p style={muted}>Loading…</p>;
  const ql = q.trim().toLowerCase();
  const shown = library.filter(a => (!area || a.learningArea === area) && (!age || a.ageGroups.includes(age))
    && (source === "all" || (source === "own" ? !a.builtIn : a.builtIn))
    && (!ql || a.title.toLowerCase().includes(ql) || a.objective.toLowerCase().includes(ql) || a.materials.toLowerCase().includes(ql)));
  const mayEdit = a => !a.builtIn && (canManage || a.createdBy === me);

  const save = async () => {
    setBusy(true);
    try {
      const { id, ...body } = editing;
      if (id) await api.updateActivity(id, body); else await api.addActivity(body);
      toast(id ? "Activity saved." : "Added to your library.", "success");
      setEditing(null); setViewing(null); onChanged();
    } catch (e) { toast(lessonError(e), "error"); }
    finally { setBusy(false); }
  };
  const del = async a => {
    if (!window.confirm(`Remove “${a.title}” from your library? Weeks that already use it keep it.`)) return;
    setBusy(true);
    try { await api.removeActivity(a.id); toast("Activity removed.", "success"); setViewing(null); onChanged(); }
    catch (e) { toast(lessonError(e), "error"); }
    finally { setBusy(false); }
  };
  const copyOf = a => ({ ...blankActivity(), title: a.title, learningArea: a.learningArea, ageGroups: [...a.ageGroups], durationMins: a.durationMins, objective: a.objective, materials: a.materials, steps: a.steps });

  return (
    <>
      <div style={toolbar}>
        <SearchBox value={q} onChange={setQ} placeholder="Search activities or materials" />
        <div style={{ width: 200 }}><Select aria-label="Age group" value={age} onChange={e => setAge(e.target.value)}
          options={[{ value: "", label: "Every age" }, ...AGE_GROUPS.map(a => ({ value: a.id, label: a.label }))]} /></div>
        <div style={{ display: "flex", gap: 6 }}>
          <Chip active={source === "all"} onClick={() => setSource("all")}>All</Chip>
          <Chip active={source === "own"} onClick={() => setSource("own")}>{renderSend ? "Yours" : "Your school's"}</Chip>
          <Chip active={source === "builtIn"} onClick={() => setSource("builtIn")}>Built-in</Chip>
        </div>
        <div style={{ flex: 1 }} />
        <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} onClick={() => setEditing(blankActivity())}>Add activity</Button>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
        <Chip active={!area} onClick={() => setArea("")}>Every area</Chip>
        {AREAS.map(a => <Chip key={a.id} active={area === a.id} onClick={() => setArea(area === a.id ? "" : a.id)}>{a.emoji} {a.label}</Chip>)}
      </div>
      {shown.length === 0 ? <Empty icon={Library} text="No activity matches." /> : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>
          {shown.map(a => {
            const ar = AREA[a.learningArea];
            return (
              <button key={a.id} style={{ ...libCard, borderTopColor: ar?.color }} onClick={() => setViewing(a)}>
                <span style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%" }}>
                  <span style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>{ar?.emoji} {ar?.label}</span>
                  {!a.builtIn && <Badge variant="yellow">{renderSend ? "Yours" : "Your school"}</Badge>}
                </span>
                <span style={{ fontWeight: 700, color: "var(--yd-charcoal)", fontSize: 14 }}>{a.title}</span>
                <span style={{ fontSize: 12, color: "var(--yd-text-soft)", lineHeight: 1.4 }}>{a.objective}</span>
                <span style={{ fontSize: 11, color: "var(--yd-text-muted)", marginTop: "auto" }}>
                  {a.ageGroups.map(g => AGE[g]?.short).join(" · ")}{a.durationMins ? ` · ${a.durationMins} min` : ""}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <Modal isOpen={!!viewing && !editing} onClose={() => setViewing(null)} size="lg" title={viewing?.title || ""}
        footer={viewing && <div style={{ ...footerRow, width: "100%", justifyContent: "space-between" }}>
          <span style={muted}>{viewing.builtIn ? "Built-in activity" : `Added by ${viewing.createdByName || "staff"}`}</span>
          <div style={{ display: "flex", gap: 8 }}>
            {!viewing.builtIn && renderSend?.({ kind: "activity", id: viewing.id, title: viewing.title })}
            {mayEdit(viewing) && <Button variant="ghost" leftIcon={<Trash2 size={14} />} disabled={busy} onClick={() => del(viewing)}>Remove</Button>}
            {mayEdit(viewing) && <Button variant="outline" leftIcon={<Pencil size={14} />} onClick={() => setEditing({ id: viewing.id, ...copyOf(viewing) })}>Edit</Button>}
            {viewing.builtIn && <Button variant="outline" leftIcon={<Copy size={14} />} onClick={() => setEditing({ ...copyOf(viewing), title: `${viewing.title} (our version)` })}>Copy to your library</Button>}
          </div>
        </div>}>
        {viewing && (
          <div style={{ display: "grid", gap: 12, fontSize: 13, color: "var(--yd-charcoal)" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <Badge variant="info">{AREA[viewing.learningArea]?.emoji} {AREA[viewing.learningArea]?.label}</Badge>
              {viewing.ageGroups.map(g => <Badge key={g}>{AGE[g]?.label}</Badge>)}
              {viewing.durationMins > 0 && <Badge>{viewing.durationMins} min</Badge>}
            </div>
            {viewing.objective && <Section title="Children will">{viewing.objective}</Section>}
            {viewing.materials && <Section title="You need">{viewing.materials}</Section>}
            {viewing.steps && (
              <Section title="How">
                <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
                  {viewing.steps.split("\n").filter(Boolean).map((s, i) => <li key={i}>{s}</li>)}
                </ol>
              </Section>
            )}
          </div>
        )}
      </Modal>

      {editing && (
        <Modal isOpen onClose={() => !busy && setEditing(null)} size="lg" title={editing.id ? "Edit activity" : "Add an activity"}
          footer={<div style={footerRow}>
            <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!editing.title.trim() || !editing.ageGroups.length} onClick={save}>Save</Button>
          </div>}>
          <div style={{ display: "grid", gap: 12 }}>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 220px 100px", gap: 10 }}>
              <Input label="Name *" value={editing.title} maxLength={120} onChange={e => setEditing(x => ({ ...x, title: e.target.value }))} placeholder="e.g. Clay diyas" />
              <Select label="Learning area *" value={editing.learningArea} onChange={e => setEditing(x => ({ ...x, learningArea: e.target.value }))}
                options={AREAS.map(a => ({ value: a.id, label: `${a.emoji} ${a.label}` }))} />
              <Input label="Minutes" type="number" min={0} max={240} value={editing.durationMins} onChange={e => setEditing(x => ({ ...x, durationMins: e.target.value }))} />
            </div>
            <div>
              <div style={{ ...fieldLabel, marginBottom: 8 }}>Age groups *</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {AGE_GROUPS.map(g => (
                  <Chip key={g.id} active={editing.ageGroups.includes(g.id)}
                    onClick={() => setEditing(x => ({ ...x, ageGroups: x.ageGroups.includes(g.id) ? x.ageGroups.filter(y => y !== g.id) : [...x.ageGroups, g.id] }))}>{g.label}</Chip>
                ))}
              </div>
            </div>
            <Input label="Children will…" value={editing.objective} maxLength={500} onChange={e => setEditing(x => ({ ...x, objective: e.target.value }))}
              placeholder="What the children learn or practise" hint={renderSend ? undefined : "Parents see this when the week is shared."} />
            <Input label="You need" value={editing.materials} maxLength={500} onChange={e => setEditing(x => ({ ...x, materials: e.target.value }))} placeholder="Materials to get ready" />
            <label style={{ display: "grid", gap: 6 }}>
              <span style={fieldLabel}>Steps</span>
              <textarea className="yd-input" rows={6} maxLength={3000} value={editing.steps} style={textarea}
                placeholder={"One step per line"} onChange={e => setEditing(x => ({ ...x, steps: e.target.value }))} />
            </label>
          </div>
        </Modal>
      )}
    </>
  );
}

// ── Small pieces ────────────────────────────────────────────────────────────

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div style={{ position: "relative" }}>
      <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--yd-text-muted)" }} />
      <input className="yd-input" style={{ paddingLeft: 30, width: 240 }} aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />
    </div>
  );
}

const lead       = { marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)", lineHeight: 1.5 };
const muted      = { color: "var(--yd-text-muted)", fontSize: 12 };
const smallCaps  = { fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--yd-text-muted)" };
const fieldLabel = { fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)" };
const footerRow  = { display: "flex", gap: 8, justifyContent: "flex-end" };
const errorBox   = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const panel      = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 12, background: "var(--yd-surface)" };
const linkBtn    = { display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--yd-text-soft)", fontSize: 13 };
const textarea   = { resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 };
const toolbar    = { display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" };
const tableWrap  = { border: "1px solid var(--yd-border)", borderRadius: 12, overflow: "auto", background: "var(--yd-surface)" };
const table      = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th         = { textAlign: "left", padding: "10px 12px", fontSize: 12, fontWeight: 600, color: "var(--yd-text-muted)", background: "var(--yd-bg-sunken)" };
const td         = { padding: "8px 12px", color: "var(--yd-charcoal)", verticalAlign: "middle" };
const dayCol     = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 10, background: "var(--yd-bg-sunken)", minHeight: 160 };
const itemCard   = { background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderLeft: "4px solid", borderRadius: 10, padding: "8px 10px", boxShadow: "var(--yd-shadow-xs)" };
const addBtn     = { display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "8px", borderRadius: 10, border: "1.5px dashed var(--yd-border)", background: "transparent", cursor: "pointer", color: "var(--yd-text-soft)", fontSize: 12 };
const pickRow    = { display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", cursor: "pointer", textAlign: "left" };
const libCard    = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, padding: 14, borderRadius: 12, cursor: "pointer", textAlign: "left", minHeight: 140,
  border: "1px solid var(--yd-border)", borderTop: "4px solid", background: "var(--yd-surface)", boxShadow: "var(--yd-shadow-xs)" };
const stickyBar  = { position: "sticky", bottom: 0, display: "flex", alignItems: "center", gap: 8, marginTop: 14, padding: "12px 14px",
  background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12, boxShadow: "var(--yd-shadow-md, 0 4px 16px rgba(0,0,0,.08))" };
const tick = done => ({
  flex: "0 0 auto", width: 20, height: 20, marginTop: 1, borderRadius: 6, cursor: "pointer", display: "grid", placeItems: "center", padding: 0,
  border: `2px solid ${done ? "var(--yd-success)" : "var(--yd-border-strong, #c9c4b8)"}`,
  background: done ? "var(--yd-success)" : "var(--yd-surface)", color: "#fff",
});
