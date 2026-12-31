/**
 * AttendanceToday.jsx — Attendance & Leave › Today (/staff/attendance/today)
 *
 * Everyone's day, and beside it the leave requests waiting for an answer
 * (docs/staff-menu-merge). The counts are the views. One read,
 * /api/staff-attendance/board, which lists staff exactly as the Staff page does.
 */
import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import staffAttendanceService from "../../../services/staffAttendanceService";
import SectionHead from "../../../components/SectionHead";
import { refreshLeaveCount } from "../../../components/sectionFrame";
import useCanRoute from "../../../hooks/useCanRoute";
import { ROUTES } from "../../../config/permissions";
import { DropMenu, MoreMenu, NoticeBar, TodayPill, Views } from "../overview/ListParts";
import { useNotice, useRefreshing, useStaffDay } from "../overview/useStaffDay";
import { Face, errorText, longDate, plural } from "../overview/overviewFormat";
import LeaveToAnswer from "../leave/LeaveToAnswer";
import { fmtMins, fmtTime } from "./_shared";
import "../overview/staffOverview.css";

/** /staff/attendance: managers start on today, everyone else on their own calendar. */
export function AttendanceHome() {
  const manager = useCanRoute(ROUTES.STAFF_ATTENDANCE_MANAGE);
  return <Navigate to={`/staff/attendance/${manager ? "today" : "calendar"}`} replace />;
}

const time = iso => (iso ? fmtTime(iso) : "–");
function hours(day, now) {
  if (!day.checkIn) return "–";
  return fmtMins(Math.max(1, Math.round(((day.checkOut ? new Date(day.checkOut) : now) - new Date(day.checkIn)) / 60_000)));
}

