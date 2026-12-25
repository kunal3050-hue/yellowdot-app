/**
 * HomeActivities.jsx — Home activities (module 57), staff page
 * ─────────────────────────────────────────────────────────────────────
 * A class's week: what is ready to send, what families have been sent and how
 * many did it, beside suggestions that follow the week's lesson plan. "All
 * classes" shows the same week across the school.
 *
 * On a phone this renders staffMobile/screens/PhoneHomeActivities.jsx with the
 * same data and actions. Saved on the server (/api/home-activities).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, FileText, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { Badge, Button, Drawer, Modal, PageHeader, PageShell, Tabs, useToast } from "../../components/ui";
import homeActivityService, { homeActivityError } from "../../services/homeActivityService";
import PhoneHomeActivities from "../../staffMobile/screens/PhoneHomeActivities";
import { AGE_GROUPS, AREA, AREAS, addDays, weekLabel } from "../lessonPlans/lessonMeta";
import ActivityForm from "./ActivityForm";
import Answers from "./Answers";
import { useTranslation } from "react-i18next";

const muted = { color: "var(--yd-text-muted)", fontSize: 13 };
const card  = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
const field = { height: 36, padding: "0 10px", borderRadius: 8, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", color: "var(--yd-charcoal)", font: "inherit", fontSize: 13 };
const cell  = { padding: "10px 12px", borderBottom: "1px solid var(--yd-border)", fontSize: 13, textAlign: "left" };

/** The class and week on screen, and everything that can be done to them. */
function useHomeWeek() {
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [week, setWeek] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const classId = params.get("class") || meta?.classes[0]?.id || "";
  const setClassId = id => { setData(null); setParams(p => { p.set("class", id); return p; }, { replace: true }); };

  const load = useCallback(async () => {
    setError("");
    try {
      let id = classId;
      if (!meta) {
        const m = await homeActivityService.meta();
        setMeta(m);
        id = id || m.classes[0]?.id || "";
      }
      if (id) setData(await homeActivityService.week(id, week));
    } catch (e) { setError(homeActivityError(e, t("homeAct.loadFailed"))); }
  }, [classId, week, meta, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const run = async (key, fn, done) => {
    setBusy(key);
    try { const out = await fn(); toast(done(out), "success"); await load(); return true; }
    catch (e) { toast(homeActivityError(e, t("homeAct.saveFailed")), "error"); return false; }
    finally { setBusy(""); }
  };

  return {
    meta, classId, setClassId, week: data?.week || week, setWeek, data, error, busy, load,
    add:    a => run(a.id, () => homeActivityService.create({ classId, week: data.week, libraryId: a.id }), () => t("homeAct.added", { title: a.title })),
    remove: a => {
      if (!window.confirm(t(a.status === "sent" ? "homeAct.removeSentConfirm" : "homeAct.removeConfirm", { title: a.title }))) return;
      run(a.id, () => homeActivityService.remove(a.id), () => t("homeAct.removed"));
    },
    send: () => {
      const count = data.activities.filter(a => a.status === "draft").length;
      if (!window.confirm(t("homeAct.sendConfirm", { count, className: data.className }))) return;
      run("send", () => homeActivityService.send(classId, data.week), r => t("homeAct.sentToast", { count: r.notified }));
    },
    mayRemove: a => !!meta && meta.can.edit && (meta.can.delete || a.createdBy === meta.me),
  };
}

export default function HomeActivities() {
  const isMobile = useIsMobile();
  const h = useHomeWeek();
  return isMobile ? <PhoneHomeActivities {...h} /> : <Desktop h={h} />;
}

// ── Desktop ─────────────────────────────────────────────────────────────────

function Desktop({ h }) {
  const [tab, setTab] = useState("class");
  const [editing, setEditing] = useState(null);     // an activity, or {} for a new one
  const [answersFor, setAnswersFor] = useState(null);
  const [browsing, setBrowsing] = useState(false);
  const { meta, data } = h;

  const header = <PageHeader title="Home Activities" tag="Academics" subtitle="Simple things for families to try at home, following the week's lesson plan" onRefresh={h.load} />;
  if (h.error && !data) {
    return <PageShell header={header}><div role="alert" style={card}>{h.error} <Button size="xs" variant="ghost" onClick={h.load}>Try again</Button></div></PageShell>;
  }
  if (meta && !meta.classes.length) {
    return <PageShell header={header}><div style={card}>Add a class first (Academics → Classes). Home activities are sent to a class.</div></PageShell>;
  }
  const can = meta?.can || {};
  const drafts = (data?.activities || []).filter(a => a.status === "draft");
  const sent   = (data?.activities || []).filter(a => a.status === "sent");

  return (
    <PageShell header={header}>
      <Tabs tabs={[{ id: "class", label: "By class" }, { id: "all", label: "All classes" }]} activeTab={tab} onChange={setTab} />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", margin: "16px 0" }}>
        {tab === "class" && (
          <select style={field} aria-label="Class" value={h.classId} onChange={e => h.setClassId(e.target.value)}>
            {(meta?.classes || []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {h.week && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Button size="sm" icon aria-label="Previous week" onClick={() => h.setWeek(addDays(h.week, -7))}><ChevronLeft size={16} /></Button>
            <b style={{ minWidth: 160, textAlign: "center" }}>{weekLabel(h.week)}</b>
            <Button size="sm" icon aria-label="Next week" onClick={() => h.setWeek(addDays(h.week, 7))}><ChevronRight size={16} /></Button>
            {meta && h.week !== meta.week && <Button size="sm" variant="ghost" onClick={() => h.setWeek(meta.week)}>This week</Button>}
          </div>
        )}
        <div style={{ flex: 1 }} />
        {tab === "class" && can.create && data && <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setEditing({})}>Write your own</Button>}
        {tab === "class" && can.edit && drafts.length > 0 && (
          <Button size="sm" variant="primary" leftIcon={<Send size={14} />} loading={h.busy === "send"} onClick={h.send}>
            Send {drafts.length} to families
          </Button>
        )}
      </div>

      {tab === "all" ? <AllClasses week={h.week} onOpen={id => { h.setClassId(id); setTab("class"); }} /> : !data ? <p style={muted}>Loading…</p> : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(280px, 2fr)", gap: 20, alignItems: "start" }}>
          <section aria-label="This week's home activities" style={{ display: "grid", gap: 10 }}>
            {!data.activities.length && (
              <div style={{ ...card, borderStyle: "dashed", textAlign: "center", padding: 32 }}>
                <b>Nothing for {data.className} this week yet</b>
                <p style={{ ...muted, margin: "6px 0 0" }}>Add a suggestion or write your own. Families see nothing until you send it.</p>
              </div>
            )}
            {drafts.length > 0 && <h2 style={{ fontSize: 14, margin: 0 }}>Not sent yet</h2>}
            {drafts.map(a => <ActivityCard key={a.id} a={a} h={h} can={can} onEdit={() => setEditing(a)} />)}
            {sent.length > 0 && <h2 style={{ fontSize: 14, margin: drafts.length ? "10px 0 0" : 0 }}>With families</h2>}
            {sent.map(a => <ActivityCard key={a.id} a={a} h={h} can={can} onEdit={() => setEditing(a)} onAnswers={() => setAnswersFor(a)} />)}
          </section>

          {can.create && (
            <section aria-label="Suggestions" style={{ ...card, display: "grid", gap: 4 }}>
              <h2 style={{ fontSize: 14, margin: 0 }}>Suggestions</h2>
              <p style={{ ...muted, margin: 0 }}>
                {data.hasPlan ? <>From this week's lesson plan{data.theme ? <>: <b>{data.theme}</b></> : ""}</>
                  : <>No lesson plan for this week, so here is a mix{data.theme ? <> around <b>{data.theme}</b></> : ""}.</>}
              </p>
              {data.suggestions.map(s => <SuggestionRow key={s.id} s={s} busy={h.busy === s.id} onAdd={() => h.add(s)} why={whyText(s.because)} />)}
              <div style={{ marginTop: 8 }}><Button size="sm" variant="ghost" onClick={() => setBrowsing(true)}>Browse all activities</Button></div>
            </section>
          )}
        </div>
      )}

      {editing && (
        <Modal isOpen onClose={() => { setEditing(null); h.load(); }} closeOnBackdrop={false} footer={null} title={editing.id ? "Change activity" : "Write a home activity"}>
          <ActivityForm activity={editing.id ? editing : null} classId={h.classId} week={data.week} maxFiles={meta.maxFiles}
            onCancel={() => { setEditing(null); h.load(); }} onSaved={() => { setEditing(null); h.load(); }} />
        </Modal>
      )}
      {answersFor && (
        <Drawer isOpen onClose={() => { setAnswersFor(null); h.load(); }} title={answersFor.title}>
          <Answers activityId={answersFor.id} canReply={can.edit} />
        </Drawer>
      )}
      {browsing && <Library h={h} onClose={() => setBrowsing(false)} />}
    </PageShell>
  );
}

function whyText(because) {
  if (!because) return "";
  if (because.kind === "activity") return `Follows “${because.text}”`;
  if (because.kind === "theme") return `Fits “${because.text}”`;
  return `Practises ${AREA[because.text]?.label.toLowerCase() || "this week's learning"}`;
}

const facts = a => [AREA[a.learningArea]?.label, a.durationMins ? `${a.durationMins} min` : ""].filter(Boolean).join(" · ");

function ActivityCard({ a, h, can, onEdit, onAnswers }) {
  const total = h.data.childCount;
  return (
    <article style={{ ...card, borderLeft: `4px solid ${AREA[a.learningArea]?.color || "var(--yd-border)"}` }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <span aria-hidden="true" style={{ fontSize: 22 }}>{AREA[a.learningArea]?.emoji || "🏡"}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{a.title}</b>
          <div style={muted}>{facts(a)}</div>
        </div>
        {onAnswers && <Badge variant={a.counts.done ? "success" : "neutral"}>{a.counts.done} of {total} done</Badge>}
        {can.edit && <Button size="xs" icon variant="ghost" aria-label={`Change ${a.title}`} onClick={onEdit}><Pencil size={14} /></Button>}
        {h.mayRemove(a) && <Button size="xs" icon variant="ghost" aria-label={`Remove ${a.title}`} disabled={h.busy === a.id} onClick={() => h.remove(a)}><Trash2 size={14} /></Button>}
      </div>
      {a.materials && <p style={{ ...muted, margin: "8px 0 0" }}><b>Needs:</b> {a.materials}</p>}
      <p style={{ margin: "6px 0 0", fontSize: 14, whiteSpace: "pre-line" }}>{a.steps}</p>
      {(a.files.length > 0 || onAnswers) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          {a.files.map(f => <Button key={f.id} size="xs" leftIcon={<FileText size={12} />} onClick={() => homeActivityService.openFile(a.id, f)}>{f.fileName}</Button>)}
          {onAnswers && <Button size="xs" onClick={onAnswers}>See families{a.counts.photos ? ` · ${a.counts.photos} photo${a.counts.photos === 1 ? "" : "s"}` : ""}</Button>}
        </div>
      )}
    </article>
  );
}

function SuggestionRow({ s, why, busy, onAdd, added }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderTop: "1px solid var(--yd-border)", padding: "10px 0" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <span aria-hidden="true" style={{ fontSize: 20 }}>{AREA[s.learningArea]?.emoji}</span>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: 0, padding: 0, font: "inherit", color: "inherit", cursor: "pointer" }}>
          <b style={{ fontSize: 14 }}>{s.title}</b>
          <span style={{ ...muted, display: "block" }}>{[why, `${s.durationMins} min`].filter(Boolean).join(" · ")}</span>
        </button>
        <Button size="xs" disabled={added} loading={busy} aria-label={`Add ${s.title}`} onClick={onAdd}>{added ? "Added" : "Add"}</Button>
      </div>
      {open && (
        <div style={{ padding: "8px 0 0 32px", fontSize: 13 }}>
          <p style={{ margin: 0 }}><b>Needs:</b> {s.materials}</p>
          <p style={{ margin: "4px 0 0", whiteSpace: "pre-line" }}>{s.steps}</p>
        </div>
      )}
    </div>
  );
}

