/**
 * VaccinationGrowth.jsx — Vaccination & growth (roadmap module 51)
 * ─────────────────────────────────────────────────────────────────────
 * One list of children. The counts at the top are the lists: To verify,
 * Overdue, Due now, Card not entered, Growth flags, All children. Each row
 * says one thing (the most pressing) and has one button: Verify, Record,
 * Enter card or Open.
 *
 * A child with nothing on record shows "Card not entered", never "43
 * overdue": a school starting out has its cards on paper. Enter card ticks a
 * whole card at once; Ask parents pushes their parents to add it on the phone.
 *
 * Measure a class and Schedule open as their own views (?tab=measure,
 * ?tab=schedule). On a phone this renders staffMobile/screens/PhoneGrowth.jsx.
 * Saved on the server (/api/vaccination).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, X, ArrowLeft } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageHeader, Button, Badge, Drawer, useToast } from "../../components/ui";
import ChildFace from "../../components/ui/ChildFace";
import vaccinationService, { vaccinationError } from "../../services/vaccinationService";
import PhoneGrowth from "../../staffMobile/screens/PhoneGrowth";
import { avatarGradient, initials } from "../gateRegister/helpers";
import ChildHealthDrawer from "./ChildHealthDrawer";
import ScheduleTab from "./ScheduleTab";
import CardEntry from "./CardEntry";
import { FLAG_LABEL, agoText, childState, fmtAge, fmtDate, statusLine, muted, errorBox, empty, field, th, td } from "./vaccinationMeta";
import "../gateRegister/desktopRegister.css";
import "./vaccination.css";

const VIEWS = [
  { id: "verify",  label: "To verify",        test: k => k.toVerify?.length > 0 },
  { id: "overdue", label: "Overdue",          test: k => k.overdue.length > 0, tone: "late" },
  { id: "due",     label: "Due now",          test: k => k.dueNow.length > 0 },
  { id: "nocard",  label: "Card not entered", test: k => !k.cardEntered },
  { id: "flag",    label: "Growth flags",     test: k => !!k.lastGrowth?.flag },
  { id: "all",     label: "All children",     test: () => true },
];
const ORDER = { verify: 0, overdue: 1, due: 2, nodob: 3, nocard: 4, ok: 5 };

export default function VaccinationGrowth() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "";
  const view = VIEWS.some(v => v.id === params.get("view")) ? params.get("view") : "all";
  const setParam = (k, v) => setParams(p => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });

  const [meta, setMeta] = useState(null);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");
  const [cardFor, setCardFor] = useState(null);     // a child row: Enter card panel
  const [classId, setClassId] = useState("");
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [m, o] = await Promise.all([vaccinationService.meta(), vaccinationService.overview()]);
      setMeta(m); setOverview(o);
    } catch (e) { setError(vaccinationError(e, "Could not open Vaccination & growth.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const kids = useMemo(() => overview?.children || [], [overview]);
  const today = overview?.today || meta?.today || "";
  const can = meta?.can || {};
  const className = meta?.classes?.find(c => c.id === classId)?.name || "";
  const inClass = useMemo(() => kids.filter(k => !classId || k.classId === classId || (!k.classId && k.className === className)), [kids, classId, className]);
  const countOf = useMemo(() => Object.fromEntries(VIEWS.map(v => [v.id, inClass.filter(v.test).length])), [inClass]);
  const noCard = useMemo(() => inClass.filter(k => !k.cardEntered), [inClass]);
  const rows = useMemo(() => {
    const t = VIEWS.find(v => v.id === view).test;
    const needle = q.trim().toLowerCase();
    return inClass.filter(t).filter(k => !needle || k.studentName.toLowerCase().includes(needle))
      .sort((a, b) => ORDER[childState(a)] - ORDER[childState(b)] || a.studentName.localeCompare(b.studentName));
  }, [inClass, view, q]);

  if (isMobile) return <PhoneGrowth meta={meta} overview={overview} error={error} onRetry={load} onChanged={load} />;

  const askParents = async () => {
    if (!window.confirm(`Send a notification to the parents of ${noCard.length} ${noCard.length === 1 ? "child" : "children"} asking them to add the vaccination card on their phone?`)) return;
    setAsking(true);
    try {
      const r = await vaccinationService.askParents(noCard.map(k => k.studentId));
      toast(r.sent ? `Asked ${r.sent} ${r.sent === 1 ? "parent" : "parents"}${r.already ? ` · ${r.already} already asked today` : ""}` : "These parents were already asked today", r.sent ? "success" : "info");
    } catch (e) { toast(vaccinationError(e), "error"); }
    finally { setAsking(false); }
  };

  const saveCard = async (doses, skipped) => {
    const child = cardFor;
    try {
      const r = await vaccinationService.saveCard(child.studentId, doses, skipped);
      toast(`${child.studentName}: ${r.saved} ${r.saved === 1 ? "dose" : "doses"} saved${can.approve ? "" : " · waiting to be verified"}`, "success");
      setCardFor(null);
      load();
    } catch (e) { toast(vaccinationError(e), "error"); throw e; }
  };

  const sub = tab === "measure" ? "Measure a class" : tab === "schedule" ? "Schedule" : "";
  const header = (
    <PageHeader
      title={sub ? `Vaccination & growth · ${sub}` : "Vaccination & growth"}
      subtitle="Vaccines by the IAP schedule, and height and weight against WHO standards"
      actions={!sub && (
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" className="vg-btn" onClick={() => setParam("tab", "schedule")}>Schedule</button>
          {can.mark && <button type="button" className="vg-btn vg-btn--y" onClick={() => setParam("tab", "measure")}>Measure a class</button>}
        </div>
      )}
    />
  );

  if (error && !meta) {
    return <div className="vg">{header}<div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div></div>;
  }

  if (sub) {
    return (
      <div className="vg">
        {header}
        <button type="button" className="vg-btn vg-back" onClick={() => setParam("tab", "")}><ArrowLeft size={15} style={{ verticalAlign: -2, marginRight: 6 }} />Back to children</button>
        {tab === "measure" && <MeasureTab meta={meta} can={can} toast={toast} onChanged={load} />}
        {tab === "schedule" && <ScheduleTab can={can} toast={toast} onChanged={load} />}
      </div>
    );
  }

  const title = VIEWS.find(v => v.id === view).label;
  return (
    <div className="vg">
      {header}

      <div className="vg-views" role="group" aria-label="Show children">
        {VIEWS.map(v => (
          <button key={v.id} type="button" aria-pressed={view === v.id}
            className={`vg-view${v.tone ? ` vg-view--${v.tone}` : ""}${countOf[v.id] ? " vg-view--some" : ""}`}
            onClick={() => setParam("view", v.id === "all" ? "" : v.id)}>
            <b>{overview ? countOf[v.id] : "–"}</b>{v.label}
          </button>
        ))}
      </div>

      {overview && noCard.length > 0 && (view === "all" || view === "nocard") && (
        <div className="vg-hint">
          <span style={{ fontSize: 22 }} aria-hidden="true">📋</span>
          <div>
            <b>{noCard.length} {noCard.length === 1 ? "child has" : "children have"} no vaccination card entered yet</b>
            <span>They are not counted as overdue until their card is entered. Enter it from the card, or ask parents to add it on their phone.</span>
          </div>
          {can.approve && <button type="button" className="vg-btn" disabled={asking} onClick={askParents}>{asking ? "Sending…" : `Ask parents (${noCard.length})`}</button>}
        </div>
      )}

      <section className="vg-card">
        <div className="vg-tools">
          <h2>{title} <span>· {overview ? rows.length : "–"}</span></h2>
          <div className="gd-search">
            <Search size={16} aria-hidden="true" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search children" aria-label="Search children" />
            {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search"><X size={14} /></button>}
          </div>
          {(meta?.classes?.length || 0) > 1 && (
            <select value={classId} onChange={e => setClassId(e.target.value)} aria-label="Class">
              <option value="">All classes</option>
              {meta.classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </div>
        {!overview ? <div aria-busy="true">{[0, 1, 2, 3].map(i => <div key={i} className="vg-ghost" />)}</div>
          : !rows.length ? <EmptyView view={view} searching={!!q.trim()} />
          : (
            <ul className="vg-rows">
              {rows.map(k => <ChildRow key={k.studentId} k={k} today={today} can={can} onOpen={() => setOpenId(k.studentId)} onCard={() => setCardFor(k)} />)}
            </ul>
          )}
      </section>

      {openId && <ChildHealthDrawer studentId={openId} can={can} toast={toast} onClose={() => setOpenId("")} onChanged={load} />}
      {cardFor && <CardPanel child={cardFor} today={today} can={can} onClose={() => setCardFor(null)} onSave={saveCard} />}
    </div>
  );
}

function Face({ name }) {
  return <span className="gd-ava" style={{ background: avatarGradient(name) }} aria-hidden="true"><ChildFace>{initials(name)}</ChildFace></span>;
}

function ChildRow({ k, today, can, onOpen, onCard }) {
  const st = statusLine(k, today);
  const state = childState(k);
  const g = k.lastGrowth;
  const action =
    state === "verify" && can.approve ? { label: "Verify", yellow: true, go: onOpen }
    : (state === "overdue" || state === "due") && can.mark ? { label: "Record", go: onOpen }
    : state === "nocard" && can.mark ? { label: "Enter card", yellow: true, go: onCard }
    : { label: "Open", go: onOpen };
  return (
    <li className="vg-row" onClick={onOpen}>
      <div className="vg-who">
        <Face name={k.studentName} />
        <div style={{ minWidth: 0 }}><b>{k.studentName}</b><small>{[k.className, k.dob ? fmtAge(k.dob, today) : ""].filter(Boolean).join(" · ") || "—"}</small></div>
      </div>
      <div className="vg-st"><b className={st.tone ? `vg-${st.tone}` : ""}>{st.text}</b>{st.sub && <small>{st.sub}</small>}</div>
      <div className="vg-gw">
        {g ? (
          <>
            <b>{[g.heightCm != null ? `${g.heightCm} cm` : "", g.weightKg != null ? `${g.weightKg} kg` : ""].filter(Boolean).join(" · ")}</b>
            <small className={g.flag ? "vg-late" : ""} style={g.flag ? { fontWeight: 650 } : undefined}>{g.flag ? FLAG_LABEL[g.flag] : agoText(g.date, today)}</small>
          </>
        ) : <b className="vg-none">Not measured</b>}
      </div>
      <button type="button" className={`vg-btn${action.yellow ? " vg-btn--y" : ""}`}
        onClick={e => { e.stopPropagation(); action.go(); }} aria-label={`${action.label}: ${k.studentName}`}>{action.label}</button>
    </li>
  );
}

const EMPTY = {
  verify:  ["Nothing to verify", "Doses parents add on their phone appear here for you to check."],
  overdue: ["Nobody is overdue", "Children whose card is entered and who have missed a dose appear here."],
  due:     ["Nothing due now", "Doses due in the coming week, or in the last four, appear here."],
  nocard:  ["Every card is entered", "Children with nothing recorded yet appear here."],
  flag:    ["No growth flags", "Children whose weight-for-age is outside the WHO 3rd–97th percentile appear here."],
  all:     ["No children", "Active children of the school appear here."],
};

function EmptyView({ view, searching }) {
  const [b, s] = searching ? ["No children match", "Try another name, or clear the search."] : EMPTY[view];
  return <div className="vg-empty"><b>{b}</b><span>{s}</span></div>;
}

/** Enter a whole card, from the child's due doses with nothing recorded. */
function CardPanel({ child, today, can, onClose, onSave }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    vaccinationService.child(child.studentId)
      .then(d => { if (live) setData(d); })
      .catch(e => { if (live) setError(vaccinationError(e, "Could not load this child.")); });
    return () => { live = false; };
  }, [child.studentId]);
  const first = child.studentName.split(" ")[0];
  const save = async (doses, skipped) => {
    setSaving(true);
    try { await onSave(doses, skipped); } catch { /* the toast says why */ } finally { setSaving(false); }
  };
  return (
    <Drawer isOpen onClose={onClose} width={560} title={`Enter ${first}'s vaccination card`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%" }}>
        <div style={{ ...muted, fontSize: 13 }}>{child.className || "No class"}{child.dob ? ` · born ${fmtDate(child.dob)}` : ""}</div>
        {error ? <div style={errorBox}>{error}</div>
          : !data ? <p style={muted}>Loading…</p>
          : <CardEntry vaccines={data.vaccines} dob={data.child.dob} today={today} saving={saving} onSave={save} onCancel={onClose}
              footNote={can.approve ? "saved as verified" : "waits to be verified"} />}
      </div>
    </Drawer>
  );
}