export default function AttendanceToday() {
  const navigate = useNavigate();
  const approver = useCanRoute(ROUTES.STAFF_LEAVE_APPROVE);
  const mayApply = useCanRoute(ROUTES.STAFF_LEAVE);
  const [data, setData]           = useState(null);   // { date, people, failed, at }
  const [loadError, setLoadError] = useState("");
  const [view, setView]           = useState("all");
  const [search, setSearch]       = useState("");
  const [saving, setSaving]       = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    try {
      setData({ ...(await staffAttendanceService.board()), at: new Date() });
      setLoadError("");
    } catch (e) {
      if (!quiet) setLoadError(errorText(e, "Could not load today’s attendance."));
    }
  }, []);
  useRefreshing(load);
  const { notice, show, undoable } = useNotice(load);
  const { busyId, run, dayAction } = useStaffDay({ load, show, undoable });
  useEffect(() => { if (approver) refreshLeaveCount(); }, [approver]);

  const people = data?.people || [];
  const inState = (...states) => people.filter(p => states.includes(p.today?.state));
  const waiting = inState("not_in");
  const views = [
    { id: "all", label: "All staff", list: people, empty: "No employees yet." },
    { id: "in", label: "In now", list: inState("in", "wfh"), empty: "Nobody is in yet." },
    { id: "not_in", label: "Not in yet", list: inState("not_in", "absent"), empty: "Everyone is in, or has been." },
    { id: "leave", label: "On leave", list: inState("leave"), empty: "Nobody is on leave today." },
    { id: "late", label: "Late today", list: people.filter(p => p.today?.late), warn: true, empty: "Nobody was late." },
  ];
  const current = views.find(v => v.id === view);
  const q = search.trim().toLowerCase();
  const rows = current.list.filter(p => !q || [p.name, p.roleName, ...p.classrooms].some(t => (t || "").toLowerCase().includes(q)));

  const menuFor = p => {
    const d = p.today;
    return [
      ...(["absent", "leave", "off"].includes(d.state) ? [["Check in", () => run.checkIn(p)]] : []),
      ...(d.state === "not_in" ? [["Mark absent", () => run.mark(p, "absent", "absent")]] : []),
      ...(["not_in", "absent"].includes(d.state) ? [["Mark on leave", () => run.mark(p, "leave", "on leave")]] : []),
      ...(d.status !== "half_day" && d.state !== "leave" ? [["Mark half day", () => run.mark(p, "half_day", "half day")]] : []),
      ["Their calendar", () => navigate(`/staff/attendance/calendar?staffId=${encodeURIComponent(p.staffId)}`)],
    ];
  };

  const self = async (call, words) => {
    try { await call(); await load({ quiet: true }); show(words); }
    catch (e) { show(errorText(e), { bad: true }); }
  };
  const restAbsent = async () => {
    if (!window.confirm(`Mark ${plural(waiting.length, "person", "people")} who ${waiting.length === 1 ? "has" : "have"} not come in as absent today?`)) return;
    setSaving(true);
    const results = await Promise.allSettled(waiting.map(p => staffAttendanceService.markStatus({ staffId: p.staffId, status: "absent" })));
    const ids = results.filter(r => r.status === "fulfilled").map(r => r.value.attendance.attendanceId || r.value.attendance.id);
    await load({ quiet: true });
    if (ids.length < results.length) show(`${ids.length} of ${results.length} saved. Please try the rest again.`, { bad: true });
    else show(`${plural(ids.length, "person is", "people are")} marked absent.`, { undo: undoable(() => Promise.all(ids.map(id => staffAttendanceService.remove(id)))) });
    setSaving(false);
  };
  const byNumber = () => {
    const id = window.prompt("Staff ID from their QR card, for example STF000001. This checks them in, or out if they are already in.");
    if (id?.trim()) self(() => staffAttendanceService.qrToggle({ staffId: id.trim() }), "Saved.");
  };

  return (
    <div className="so">
      <SectionHead sub={data ? longDate(data.date) : ""}>
        <DropMenu label="More" items={[
          { label: "I’m in", go: () => self(staffAttendanceService.selfCheckIn, "You are checked in.") },
          { label: "I’m out", go: () => self(staffAttendanceService.selfCheckOut, "You are checked out.") },
          { label: "Mark the rest absent", disabled: !waiting.length || saving, go: restAbsent },
          { label: "Type a staff ID", go: byNumber },
        ]} />
        {mayApply && <button type="button" className="so-btn" onClick={() => navigate("/staff/leave/apply")}>Apply for leave</button>}
      </SectionHead>

      {loadError && <div className="so-error" role="alert">{loadError}<button type="button" className="so-btn so-btn--sm" onClick={() => load()}>Try again</button></div>}
      {data?.failed.length > 0 && <div className="so-error" role="alert">Some of today could not be read, so people may show as not in.<button type="button" className="so-btn so-btn--sm" onClick={() => load()}>Try again</button></div>}
      {!data && !loadError && <div className="so-card so-empty">Loading today…</div>}

      {data && (
        <>
          <Views views={views} current={view} onPick={setView} />
          <div className={approver ? "so-cols" : ""}>
            <div>
              {people.length > 8 && <div className="so-tools"><input className="so-search" type="search" placeholder="Find an employee" aria-label="Find an employee" value={search} onChange={e => setSearch(e.target.value)} /></div>}
              <div className="so-card so-list--day">
                <div className="so-th" aria-hidden="true">
                  <span className="so-th-name">Employee</span><span>Today</span><span>In</span><span>Out</span><span>Hours</span><span /><span />
                </div>
                {rows.length === 0 && <div className="so-empty">{q ? "Nobody matches." : current.empty}</div>}
                {rows.map(p => {
                  const d = p.today;
                  const action = dayAction(p);
                  return (
                    <div key={p.staffId} className="so-row so-row--still">
                      <Face name={p.name} photoUrl={p.photoUrl} />
                      <div className="so-who"><b className="so-name">{p.name}</b><span className="so-soft">{p.roleName || "No role set"}</span></div>
                      <div className="so-today">
                        <TodayPill day={d} short />
                        {d.late && <span className="so-pill so-pill--warn">Late {d.lateBy >= 60 ? fmtMins(d.lateBy) : d.lateBy ? `${d.lateBy} min` : ""}</span>}
                        {d.checkIn && <span className="so-soft so-narrow">{time(d.checkIn)}{d.checkOut ? ` to ${time(d.checkOut)}` : ""} · {hours(d, data.at)}</span>}
                      </div>
                      <span className="so-time">{time(d.checkIn)}</span>
                      <span className="so-time">{time(d.checkOut)}</span>
                      <span className="so-time so-time--soft">{hours(d, data.at)}</span>
                      <div className="so-act">
                        {action && <button type="button" className="so-btn so-btn--sm" disabled={busyId === p.staffId} onClick={() => run[action.does](p)}>{action.label}</button>}
                      </div>
                      <MoreMenu name={p.name} items={menuFor(p)} />
                    </div>
                  );
                })}
              </div>
            </div>
            {approver && <div className="so-side"><LeaveToAnswer show={show} onAnswered={() => load({ quiet: true })} /></div>}
          </div>
        </>
      )}
      <NoticeBar notice={notice} />
    </div>
  );
}
