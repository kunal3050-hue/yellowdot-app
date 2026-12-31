/**
 * StaffDashboard.jsx — Staff Overview (/staff/dashboard)
 *
 * Redesign 2026-12-31 (drawings: docs/staff-overview-redesign): the counts are
 * the views; one row per person with today, what their record is missing and
 * one button; beside the list, what needs a decision, what is coming up in the
 * next 30 days and the latest changes. Clicking a person opens them there.
 *
 * One read, /api/staff/overview. The server leaves out what the caller may not
 * open (attendance, leave, records), so `can` drives what is drawn here.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import staffService from "../../services/staffService";
import staffAttendanceService from "../../services/staffAttendanceService";
import { fmtTime } from "./attendance/_shared";
import StaffPanel from "./overview/StaffPanel";
import StaffDetailsDrawer from "./overview/StaffDetailsDrawer";
import { NeedsYou, ComingUp, LatestChanges } from "./overview/SideCards";
import { FIELD_LABELS, Face, errorText, firstName, longDate, plural } from "./overview/overviewFormat";
import "./overview/staffOverview.css";

const REFRESH_MS = 60_000;
const UNDO_MS = 10_000;

function TodayPill({ day }) {
  switch (day.state) {
    case "in":     return <span className="so-pill so-pill--ok">{day.checkIn ? `In since ${fmtTime(day.checkIn)}` : "Marked present"}</span>;
    case "left":   return <span className="so-pill so-pill--grey">Left at {fmtTime(day.checkOut)}</span>;
    case "leave":  return <span className="so-pill so-pill--blue">On leave today</span>;
    case "wfh":    return <span className="so-pill so-pill--ok">Working from home</span>;
    case "off":    return <span className="so-pill so-pill--grey">Day off</span>;
    case "absent": return <span className="so-pill so-pill--warn">Marked absent</span>;
    default:       return <span className="so-pill so-pill--grey">Not in yet</span>;
  }
}

/** Centre and role get a label of their own: they change totals. The rest is one short line. */
function Missing({ person }) {
  const rest = person.missing.filter(f => f !== "centre" && f !== "role");
  if (!person.missing.length) return <span className="so-soft">Complete</span>;
  return (
    <span className="so-missing">
      {person.centreIssue && <span className="so-pill so-pill--warn">{person.centreIssue === "none" ? "No centre" : "Wrong centre"}</span>}
      {person.missing.includes("role") && <span className="so-pill so-pill--warn">No role</span>}
      {rest.length > 0 && <span>{FIELD_LABELS[rest[0]]}{rest.length > 1 ? ` +${rest.length - 1}` : ""}</span>}
    </span>
  );
}