function Library({ h, onClose }) {
  const [all, setAll] = useState(null);
  const [error, setError] = useState("");
  const [area, setArea] = useState("");
  const [age, setAge] = useState("");
  useEffect(() => { homeActivityService.library().then(setAll).catch(e => setError(homeActivityError(e, "Could not load the activities."))); }, []);
  const shown = useMemo(() => (all || []).filter(a => (!area || a.learningArea === area) && (!age || a.ageGroups.includes(age))), [all, area, age]);
  const added = new Set(h.data.activities.map(a => a.libraryId).filter(Boolean));
  return (
    <Modal isOpen onClose={onClose} title="All home activities" size="wide">
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <select style={field} aria-label="Learning area" value={area} onChange={e => setArea(e.target.value)}>
          <option value="">All learning areas</option>
          {AREAS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
        <select style={field} aria-label="Age group" value={age} onChange={e => setAge(e.target.value)}>
          <option value="">All ages</option>
          {AGE_GROUPS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </div>
      {error ? <p role="alert">{error}</p> : !all ? <p style={muted}>Loading…</p> : !shown.length ? <p style={muted}>No activities match.</p>
        : shown.map(s => <SuggestionRow key={s.id} s={s} why={AREA[s.learningArea]?.label} added={added.has(s.id)} busy={h.busy === s.id} onAdd={() => h.add(s)} />)}
    </Modal>
  );
}

function AllClasses({ week, onOpen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setData(await homeActivityService.overview(week)); }
    catch (e) { setError(homeActivityError(e, "Could not load the classes.")); }
  }, [week]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (error) return <div role="alert" style={card}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  if (!data) return <p style={muted}>Loading…</p>;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", background: "var(--yd-surface)", borderRadius: 12 }}>
      <thead><tr>{["Class", "Sent", "Not sent yet", "Families who did at least one", ""].map(c => <th key={c} style={{ ...cell, color: "var(--yd-text-muted)", fontSize: 12 }}>{c}</th>)}</tr></thead>
      <tbody>
        {data.classes.map(c => (
          <tr key={c.classId}>
            <td style={{ ...cell, fontWeight: 600 }}>{c.className}</td>
            <td style={cell}>{c.sent || "—"}</td>
            <td style={cell}>{c.drafts || "—"}</td>
            <td style={cell}>{c.sent ? `${c.families} of ${c.children}` : "—"}</td>
            <td style={{ ...cell, textAlign: "right" }}><Button size="xs" onClick={() => onOpen(c.classId)}>Open</Button></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
