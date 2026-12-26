/**
 * DashboardMetrics — today's figures along the bottom of the hero.
 *
 * Each one is gated on the capability its data needs (staff review finding
 * C2, 2026-07-30), so nobody sees a number they could not see elsewhere.
 * Links only where the user can open the page.
 */
import { Link } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import useCanRoute from "../../../hooks/useCanRoute";
import useDashboardStats from "../useDashboardStats";

export default function DashboardMetrics() {
  const { canDo } = useAuth();
  const opensAttendance = useCanRoute("attendance");
  const opensStudents = useCanRoute("students");
  const { loading, enrolled, attended, pendingPickups, birthdays, admissionsThisWeek } = useDashboardStats();

  const stats = [
    {
      id: "attendance", capability: ["attendance", "view"], to: opensAttendance && "/child-presence",
      label: "In today", value: attended, of: enrolled,
      note: enrolled && attended != null ? `${Math.min(100, Math.round((attended / enrolled) * 100))}% attendance` : "Attendance",
    },
    {
      // Requests still awaiting the PARENT's approval, not a staff action —
      // Gate Register's "Pending Approval" filter is a different, larger
      // number (W3, workflow review 2026-07-30). The wording has to say so.
      id: "pickups", capability: ["pickup_auth", "view"], to: opensAttendance && "/child-presence",
      label: "Pickup requests", value: pendingPickups, note: "Waiting for parent approval",
    },
    {
      id: "birthdays", capability: ["students", "view"], to: opensStudents && "/students",
      label: "Birthdays", value: birthdays?.length, note: birthdays?.length ? birthdays.join(", ") : "Today",
    },
    {
      id: "admissions", capability: ["students", "view"], to: opensStudents && "/students",
      label: "New admissions", value: admissionsThisWeek, note: "Last 7 days",
    },
  ].filter((s) => canDo(...s.capability));

  if (stats.length === 0) return null;

  return (
    <ul className="qnd-stats" aria-label="Today">
      {stats.map(({ id, to, label, value, of, note }) => {
        const body = (
          <>
            <span>{label}</span>
            <strong>{loading ? "…" : value ?? "—"}{!loading && value != null && of ? <small> / {of}</small> : null}</strong>
            <span className="qnd-stat-note">{note}</span>
          </>
        );
        return <li key={id}>{to ? <Link to={to}>{body}</Link> : <div>{body}</div>}</li>;
      })}
    </ul>
  );
}