// ── Measure ─────────────────────────────────────────────────────────────────

function MeasureTab({ meta, can, toast, onChanged }) {
  const classes = meta?.classes || [];
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(meta?.today || "");
  const [sheet, setSheet] = useState(null);
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const cid = classId || classes[0]?.id || "";
  const day = date || meta?.today || "";

  const load = useCallback(async () => {
    if (!cid || !day) return;
    setError(""); setSheet(null);
    try {
      const s = await vaccinationService.sheet(cid, day);
      setSheet(s);
      setValues(Object.fromEntries(s.rows.map(r => [r.studentId, {
        heightCm: r.current?.heightCm ?? "", weightKg: r.current?.weightKg ?? "",
      }])));
    } catch (e) { setError(vaccinationError(e, "Could not load the class.")); }
  }, [cid, day]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const set = (id, k, v) => setValues(prev => ({ ...prev, [id]: { ...prev[id], [k]: v } }));
  const changed = (sheet?.rows || []).filter(r => {
    const v = values[r.studentId] || {};
    return String(v.heightCm ?? "") !== String(r.current?.heightCm ?? "") || String(v.weightKg ?? "") !== String(r.current?.weightKg ?? "");
  });

  const save = async () => {
    setSaving(true);
    try {
      const saved = await vaccinationService.saveGrowth(day, changed.map(r => ({ studentId: r.studentId, ...values[r.studentId] })));
      const flagged = saved.filter(s => s.flag).length;
      toast(`Saved ${saved.length} ${saved.length === 1 ? "child" : "children"}${flagged ? ` · ${flagged} growth flag${flagged === 1 ? "" : "s"}` : ""}`, flagged ? "warn" : "success");
      await load(); onChanged();
    } catch (e) { toast(vaccinationError(e), "error"); }
    finally { setSaving(false); }
  };

  if (!meta) return <p style={muted}>Loading…</p>;
  if (!classes.length) return <div style={empty}>No classes yet. Add classes under Classes & batches first.</div>;
  return (
    <>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
        <select style={field} value={cid} onChange={e => setClassId(e.target.value)} aria-label="Class">
          {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" style={field} value={day} max={meta.today} onChange={e => setDate(e.target.value)} aria-label="Date measured" />
        <span style={muted}>Height in cm, weight in kg. Entering the same date again corrects it.</span>
        <div style={{ flex: 1 }} />
        {can.mark && <Button variant="primary" size="sm" disabled={saving || !changed.length} onClick={save}>{saving ? "Saving…" : `Save ${changed.length || ""}`.trim()}</Button>}
      </div>
      {error && <div style={errorBox}>{error}</div>}
      {!sheet ? <p style={muted}>Loading…</p> : !sheet.rows.length ? <div style={empty}>No children in this class.</div> : (
        <table style={{ width: "100%", borderCollapse: "collapse", background: "var(--yd-surface)" }}>
          <thead><tr>
            <th style={th}>Child</th><th style={th}>Last time</th><th style={th}>Height (cm)</th><th style={th}>Weight (kg)</th><th style={th}>Result</th>
          </tr></thead>
          <tbody>
            {sheet.rows.map(r => {
              const v = values[r.studentId] || {};
              return (
                <tr key={r.studentId}>
                  <td style={{ ...td, fontWeight: 600 }}>{r.studentName}{(!r.dob || !r.sex) && <div style={muted}>{!r.dob ? "No date of birth" : "No gender"} — no WHO comparison</div>}</td>
                  <td style={td}>{r.previous ? <>{r.previous.heightCm ?? "—"} cm / {r.previous.weightKg ?? "—"} kg<div style={muted}>{fmtDate(r.previous.date)}</div></> : <span style={muted}>—</span>}</td>
                  <td style={td}><input type="number" inputMode="decimal" step="0.1" min={meta.ranges.height[0]} max={meta.ranges.height[1]} style={{ ...field, width: 90 }}
                    disabled={!can.mark} value={v.heightCm} onChange={e => set(r.studentId, "heightCm", e.target.value)} aria-label={`${r.studentName} height`} /></td>
                  <td style={td}><input type="number" inputMode="decimal" step="0.1" min={meta.ranges.weight[0]} max={meta.ranges.weight[1]} style={{ ...field, width: 90 }}
                    disabled={!can.mark} value={v.weightKg} onChange={e => set(r.studentId, "weightKg", e.target.value)} aria-label={`${r.studentName} weight`} /></td>
                  <td style={td}>
                    {r.current ? (
                      <span>
                        {r.current.bmi != null && <span style={muted}>BMI {r.current.bmi} </span>}
                        {r.current.weightPercentile != null && <span style={muted}>· weight {r.current.weightPercentile} %ile </span>}
                        {r.current.flag && <Badge variant="danger">{FLAG_LABEL[r.current.flag]}</Badge>}
                      </span>
                    ) : <span style={muted}>—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

