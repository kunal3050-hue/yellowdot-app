/**
 * StaffDashboard.jsx — Staff › People (/staff/dashboard)
 *
 * Everyone who works at the school in one list. The counts are the views; one
 * row per person with today, what their record is missing and one button;
 * beside the list, what needs a decision, what is coming up and the latest
 * changes. Clicking a person opens them there. The Employees page was joined
 * into it on 2026-12-31 (docs/staff-menu-merge): search by phone, email or
 * number, role and login filters, export, ticking several, people who left.
 *
 * One read, /api/staff/overview. The server leaves out what the caller may not
 * open (attendance, leave, records), so `can` drives what is drawn here.
 */
import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import staffService, { STAFF_ENUMS } from "../../services/staffService";
import SectionHead from "../../components/SectionHead";
import { setSectionCount } from "../../components/sectionFrame";
import { runExport } from "../../components/ui/DataTable/dataTableExport";
import StaffPanel from "./overview/StaffPanel";
import StaffDetailsDrawer from "./overview/StaffDetailsDrawer";
import { NeedsYou, ComingUp, LatestChanges } from "./overview/SideCards";
import { DropMenu, MoreMenu, NoticeBar, TodayPill, Views } from "./overview/ListParts";
import { useNotice, useRefreshing, useStaffDay } from "./overview/useStaffDay";
import { FIELD_LABELS, Face, centreName, errorText, firstName, fullDate, longDate, plural } from "./overview/overviewFormat";
import "./overview/staffOverview.css";

const LOGINS = { active: "Can sign in", invitation_sent: "Invite sent", not_linked: "No login", disabled: "Turned off" };
const loginOf = p => (LOGINS[p.record?.loginStatus] ? p.record.loginStatus : "not_linked");
const STATUS = Object.fromEntries(STAFF_ENUMS.employmentStatuses.map(x => [x.value, x.label]));
const digits = t => String(t || "").replace(/\D/g, "");

function matches(p, q) {
  if (!q) return true;
  const r = p.record || {};
  const n = digits(q);
  return [p.name, p.roleName, r.email, r.employeeCode, ...p.classrooms].some(t => (t || "").toLowerCase().includes(q))
    || (n.length >= 3 && digits(r.mobile).includes(n));
}

const EXPORT_COLUMNS = [
  { key: "name", label: "Name" }, { key: "code", label: "Employee number" }, { key: "role", label: "Role" },
  { key: "mobile", label: "Phone" }, { key: "email", label: "Email" }, { key: "centre", label: "Centre" },
  { key: "joined", label: "Joining date" }, { key: "status", label: "Status" }, { key: "login", label: "Login" },
];
const exportRow = p => ({
  name: p.name, code: p.record.employeeCode, role: p.roleName, mobile: p.record.mobile, email: p.record.email,
  centre: p.record.centerId ? centreName(p.record.centerId) : "", joined: p.record.joiningDate,
  status: p.status ? STATUS[p.status] || p.status : "Works here", login: LOGINS[loginOf(p)],
});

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

