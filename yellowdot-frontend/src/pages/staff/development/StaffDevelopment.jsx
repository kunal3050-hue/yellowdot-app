/**
 * StaffDevelopment.jsx — Training & Reviews › Everyone
 *
 * One row per person: required training, last review and goals, with the next
 * thing to do (docs/staff-menu-merge). Opened at /staff/training/manage or
 * /staff/performance; the server sends only the halves the caller manages.
 */
import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import staffService from "../../../services/staffService";
import trainingService from "../../../services/trainingService";
import SectionHead from "../../../components/SectionHead";
import useCanRoute from "../../../hooks/useCanRoute";
import { ROUTES } from "../../../config/permissions";
import { useToast } from "../../../components/ui";
import RecordForm from "../../staffTraining/RecordForm";
import { DropMenu, MoreMenu, Views } from "../overview/ListParts";
import { Face, errorText, fullDate, plural, shortDate } from "../overview/overviewFormat";
import "../overview/staffOverview.css";

/** /staff/performance: managers see everyone, everyone else their own reviews. */
export function PerformanceHome() {
  const manager = useCanRoute(ROUTES.STAFF_PERFORMANCE_MANAGE);
  return manager ? <StaffDevelopment /> : <Navigate to="/staff/performance/reviews" replace />;
}

const lacks = t => t.state === "missing" || t.state === "expired";
const WORST = ["expired", "missing", "expiring", "waiting"];
/** What to show first: the training that needs the most, or undefined when all are done. */
const worstOf = list => WORST.map(s => list.find(t => t.state === s)).find(Boolean);

function TrainingCell({ list }) {
  if (!list.length) return <span className="so-soft">None needed</span>;
  const worst = worstOf(list);
  if (!worst) return <span className="so-pill so-pill--ok">All done</span>;
  const more = list.filter(t => t.state !== "valid").length - 1;
  const text = { expired: "expired", missing: "missing", waiting: "to be checked", expiring: `ends ${shortDate(worst.expiresOn)}` }[worst.state];
  return (
    <>
      <span className={`so-pill so-pill--wrap ${lacks(worst) ? "so-pill--warn" : "so-pill--blue"}`}>{worst.name} {text}</span>
      {more > 0 && <span className="so-soft">and {more} more</span>}
    </>
  );
}

function ReviewCell({ review }) {
  if (review.state === "draft") return <span className="so-pill so-pill--warn">Not finished</span>;
  if (review.state === "none") return <span className={`so-pill ${review.due ? "so-pill--warn" : "so-pill--grey"}`}>{review.due ? "Due, none yet" : "None yet"}</span>;
  return (
    <>
      <span className={`so-pill ${review.due ? "so-pill--warn" : "so-pill--ok"}`}>{review.due ? "Due again" : "Done"}</span>
      <span className="so-soft">{fullDate(review.on)}</span>
    </>
  );
}

function goalsText({ total, done, overdue }) {
  if (!total) return "None set";
  return overdue ? `${overdue} overdue` : `${done} of ${total} done`;
}

