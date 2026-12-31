/**
 * AttendanceCalendar.jsx — Attendance & Leave › Calendar
 *
 * One month, attendance and leave together (docs/staff-menu-merge). Managers
 * start on everyone and can pick one person; everyone else sees their own.
 * Leave and school holidays of the whole team come from /api/leave-calendar,
 * which is for those who answer leave.
 *
 * URL: ?staffId=STF000001&year=2026&month=12
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import staffAttendanceService, { STATUS_META } from "../../../services/staffAttendanceService";
import leaveService from "../../../services/leaveService";
import staffService from "../../../services/staffService";
import SectionHead from "../../../components/SectionHead";
import { KpiRow, KpiCard, Select, StatusBadge } from "../../../components/ui";
import { schoolToday } from "../../../utils/schoolDate";
import { errorText } from "../overview/overviewFormat";
import { fmtTime, fmtMins } from "./_shared";
import useCanRoute from "../../../hooks/useCanRoute";
import { ROUTES } from "../../../config/permissions";
import "../overview/staffOverview.css";

const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = n => String(n).padStart(2, "0");
const IN = new Set(["present", "half_day", "wfh"]);

export default function AttendanceCalendar() {
  const [sp, setSp] = useSearchParams();
  const navigate    = useNavigate();
  const manager     = useCanRoute(ROUTES.STAFF_ATTENDANCE_MANAGE);
  const approver    = useCanRoute(ROUTES.STAFF_LEAVE_APPROVE);
  const mayApply    = useCanRoute(ROUTES.STAFF_LEAVE);
  const today = schoolToday();
  const year  = Number(sp.get("year")) || Number(today.slice(0, 4));
  const month = Number(sp.get("month")) || Number(today.slice(5, 7));
  const lastDay = new Date(year, month, 0).getDate();
  const from = `${year}-${pad(month)}-01`, to = `${year}-${pad(month)}-${pad(lastDay)}`;

  const team = manager || approver;
  const [selfId, setSelfId] = useState("");
  const staffId = team ? sp.get("staffId") || "" : selfId;
  const [staff, setStaff] = useState([]);
  const [data, setData]   = useState(null);     // { key, rows, leaves, holidays }
  const [error, setError] = useState("");
  const key = `${staffId}|${from}`;

  useEffect(() => {
    if (manager) staffAttendanceService.board().then(r => setStaff(r.people)).catch(() => {});
    if (!manager && !approver) {
      staffService.getSelf().then(r => setSelfId(r.staff.staffId)).catch(e => setError(errorText(e, "No staff record is linked to your login.")));
    }
  }, [manager, approver]);

  const load = useCallback(async () => {
    if (!team && !staffId) return;
    try {
      const own = l => !staffId || l.staffId === staffId;
      const [a, l] = await Promise.all([
        staffId ? (manager || !approver ? staffAttendanceService.staffMonth(staffId, { year, month }) : { rows: [] })
          : manager ? staffAttendanceService.list({ fromDate: from, toDate: to }) : { rows: [] },
        approver ? leaveService.calendar(from, to)
          : mayApply && !manager ? leaveService.listRequests({ fromDate: from, toDate: to }).then(r => ({ leaves: r.requests, holidays: [] })) : { leaves: [], holidays: [] },
      ]);
      setData({ key, rows: a.rows, leaves: l.leaves.filter(x => own(x) && ["approved", "pending"].includes(x.status)), holidays: l.holidays });
      setError("");
    } catch (e) { setError(errorText(e, "Could not load the calendar.")); }
  }, [team, staffId, manager, approver, mayApply, year, month, from, to, key]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const shown = data?.key === key ? data : null;    // never last month's marks under this month's name
  const days = useMemo(() => {
    const map = new Map();
    for (let d = 1; d <= lastDay; d++) map.set(`${from.slice(0, 8)}${pad(d)}`, { rows: [], leaves: [], holiday: null });
    shown?.rows.forEach(r => map.get(r.date)?.rows.push(r));
    shown?.leaves.forEach(l => map.forEach((slot, date) => { if (l.fromDate <= date && l.toDate >= date) slot.leaves.push(l); }));
    shown?.holidays.forEach(h => { const slot = map.get(h.date); if (slot) slot.holiday = h; });
    return map;
  }, [shown, from, lastDay]);

  const totals = useMemo(() => {
    const rows = shown?.rows || [];
    const count = s => rows.filter(r => r.status === s).length;
    const sum = k => rows.reduce((n, r) => n + (r[k] || 0), 0);
    return { present: count("present"), absent: count("absent"), half: count("half_day"), leave: count("leave"), late: rows.filter(r => r.isLate).length, overtime: sum("overtimeMinutes"), hours: Math.round(sum("hoursWorked") * 10) / 10 };
  }, [shown]);

  const go = changes => setSp(p => {
    const next = new URLSearchParams(p);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, String(v)) : next.delete(k)));
    return next;
  }, { replace: true });
  const move = n => { const d = new Date(year, month - 1 + n, 1); go({ year: d.getFullYear(), month: d.getMonth() + 1 }); };

  // Managers pick from everyone; someone who only answers leave, from whoever has leave this month.
  const names = new Map([...staff.map(s => [s.staffId, s.name]), ...(shown?.leaves || []).map(l => [l.staffId, l.displayName])]);
  const people = [...names].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <div className="so">
      <SectionHead sub={staffId ? names.get(staffId) || "" : team ? "Everyone" : ""}>
        {mayApply && <button type="button" className="so-btn" onClick={() => navigate("/staff/leave/apply")}>Apply for leave</button>}
      </SectionHead>
      {error && <div className="so-error" role="alert">{error}<button type="button" className="so-btn so-btn--sm" onClick={load}>Try again</button></div>}

      <div className="so-tools" style={{ alignItems: "center" }}>
        {team && (
          <div style={{ width: 240 }}>
            <Select aria-label="Whose calendar" value={staffId} onChange={e => go({ staffId: e.target.value })} options={[{ value: "", label: "Everyone" }, ...people.map(([value, label]) => ({ value, label }))]} />
          </div>
        )}
        <span className="so-monthnav">
          <button type="button" onClick={() => move(-1)} className="yd-close-btn" aria-label="Previous month"><ChevronLeft size={16} strokeWidth={2} /></button>
          <b className="so-month">{new Date(year, month - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</b>
          <button type="button" onClick={() => move(1)} className="yd-close-btn" aria-label="Next month"><ChevronRight size={16} strokeWidth={2} /></button>
        </span>
        {from.slice(0, 7) !== today.slice(0, 7) && <button type="button" className="so-link" onClick={() => go({ year: "", month: "" })}>This month</button>}
      </div>

      {staffId && (manager || !approver) && (
        <div style={{ marginBottom: 16 }}>
          <KpiRow>
            <KpiCard label="Present" value={totals.present} loading={!shown} />
            <KpiCard label="Absent" value={totals.absent} loading={!shown} />
            <KpiCard label="Half days" value={totals.half} loading={!shown} />
            <KpiCard label="Leave" value={totals.leave} loading={!shown} />
            <KpiCard label="Late" value={totals.late} loading={!shown} />
            <KpiCard label="Overtime" value={fmtMins(totals.overtime)} loading={!shown} />
            <KpiCard label="Hours" value={totals.hours} loading={!shown} />
          </KpiRow>
        </div>
      )}

      <div className={`so-card so-cal ${shown ? "" : "so-cal--busy"}`} aria-busy={!shown}>
        {WEEK.map(w => <div key={w} className="so-cal-h">{w}</div>)}
        {Array.from({ length: new Date(year, month - 1, 1).getDay() }, (_, i) => <div key={`gap${i}`} />)}
        {[...days].map(([date, slot]) => <Day key={date} date={date} slot={slot} one={!!staffId} isToday={date === today} />)}
      </div>

      <div className="so-tools" style={{ marginTop: 14 }}>
        {["present", "half_day", "absent", "leave"].map(s => <StatusBadge key={s} status={s} />)}
        <span className="so-soft">A dashed outline is leave still waiting for an answer.</span>
      </div>
    </div>
  );
}

const Tag = ({ meta, children, title, asked = false }) => <span className={`so-tag ${asked ? "so-tag--asked" : ""}`} title={title} style={{ color: meta.color, background: meta.bg, borderColor: meta.border }}>{children}</span>;

function Day({ date, slot, one, isToday }) {
  const { rows, leaves, holiday } = slot;
  const record = one ? rows[rows.length - 1] : null;
  // Approved leave also writes an attendance entry; show it once.
  const shownLeaves = one && record?.status === "leave" ? leaves.filter(l => l.status === "pending") : leaves;
  const inCount = rows.filter(r => IN.has(r.status)).length;
  const absent = rows.filter(r => r.status === "absent").length;
  const late = rows.filter(r => r.isLate).length;
  return (
    <div className={`so-cal-d ${isToday ? "so-cal-d--today" : ""} ${holiday ? "so-cal-d--off" : ""}`}>
      <b>{Number(date.slice(8))}</b>
      {holiday && <Tag meta={STATUS_META.holiday} title={holiday.name || holiday.title}>{holiday.name || holiday.title || "Holiday"}</Tag>}
      {record && <Tag meta={STATUS_META[record.status] || STATUS_META.absent}>{STATUS_META[record.status]?.label || record.status}</Tag>}
      {record?.checkIn && <span className="so-soft">{fmtTime(record.checkIn)}{record.checkOut ? ` – ${fmtTime(record.checkOut)}` : ""}</span>}
      {record?.isLate && <span className="so-soft">Late {fmtMins(record.lateBy)}</span>}
      {!one && rows.length > 0 && <span className="so-soft">{[inCount && `${inCount} in`, absent && `${absent} absent`, late && `${late} late`].filter(Boolean).join(" · ")}</span>}
      {shownLeaves.slice(0, 3).map(l => (
        <Tag key={l.requestId} asked={l.status === "pending"} meta={STATUS_META.leave} title={`${l.displayName}: ${l.leaveName}${l.status === "pending" ? ", waiting for an answer" : ""}`}>{one ? l.leaveName : l.displayName}</Tag>
      ))}
      {shownLeaves.length > 3 && <span className="so-soft">+{shownLeaves.length - 3} more</span>}
    </div>
  );
}