export default function StaffDashboard() {
  const navigate = useNavigate();
  const [data, setData]           = useState(null);
  const [loadError, setLoadError] = useState("");
  const [view, setView]           = useState("all");
  const [search, setSearch]       = useState("");
  const [role, setRole]           = useState("");
  const [login, setLogin]         = useState("");
  const [ticked, setTicked]       = useState(() => new Set());
  const [openId, setOpenId]       = useState("");
  const [drawer, setDrawer]       = useState(null);   // { queue: [staffId], field } — field "" shows everything missing
  const [saving, setSaving]       = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    try {
      const d = await staffService.overview();
      setData(d);
      setSectionCount("hiring", d.needs.find(n => n.id === "interviews")?.count || 0);
      setLoadError("");
    } catch (e) {
      if (!quiet) setLoadError(errorText(e, "Could not load the staff list."));
    }
  }, []);
  useRefreshing(load);
  const { notice, show, undoable } = useNotice(load);
  const { busyId, run, dayAction } = useStaffDay({ load, show, undoable });

  const people = useMemo(() => data?.people || [], [data]);
  const left = data?.left || [];
  const can = data?.can || {};
  const inState = (...states) => people.filter(p => states.includes(p.today?.state));
  const inNow = inState("in", "wfh");

  const views = [
    { id: "all", label: "All staff", list: people, empty: "Nobody works here yet." },
    ...(can.attendance ? [
      { id: "in", label: "In now", list: inNow, empty: "Nobody is in yet." },
      { id: "not_in", label: "Not in yet", list: inState("not_in", "absent"), empty: "Everyone is in, or has been." },
      { id: "leave", label: "On leave", list: inState("leave"), empty: "Nobody is on leave today." },
    ] : []),
    ...(can.records ? [
      { id: "missing", label: "Details missing", list: people.filter(p => p.missing.length), warn: true, empty: "Every record is complete." },
      { id: "left", label: "Left", list: left, empty: "Nobody has left." },
    ] : []),
  ];
  const current = views.find(v => v.id === view) || views[0];
  const showingLeft = current.id === "left";
  const q = search.trim().toLowerCase();
  const rows = current.list.filter(p => matches(p, q) && (!role || p.role === role) && (!login || loginOf(p) === login));
  const narrowed = !!(q || role || login);
  const picked = rows.filter(p => ticked.has(p.staffId));
  const open = people.find(p => p.staffId === openId) || null;
  const toggleOpen = id => setOpenId(was => (was === id ? "" : id));
  const pickView = id => { setView(id); setTicked(new Set()); if (id === "left") setOpenId(""); };
  const tick = id => setTicked(was => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });

  const roles = [...new Map([...people, ...left].filter(p => p.role).map(p => [p.role, p.roleName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const choices = (all, list, set) => [{ id: "", label: all, go: () => set("") }, ...list.map(([id, label]) => ({ id, label, go: () => set(id) }))];
  const exportAs = format => {
    const list = picked.length ? picked : rows;
    runExport(format, list.map(exportRow), EXPORT_COLUMNS, { filename: showingLeft ? "staff-who-left" : "staff", title: showingLeft ? "Staff who left" : "Staff" });
  };

  // ── Leaving and coming back ──
  const each = async (list, call, done, undoCall) => {
    setSaving(true);
    const results = await Promise.allSettled(list.map(p => call(p.staffId)));
    const ok = list.filter((_, i) => results[i].status === "fulfilled");
    const failed = results.find(r => r.status === "rejected");
    setTicked(new Set());
    setOpenId("");
    await load({ quiet: true });
    if (failed) show(`${ok.length} of ${list.length} saved. ${errorText(failed.reason)}`, { bad: true });
    else show(`${list.length === 1 ? `${firstName(list[0].name)} is` : `${list.length} people are`} ${done}`, { undo: undoable(() => Promise.all(ok.map(undoCall))) });
    setSaving(false);
  };
  const markLeft = list => {
    const who = list.length === 1 ? list[0].name : `${list.length} people`;
    if (!window.confirm(`Mark ${who} as left? Their records are kept, under Left. Their login is not turned off: do that on their profile.`)) return;
    each(list, id => staffService.remove(id), "marked as left.", async p => {
      await staffService.restore(p.staffId);        // comes back as active; put notice period and the like back too
      if (p.record.employmentStatus !== "active") await staffService.update(p.staffId, { employmentStatus: p.record.employmentStatus });
    });
  };
  const bringBack = list => each(list, id => staffService.restore(id), "back on the staff list.", p => staffService.update(p.staffId, { employmentStatus: p.status, active: false }));

  const openProfile = p => navigate(`/staff/employees/${encodeURIComponent(p.staffId)}`);
  const menuFor = p => (showingLeft ? [["Full profile", () => openProfile(p)]] : [
    ...(can.records ? [["Full profile", () => openProfile(p)]] : []),
    ...(can.records && p.missing.length ? [["Add missing details", () => setDrawer({ queue: [p.staffId], field: "" })]] : []),
    ...(p.today?.state === "not_in" ? [["Mark absent", () => run.mark(p, "absent", "absent")]] : []),
    ...(can.records ? [["Mark as left", () => markLeft([p])]] : []),
  ]);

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
      <SectionHead sub={summary}>
        {can.records && <button type="button" className="so-btn so-btn--y" onClick={() => navigate("/staff/employees/new")}>＋ Add employee</button>}
      </SectionHead>

      {loadError && (
        <div className="so-error" role="alert">{loadError}<button type="button" className="so-btn so-btn--sm" onClick={() => load()}>Try again</button></div>
      )}
      {!data && !loadError && <div className="so-card so-empty">Loading staff…</div>}

      {data && people.length + left.length === 0 && (
        <div className="so-card so-empty">No employees yet.{can.records ? " Add your first one to see who is in each day." : ""}</div>
      )}

      {data && people.length + left.length > 0 && (
        <>
          <Views views={views} current={current.id} onPick={pickView} />

          <div className="so-tools">
            <input className="so-search" type="search" placeholder={can.records ? "Name, phone, email or employee number" : "Find an employee"} aria-label="Find an employee" value={search} onChange={e => setSearch(e.target.value)} />
            {roles.length > 1 && <DropMenu label="Role" value={role} items={choices("Every role", roles, setRole)} />}
            {can.records && <>
              <DropMenu label="Login" value={login} items={choices("Any login", Object.entries(LOGINS), setLogin)} />
              <DropMenu label={picked.length ? `Export ${picked.length}` : "Export"} disabled={!rows.length} items={[
                { label: "Excel", go: () => exportAs("excel") }, { label: "CSV", go: () => exportAs("csv") }, { label: "Print", go: () => exportAs("print") },
              ]} />
            </>}
          </div>

          <div className="so-cols">
            <div>
              <div className={`so-card ${can.records ? "so-list--tick" : ""}`}>
                {picked.length > 0 ? (
                  <div className="so-picked">
                    <input type="checkbox" className="so-check" aria-label="Untick everyone" checked onChange={() => setTicked(new Set())} />
                    <b>{picked.length} selected</b>
                    <button type="button" className="so-btn so-btn--sm" disabled={saving} onClick={() => (showingLeft ? bringBack(picked) : markLeft(picked))}>{showingLeft ? "Bring back" : "Mark as left"}</button>
                    <button type="button" className="so-link" onClick={() => setTicked(new Set())}>Clear</button>
                  </div>
                ) : (
                  <div className="so-th">
                    {can.records && <input type="checkbox" className="so-check" aria-label="Tick everyone shown" checked={false} disabled={!rows.length} onChange={() => setTicked(new Set(rows.map(p => p.staffId)))} />}
                    <span className="so-th-name">Employee</span>
                    <span>{showingLeft ? "Status" : can.attendance ? "Today" : ""}</span>
                    <span className="so-col-missing">{showingLeft ? "Since" : can.records ? "Missing" : ""}</span>
                    <span /><span />
                  </div>
                )}
                {rows.length === 0 && <div className="so-empty">{narrowed ? <>Nobody matches. <button type="button" className="so-link" onClick={() => { setSearch(""); setRole(""); setLogin(""); }}>Show everyone</button></> : current.empty}</div>}
                {rows.map(p => {
                  const action = showingLeft ? null : dayAction(p);
                  const go = () => (showingLeft ? openProfile(p) : toggleOpen(p.staffId));
                  return (
                    <div key={p.staffId} className={`so-row ${p.staffId === openId ? "so-row--open" : ""}`} onClick={go}>
                      {can.records && <input type="checkbox" className="so-check" aria-label={`Tick ${p.name}`} checked={ticked.has(p.staffId)} onClick={e => e.stopPropagation()} onChange={() => tick(p.staffId)} />}
                      <Face name={p.name} photoUrl={p.photoUrl} />
                      <div className="so-who">
                        <button type="button" className="so-name" aria-expanded={showingLeft ? undefined : p.staffId === openId} onClick={e => { e.stopPropagation(); go(); }}>{p.name}</button>
                        <span className="so-soft">{[p.roleName || "No role set", ...p.classrooms].join(" · ")}</span>
                      </div>
                      <div className="so-today">
                        {showingLeft && <span className="so-pill so-pill--grey">{STATUS[p.status] || p.status}</span>}
                        {p.today && <TodayPill day={p.today} />}
                        {p.today?.late && p.today.state === "in" && <span className="so-soft">Came late</span>}
                      </div>
                      <div className="so-col-missing">{showingLeft ? <span className="so-soft">{fullDate(p.since)}</span> : can.records && <Missing person={p} />}</div>
                      <div className="so-act">
                        {action && (
                          <button type="button" className="so-btn so-btn--sm" disabled={busyId === p.staffId} onClick={e => { e.stopPropagation(); run[action.does](p); }}>{action.label}</button>
                        )}
                        {showingLeft && <button type="button" className="so-btn so-btn--sm" disabled={saving} onClick={e => { e.stopPropagation(); bringBack([p]); }}>Bring back</button>}
                      </div>
                      <MoreMenu name={p.name} items={menuFor(p)} />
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
      <NoticeBar notice={notice} />
    </div>
  );
}