export default function StaffDevelopment() {
  const navigate = useNavigate();
  const { show: toast } = useToast();
  const [data, setData]     = useState(null);
  const [tools, setTools]   = useState(null);     // training's options and what may be added
  const [error, setError]   = useState("");
  const [view, setView]     = useState("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(null);     // { staffId, trainingId } for a new record

  const load = useCallback(async () => {
    try {
      const d = await staffService.development();
      setData(d); setError("");
      if (d.can.training) {
        const [meta, options, trainings] = await Promise.all([trainingService.meta(), trainingService.options(), trainingService.trainings()]);
        setTools({ canAdd: meta.can.create, options, trainings });
      }
    } catch (e) { setError(errorText(e, "Could not load training and reviews.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const people = data?.people || [];
  const can = data?.can || {};
  const views = [
    { id: "all", label: "All staff", list: people, empty: "No employees yet." },
    ...(can.training ? [
      { id: "missing", label: "Training missing", list: people.filter(p => p.training.some(lacks)), warn: true, empty: "Nobody is missing training." },
      { id: "expiring", label: "Expiring soon", list: people.filter(p => p.training.some(t => t.state === "expiring")), empty: "Nothing expires soon." },
    ] : []),
    ...(can.reviews ? [
      { id: "reviews", label: "Reviews due", list: people.filter(p => p.review.due), empty: "Every review is up to date." },
      { id: "goals", label: "Goals overdue", list: people.filter(p => p.goals.overdue), empty: "No goals are overdue." },
    ] : []),
  ];
  const current = views.find(v => v.id === view) || views[0];
  const q = search.trim().toLowerCase();
  const rows = current.list.filter(p => !q || `${p.name} ${p.roleName}`.toLowerCase().includes(q));

  const book = (staffId = "", trainingId = "") => navigate(`/staff/training?${new URLSearchParams({ tab: "sessions", book: trainingId || "1", ...(staffId && { staffId }) })}`);
  const perf = (page, params) => navigate(`/staff/performance/${page}?${new URLSearchParams(params)}`);

  /** The next thing to do for someone's training, or null. */
  const nextStep = p => {
    const worst = can.training && worstOf(p.training);
    if (!worst) return null;
    if (worst.state === "waiting" || worst.waiting) return { label: "Check", go: () => navigate("/staff/training?tab=records") };
    if (!tools?.canAdd) return null;
    if (worst.state === "expiring") return { label: "Book session", go: () => book(p.staffId, worst.trainingId) };
    return { label: "Add record", go: () => setAdding({ staffId: p.staffId, trainingId: worst.trainingId }) };
  };
  const menuFor = p => [
    ...(tools?.canAdd ? [["Add training record", () => setAdding({ staffId: p.staffId, trainingId: "" })], ["Book a session", () => book(p.staffId)]] : []),
    ...(can.reviews ? [
      ["Write a review", () => perf("reviews", { staffId: p.staffId, new: 1 })],
      ["Their reviews", () => perf("reviews", { staffId: p.staffId })],
      ["Set a goal", () => perf("goals", { staffId: p.staffId, new: 1 })],
      ["Their goals", () => perf("goals", { staffId: p.staffId })],
      ["Timeline & AI summary", () => perf("timeline", { staffId: p.staffId })],
    ] : []),
  ];
  const add = [
    ...(tools?.canAdd ? [{ label: "Training record", go: () => setAdding({}) }, { label: "Training session", go: () => book() }] : []),
    ...(can.reviews ? [
      { label: "Review", go: () => perf("reviews", { new: 1 }) }, { label: "Goal", go: () => perf("goals", { new: 1 }) },
      { label: "Parent feedback", go: () => perf("feedback", { new: 1 }) }, { label: "Award", go: () => perf("awards", { new: 1 }) },
    ] : []),
  ];

  return (
    <div className="so">
      <SectionHead sub={data ? plural(people.length, "employee", "employees") : ""}>
        {add.length > 0 && <DropMenu label="＋ Add" primary items={add} />}
      </SectionHead>
      {error && <div className="so-error" role="alert">{error}<button type="button" className="so-btn so-btn--sm" onClick={load}>Try again</button></div>}
      {!data && !error && <div className="so-card so-empty">Loading…</div>}

      {data && (
        <>
          {data.toCheck > 0 && (
            <div className="so-focus so-focus--act">{plural(data.toCheck, "certificate was", "certificates were")} sent in by staff.
              <button type="button" className="so-btn so-btn--sm" onClick={() => navigate("/staff/training?tab=records")}>Check</button></div>
          )}
          <Views views={views} current={current.id} onPick={setView} />
          {people.length > 8 && <div className="so-tools"><input className="so-search" type="search" placeholder="Find an employee" aria-label="Find an employee" value={search} onChange={e => setSearch(e.target.value)} /></div>}
          <div className="so-card so-list--dev">
            <div className="so-th" aria-hidden="true">
              <span className="so-th-name">Employee</span><span>{can.training ? "Training" : ""}</span><span>{can.reviews ? "Review" : ""}</span><span>{can.reviews ? "Goals" : ""}</span><span /><span />
            </div>
            {rows.length === 0 && <div className="so-empty">{q ? "Nobody matches." : current.empty}</div>}
            {rows.map(p => {
              const step = nextStep(p);
              return (
                <div key={p.staffId} className="so-row so-row--still">
                  <Face name={p.name} photoUrl={p.photoUrl} />
                  <div className="so-who"><b className="so-name">{p.name}</b><span className="so-soft">{p.roleName || "No role set"}</span></div>
                  <div className="so-today">{can.training && <TrainingCell list={p.training} />}</div>
                  <div className="so-col-missing">{can.reviews && <><span className="so-narrow so-soft">Review</span><ReviewCell review={p.review} /></>}</div>
                  <div className={`so-goals ${p.goals?.overdue ? "so-goals--late" : ""}`}>{can.reviews && <><span className="so-narrow so-soft">Goals</span>{goalsText(p.goals)}</>}</div>
                  <div className="so-act">{step && <button type="button" className="so-btn so-btn--sm" onClick={step.go}>{step.label}</button>}</div>
                  <MoreMenu name={p.name} items={menuFor(p)} />
                </div>
              );
            })}
          </div>
          {can.reviews && <p className="so-soft so-hint">A review is due a year after the last one, or a year after joining.</p>}
        </>
      )}
      {adding && tools && (
        <RecordForm start={adding} trainings={tools.trainings} options={tools.options} toast={toast} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load(); }} />
      )}
    </div>
  );
}