function MoreMenu({ person, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="so-more" ref={ref} onClick={e => e.stopPropagation()}>
      <button type="button" aria-label={`More for ${person.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>⋯</button>
      {open && (
        <div className="so-menu" role="menu">
          {items.map(([label, go]) => (
            <button key={label} type="button" role="menuitem" onClick={() => { setOpen(false); go(); }}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function StaffDashboard() {
  const navigate = useNavigate();
  const [data, setData]           = useState(null);
  const [loadError, setLoadError] = useState("");
  const [view, setView]           = useState("all");
  const [search, setSearch]       = useState("");
  const [openId, setOpenId]       = useState("");
  const [drawer, setDrawer]       = useState(null);   // { queue: [staffId], field } — field "" shows everything missing
  const [busyId, setBusyId]       = useState("");
  const [toast, setToast]         = useState(null);   // { msg, bad, undo }
  const toastTimer = useRef(null);

  const show = useCallback((msg, { bad = false, undo = null } = {}) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, bad, undo });
    toastTimer.current = setTimeout(() => setToast(null), undo ? UNDO_MS : 4000);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const load = useCallback(async ({ quiet = false } = {}) => {
    try {
      setData(await staffService.overview());
      setLoadError("");
    } catch (e) {
      if (!quiet) setLoadError(errorText(e, "Could not load the staff overview."));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    load();
    const timer = setInterval(() => { if (!document.hidden) load({ quiet: true }); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const people = useMemo(() => data?.people || [], [data]);
  const can = data?.can || {};
  const inState = (...states) => people.filter(p => states.includes(p.today?.state));
  const inNow = inState("in", "wfh");

  const views = [
    { id: "all", label: "All staff", list: people },
    ...(can.attendance ? [
      { id: "in", label: "In now", list: inNow, empty: "Nobody is in yet." },
      { id: "not_in", label: "Not in yet", list: inState("not_in", "absent"), empty: "Everyone is in, or has been." },
      { id: "leave", label: "On leave", list: inState("leave"), empty: "Nobody is on leave today." },
    ] : []),
    ...(can.records ? [{ id: "missing", label: "Details missing", list: people.filter(p => p.missing.length), warn: true, empty: "Every record is complete." }] : []),
  ];
  const current = views.find(v => v.id === view) || views[0];
  const q = search.trim().toLowerCase();
  const rows = current.list.filter(p => !q || [p.name, p.roleName, ...p.classrooms].some(t => (t || "").toLowerCase().includes(q)));
  const open = people.find(p => p.staffId === openId) || null;
  const toggleOpen = id => setOpenId(was => (was === id ? "" : id));

  // ── Attendance ──
  const undo = fn => async () => {
    setToast(null);
    try { await fn(); await load({ quiet: true }); show("Undone."); }
    catch (e) { show(errorText(e, "Could not undo that."), { bad: true }); }
  };
  const act = async (person, call, message, undoCall) => {
    setBusyId(person.staffId);
    try {
      const { attendance } = await call();
      const id = attendance.attendanceId || attendance.id;
      await load({ quiet: true });
      show(message, { undo: undo(() => undoCall(id)) });
    } catch (e) {
      show(errorText(e), { bad: true });
    } finally { setBusyId(""); }
  };
  const run = {
    checkIn: p => act(p, () => staffAttendanceService.checkIn({ staffId: p.staffId }), `${firstName(p.name)} is checked in.`, id => staffAttendanceService.remove(id)),
    checkOut: p => act(p, () => staffAttendanceService.checkOut({ staffId: p.staffId }), `${firstName(p.name)} is checked out.`, id => staffAttendanceService.update(id, { checkOut: "" })),
    markAbsent: p => act(p, () => staffAttendanceService.markStatus({ staffId: p.staffId, status: "absent" }), `${firstName(p.name)} is marked absent.`, id => staffAttendanceService.remove(id)),
  };

  /** The one button for a person's day, or null when there is nothing to do. */
  const dayAction = p => {
    if (!can.attendance) return null;
    if (p.today.state === "not_in") return { label: "Check in", does: "checkIn" };
    if (p.today.state === "in" && p.today.checkIn) return { label: "Check out", does: "checkOut" };
    return null;
  };

  const openProfile = p => navigate(`/staff/employees/${encodeURIComponent(p.staffId)}`);
  const menuFor = p => [
    ["Full profile", () => openProfile(p)],
    ...(can.records && p.missing.length ? [["Add missing details", () => setDrawer({ queue: [p.staffId], field: "" })]] : []),
    ...(can.attendance && p.today.state === "not_in" ? [["Mark absent", () => run.markAbsent(p)]] : []),
  ];

  // ── Details drawer: one person, or one after another for "5 have no birthday" ──
  const drawerPerson = drawer ? people.find(p => p.staffId === drawer.queue[0]) : null;
  const nextInQueue = () => setDrawer(d => (d && d.queue.length > 1 ? { ...d, queue: d.queue.slice(1) } : null));
  const saveDetails = async changes => {
    try {
      await staffService.update(drawerPerson.staffId, changes);
      show(`${firstName(drawerPerson.name)}’s record is saved.`);
      nextInQueue();
      load({ quiet: true });
      return "";
    } catch (e) { return errorText(e, "Could not save."); }
  };

  const summary = !data ? "" : [
    longDate(data.date),
    can.attendance && people.length ? `${inNow.length} of ${people.length} ${inNow.length === 1 ? "is" : "are"} in` : plural(people.length, "employee", "employees"),
  ].join(" · ");

  return (
    <div className="so">
      <div className="so-head">
        <h1>Staff</h1>
        <span className="so-sub">{summary}</span>
        {can.records && <button type="button" className="so-btn so-btn--y" onClick={() => navigate("/staff/employees/new")}>＋ Add employee</button>}
      </div>

      {loadError && (
        <div className="so-error" role="alert">{loadError}<button type="button" className="so-btn so-btn--sm" onClick={() => load()}>Try again</button></div>
      )}
      {!data && !loadError && <div className="so-card so-empty">Loading staff…</div>}

      {data && people.length === 0 && (
        <div className="so-card so-empty">No employees yet.{can.records ? " Add your first one to see who is in each day." : ""}</div>
      )}

      {data && people.length > 0 && (
        <>
          {views.length > 1 && (
            <div className="so-views" role="group" aria-label="Show">
              {views.map(v => (
                <button key={v.id} type="button" className={`so-view ${v.warn && v.list.length ? "so-view--warn" : ""}`} aria-pressed={current.id === v.id} onClick={() => setView(v.id)}>
                  <b>{v.list.length}</b><span>{v.label}</span>
                </button>
              ))}
            </div>
          )}

          <div className="so-cols">
            <div>
              {people.length > 8 && (
                <input className="so-search" type="search" placeholder="Find an employee" aria-label="Find an employee" value={search} onChange={e => setSearch(e.target.value)} />
              )}
              <div className="so-card">
                <div className="so-th" aria-hidden="true">
                  <span className="so-th-name">Employee</span>
                  <span>{can.attendance ? "Today" : ""}</span>
                  <span className="so-col-missing">{can.records ? "Missing" : ""}</span>
                  <span /><span />
                </div>
                {rows.length === 0 && <div className="so-empty">{q ? "Nobody matches." : current.empty}</div>}
                {rows.map(p => {
                  const action = dayAction(p);
                  return (
                    <div key={p.staffId} className={`so-row ${p.staffId === openId ? "so-row--open" : ""}`} onClick={() => toggleOpen(p.staffId)}>
                      <Face name={p.name} photoUrl={p.photoUrl} />
                      <div className="so-who">
                        <button type="button" className="so-name" aria-expanded={p.staffId === openId} onClick={e => { e.stopPropagation(); toggleOpen(p.staffId); }}>{p.name}</button>
                        <span className="so-soft">{[p.roleName || "No role set", ...p.classrooms].join(" · ")}</span>
                      </div>
                      <div className="so-today">
                        {p.today && <TodayPill day={p.today} />}
                        {p.today?.late && p.today.state === "in" && <span className="so-soft">Came late</span>}
                      </div>
                      <div className="so-col-missing">{can.records && <Missing person={p} />}</div>
                      <div className="so-act">
                        {action && (
                          <button type="button" className="so-btn so-btn--sm" disabled={busyId === p.staffId} onClick={e => { e.stopPropagation(); run[action.does](p); }}>{action.label}</button>
                        )}
                      </div>
                      <MoreMenu person={p} items={menuFor(p)} />
                    </div>
                  );
                })}
              </div>
            </div>

            {open ? (
              <StaffPanel key={open.staffId} person={open} can={can} action={dayAction(open)} onAction={does => run[does](open)} busy={busyId === open.staffId}
                onFix={field => setDrawer({ queue: [open.staffId], field })} onProfile={() => openProfile(open)} onClose={() => setOpenId("")} />
            ) : (
              <div className="so-side">
                <NeedsYou needs={data.needs} failed={data.failed} onGo={navigate}
                  onFix={(ids, field) => setDrawer({ queue: ids, field })} />
                <ComingUp items={data.comingUp} />
                <LatestChanges events={data.changes} />
              </div>
            )}
          </div>
        </>
      )}

      {drawerPerson && (
        <StaffDetailsDrawer key={`${drawerPerson.staffId}-${drawer.field}`} person={drawerPerson} field={drawer.field} centres={data.centres}
          left={drawer.queue.length - 1} onSave={saveDetails} onSkip={nextInQueue} onClose={() => setDrawer(null)} />
      )}

      {toast && (
        <div className={`so-toast ${toast.bad ? "so-toast--bad" : ""}`} role="status">
          {toast.msg}{toast.undo && <button type="button" onClick={toast.undo}>Undo</button>}
        </div>
      )}
    </div>
  );
}
