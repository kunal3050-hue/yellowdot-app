/**
 * Timetable.jsx — Timetable
 * ─────────────────────────────────────────────────────────────────────
 * Each class has a repeating Monday–Saturday schedule of time slots, and a
 * date can be changed for one class or the whole school (a holiday, a
 * sports day). Slots with a learning area show that day's Lesson Plan
 * activities in the same area.
 *
 * Tabs: Week (as it will run) · Weekly timetable (edit) · Day changes.
 * Owners, admins and centre admins edit on a computer; teachers read.
 *
 * Saved on the server (/api/timetable). On a phone this page renders
 * staffMobile/screens/PhoneTimetable.jsx: a day's schedule, read-only.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ClipboardCopy, Clock, Copy, Pencil } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Select, useToast } from "../../components/ui";
import timetableService, { timetableError } from "../../services/timetableService";
import PhoneTimetable from "../../staffMobile/screens/PhoneTimetable";
import WeekView from "./WeekView";
import DayChanges from "./DayChanges";
import SlotListEditor from "./SlotListEditor";
import { DAYS, addDays, copySlots, fmtWhen, overlapping, toMins, weekLabel, weekStart, localToday } from "./timetableMeta";

export default function Timetable() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();

  const [meta, setMeta]         = useState(null);
  const [metaError, setMetaError] = useState("");
  const [tab, setTab]           = useState("week");
  // Classes → "Make one" opens here with ?class=<classId>.
  const [classId, setClassId]   = useState(() => new URLSearchParams(window.location.search).get("class") || "");
  const [week, setWeek]         = useState(() => weekStart(localToday()));
  const [data, setData]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [draft, setDraft]       = useState(null);     // the weekly template being edited
  const [savedDays, setSavedDays] = useState("");     // the template as last loaded or saved (JSON)
  const [saving, setSaving]     = useState(false);

  const classes = useMemo(() => meta?.classes || [], [meta]);
  const canEdit = !!meta?.can?.edit;
  const today = data?.today || localToday();

  const loadMeta = useCallback(async () => {
    setMetaError("");
    try {
      const m = await timetableService.meta();
      setMeta(m);
      setClassId(id => (id && m.classes.some(c => c.id === id) ? id : m.classes[0]?.id || ""));
    } catch (e) { setMetaError(timetableError(e, "Could not open the timetable.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadMeta(); }, [loadMeta]);

  const loadWeek = useCallback(async () => {
    if (!classId) { setLoading(false); return; }
    setLoading(true); setError("");
    try { setData(await timetableService.week(classId, week)); }
    catch (e) { setError(timetableError(e, "Could not load the timetable.")); }
    finally { setLoading(false); }
  }, [classId, week]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { loadWeek(); }, [loadWeek]);

  const dirty = !!draft && JSON.stringify(draft) !== savedDays;
  const leaveDraft = () => !dirty || window.confirm("Leave without saving the timetable?");
  const pickClass = id => { if (!leaveDraft()) return; setDraft(null); setClassId(id); };
  const pickTab = t => { if (!leaveDraft()) return; setDraft(null); setTab(t); };

  const startEditing = async () => {
    try { const t = await timetableService.template(classId); setDraft(t.days); setSavedDays(JSON.stringify(t.days)); }
    catch (e) { toast(timetableError(e), "error"); }
  };

  const save = async () => {
    setSaving(true);
    try {
      const t = await timetableService.saveTemplate(classId, draft);
      setDraft(t.days);
      setSavedDays(JSON.stringify(t.days));
      toast("Timetable saved.", "success");
      loadWeek();
    } catch (e) { toast(timetableError(e), "error"); }
    finally { setSaving(false); }
  };

  // ── Phone ──────────────────────────────────────────────────────────────────
  if (isMobile) {
    return (
      <PhoneTimetable
        classes={classes} classId={classId} onClass={setClassId}
        data={data} onWeek={setWeek} canEdit={canEdit}
        loading={loading || !meta} error={metaError || error} onRetry={meta ? loadWeek : loadMeta}
      />
    );
  }

  const header = (
    <PageHeader title="Timetable" tag="Academics" subtitle="Each class's daily schedule, for teachers and parents" onRefresh={loadWeek} />
  );
  if (metaError) {
    return <PageShell header={header}><div style={errorBox}>{metaError} <Button size="xs" variant="ghost" onClick={loadMeta}>Try again</Button></div></PageShell>;
  }

  const todayRow = data?.days.find(d => d.date === today);
  const weekSlots = data ? data.days.reduce((n, d) => n + d.slots.length, 0) : 0;
  const changed = data ? data.days.filter(d => d.change).length : 0;

  return (
    <PageShell
      header={header}
      kpis={tab === "week" && (
        <KpiRow maxWidth={760}>
          <KpiCard label="Slots today" value={todayRow ? (todayRow.closed ? "Closed" : todayRow.slots.length) : "—"} loading={loading} />
          <KpiCard label="Slots this week" value={weekSlots} loading={loading} />
          <KpiCard label="Day changes this week" value={changed} loading={loading} />
        </KpiRow>
      )}
    >
      <div style={{ marginBottom: 16 }}>
        <Tabs
          tabs={[
            { id: "week", label: "Week" },
            ...(canEdit ? [{ id: "edit", label: "Weekly timetable" }] : []),
            { id: "changes", label: "Day changes" },
          ]}
          activeTab={tab} onChange={pickTab}
        />
      </div>

      {meta && classes.length === 0 ? (
        <div style={empty}><Clock size={28} style={{ opacity: 0.6, marginBottom: 8 }} /><p style={{ margin: 0 }}>No classes are set up yet. Add classes under Academics first.</p></div>
      ) : tab === "changes" ? (
        meta && <DayChanges meta={meta} today={today} toast={toast} onChanged={loadWeek} />
      ) : (
        <>
          <div style={toolbar}>
            <div style={{ width: 210 }}>
              <Select aria-label="Class" value={classId} options={classes.map(c => ({ value: c.id, label: c.name + (meta?.myClassIds?.includes(c.id) ? " (yours)" : "") }))}
                onChange={e => pickClass(e.target.value)} />
            </div>
            {tab === "week" && (
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <Button size="sm" variant="ghost" onClick={() => setWeek(w => addDays(w, -7))} aria-label="Previous week"><ChevronLeft size={16} /></Button>
                <span style={{ minWidth: 150, textAlign: "center", fontWeight: 700, fontSize: 14, color: "var(--yd-charcoal)" }}>{weekLabel(week)}</span>
                <Button size="sm" variant="ghost" onClick={() => setWeek(w => addDays(w, 7))} aria-label="Next week"><ChevronRight size={16} /></Button>
                {week !== weekStart(today) && <Button size="sm" variant="ghost" onClick={() => setWeek(weekStart(today))}>This week</Button>}
              </div>
            )}
            <div style={{ flex: 1 }} />
            {tab === "week" && canEdit && (
              <Button size="sm" variant="primary" leftIcon={<Pencil size={14} />} onClick={() => setTab("edit")}>
                Edit weekly timetable
              </Button>
            )}
          </div>

          {tab === "week" && (
            error ? <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={loadWeek}>Try again</Button></div>
            : loading || !data ? <p style={muted}>Loading…</p>
            : (
              <>
                {!data.hasTemplate && (
                  <div style={notice}>
                    {data.className} has no weekly timetable yet.
                    {canEdit ? " Use Edit weekly timetable to add one." : " An admin can add one on a computer."}
                  </div>
                )}
                <WeekView data={data} today={today} />
                <p style={{ ...muted, marginTop: 14 }}>
                  {data.lessonPlan ? "Lesson plan activities are shown under the slots of the same learning area." : "No lesson plan for this class this week."}
                  {data.updatedByName ? ` · Timetable last changed by ${data.updatedByName} ${fmtWhen(data.updatedAt)}` : ""}
                </p>
              </>
            )
          )}

          {tab === "edit" && canEdit && (
            <TemplateEditor key={classId} classId={classId} classes={classes} meta={meta} draft={draft} setDraft={setDraft} dirty={dirty}
              onStart={startEditing} saving={saving} onSave={save} toast={toast} />
          )}
        </>
      )}
    </PageShell>
  );
}

function TemplateEditor({ classId, classes, meta, draft, setDraft, dirty, onStart, saving, onSave, toast }) {
  const [copyFrom, setCopyFrom] = useState("");

  // Opens the class's template once (the editor is keyed by class).
  useEffect(() => { if (!draft) onStart(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!draft) return <p style={muted}>Loading…</p>;

  const total = DAYS.reduce((n, d) => n + draft[d.id].length, 0);
  const hasProblems = DAYS.some(d => overlapping(draft[d.id]).size > 0
    || draft[d.id].some(s => !s.title.trim() || Number.isNaN(toMins(s.start)) || Number.isNaN(toMins(s.end)) || toMins(s.end) <= toMins(s.start)));

  const mondayToWeekdays = () => {
    if (total > draft.mon.length && !window.confirm("Replace Tuesday to Friday with Monday's slots?")) return;
    setDraft(d => ({ ...d, tue: copySlots(d.mon), wed: copySlots(d.mon), thu: copySlots(d.mon), fri: copySlots(d.mon) }));
  };
  const copyClass = async () => {
    if (!copyFrom) return;
    if (total && !window.confirm("Replace this whole week with the other class's timetable?")) return;
    try {
      const t = await timetableService.template(copyFrom);
      setDraft(Object.fromEntries(DAYS.map(d => [d.id, copySlots(t.days[d.id])])));
      setCopyFrom("");
    } catch (e) { toast(timetableError(e), "error"); }
  };

  return (
    <>
      <div style={{ ...toolbar, marginTop: -4 }}>
        <Button size="sm" variant="outline" leftIcon={<Copy size={14} />} disabled={!draft.mon.length} onClick={mondayToWeekdays}>
          Copy Monday to Tue–Fri
        </Button>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <div style={{ width: 190 }}>
            <Select aria-label="Copy from class" value={copyFrom} placeholder="Copy from another class…"
              options={classes.filter(c => c.id !== classId).map(c => ({ value: c.id, label: c.name }))}
              onChange={e => setCopyFrom(e.target.value)} />
          </div>
          <Button size="sm" variant="ghost" leftIcon={<ClipboardCopy size={14} />} disabled={!copyFrom} onClick={copyClass}>Copy</Button>
        </div>
      </div>

      <div style={{ display: "grid", gap: 12 }}>
        {DAYS.map(d => (
          <section key={d.id} style={panel}>
            <header style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
              <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>{d.label}</strong>
              <span style={muted}>{draft[d.id].length} {draft[d.id].length === 1 ? "slot" : "slots"}</span>
            </header>
            <SlotListEditor slots={draft[d.id]} max={meta.maxSlotsPerDay} onChange={list => setDraft(x => ({ ...x, [d.id]: list }))} />
          </section>
        ))}
      </div>

      <div style={stickyBar}>
        <span style={muted}>{total} slots · {dirty ? "unsaved changes" : "all changes saved"}</span>
        <div style={{ flex: 1 }} />
        <Button variant="ghost" disabled={saving || !dirty} onClick={() => { if (window.confirm("Discard your changes?")) onStart(); }}>Discard changes</Button>
        <Button variant="primary" leftIcon={<Check size={14} />} loading={saving} disabled={hasProblems || !dirty} onClick={onSave}>Save timetable</Button>
      </div>
    </>
  );
}

const muted     = { color: "var(--yd-text-muted)", fontSize: 12 };
const toolbar   = { display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" };
const errorBox  = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const notice    = { background: "var(--yd-yellow-50, #FFF9E6)", border: "1px solid var(--yd-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, color: "var(--yd-charcoal)" };
const empty     = { textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
const panel     = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 12, background: "var(--yd-surface)" };
const stickyBar = { position: "sticky", bottom: 0, display: "flex", alignItems: "center", gap: 8, marginTop: 14, padding: "12px 14px",
  background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12, boxShadow: "var(--yd-shadow-md, 0 4px 16px rgba(0,0,0,.08))" };
