/**
 * StaffReport.jsx — staff attendance for a month, and approved leave for
 * that month's year. A half the role cannot open (attendance needs Staff
 * Attendance management, leave needs leave approval) is not shown.
 */
import { useState } from "react";
import { KpiRow, KpiCard } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import { ErrorLine, ReportTable, MonthPicker } from "./reportKit";
import { useReport, fmtMonth, num } from "./reportUtils";

const hours = m => (m ? `${Math.floor(m / 60) ? `${Math.floor(m / 60)}h ` : ""}${m % 60}m` : "—");

export default function StaffReport({ canExport }) {
  const [month, setMonth] = useState(schoolToday().slice(0, 7));
  const params = { month };
  const { data, error, loading, reload } = useReport("staff", params);
  const a = data?.attendance;
  const l = data?.leave;
  const dl = table => (canExport ? { section: "staff", table, params } : undefined);
  const nameCell = r => (
    <div>
      <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{r.displayName || "—"}</div>
      {(r.employeeCode || r.departmentName) && (
        <div style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>{[r.employeeCode, r.departmentName].filter(Boolean).join(" · ")}</div>
      )}
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        {(loading || a) && <KpiCard label="Staff on the register" value={a ? num(a.totals.staff) : "—"} loading={loading} comparison={fmtMonth(month)} />}
        {(loading || a) && <KpiCard label="Days present" value={a ? num(a.totals.present) : "—"} loading={loading} comparison={a ? `${num(a.totals.absent)} absent · ${num(a.totals.halfDay)} half days` : undefined} />}
        {(loading || a) && <KpiCard label="Late, in total" value={a ? hours(a.totals.lateMinutes) : "—"} loading={loading} />}
        {(loading || l) && <KpiCard label={`Leave taken in ${l?.year ?? month.slice(0, 4)}`} value={l ? `${num(l.daysTaken)} days` : "—"} loading={loading} comparison={l ? `${num(l.requests)} requests` : undefined} />}
      </KpiRow>
      <div style={{ height: 16 }} />

      {a && (
        <ReportTable
          title={`Attendance, ${fmtMonth(month)}`} download={dl("attendance")} rows={a.rows}
          columns={[
            { key: "displayName", label: "Staff", render: nameCell },
            { key: "present", label: "Present", align: "right", render: r => num(r.present) },
            { key: "absent", label: "Absent", align: "right", render: r => num(r.absent) },
            { key: "halfDay", label: "Half days", align: "right", render: r => num(r.halfDay) },
            { key: "leave", label: "On leave", align: "right", render: r => num(r.leave) },
            { key: "lateMinutes", label: "Late", align: "right", render: r => hours(r.lateMinutes) },
            { key: "overtimeMinutes", label: "Overtime", align: "right", render: r => hours(r.overtimeMinutes) },
            { key: "hoursWorked", label: "Hours worked", align: "right", render: r => num(r.hoursWorked) },
          ]}
        />
      )}
      {l && (
        <ReportTable
          title={`Approved leave, ${l.year}`} subtitle="January to December" download={dl("leave")} rows={l.rows}
          empty="No leave approved this year."
          columns={[
            { key: "displayName", label: "Staff", render: nameCell },
            { key: "byType", label: "By type", render: r => Object.entries(r.byType || {}).map(([k, v]) => `${k} ${v}`).join(" · ") || "—", sort: r => r.totalDays },
            { key: "totalDays", label: "Days taken", align: "right", render: r => <strong>{num(r.totalDays)}</strong> },
          ]}
        />
      )}
    </div>
  );
}
