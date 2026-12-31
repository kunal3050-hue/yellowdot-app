/**
 * AttendanceReport.jsx — student attendance over a period: the school's rate,
 * a day-by-day trend, and the same numbers by class and by child.
 * A child marked Late counts as attended. Days nobody was marked are not
 * school days, so they lower no one's rate.
 */
import { useState } from "react";
import { KpiRow, KpiCard, BarChart, Select } from "../../components/ui";
import { ErrorLine, ReportTable, RangePicker } from "./reportKit";
import { useReport, rangeFor, fmtDate, pct, num, muted } from "./reportUtils";

const rateCell = r => (
  <span style={{ color: r.marked && r.rate < 75 ? "var(--yd-danger)" : undefined, fontWeight: r.marked && r.rate < 75 ? 600 : undefined }}>
    {r.marked ? pct(r.rate) : "—"}
  </span>
);

export default function AttendanceReport({ canExport }) {
  const [range, setRange] = useState({ preset: "month", ...rangeFor("month") });
  const [cls, setCls] = useState("");
  const params = { from: range.from, to: range.to, ...(cls ? { class: cls } : {}) };
  const { data, error, loading, reload } = useReport("attendance", params);
  const t = data?.totals;
  const dl = table => (canExport ? { section: "attendance", table, params } : undefined);

  return (
    <div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} />
        <Select aria-label="Class" style={{ width: 180 }} value={cls} onChange={e => setCls(e.target.value)}
          options={[{ value: "", label: "Every class" }, ...(data?.classes || []).map(c => ({ value: c, label: c }))]} />
      </div>
      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Attendance" value={t ? pct(t.rate) : "—"} loading={loading} comparison={t ? `${num(t.present + t.late)} of ${num(t.marked)} marks` : undefined} />
        <KpiCard label="School days" value={t ? num(t.schoolDays) : "—"} loading={loading} comparison={data ? `${fmtDate(data.from)} – ${fmtDate(data.to)}` : undefined} />
        <KpiCard label="Late arrivals" value={t ? num(t.late) : "—"} loading={loading} />
        <KpiCard label={t ? `Children below ${t.minAttendance}%` : "Children below minimum"} value={t ? num(t.belowMinimum) : "—"} loading={loading} comparison={t ? `of ${num(t.students)} children` : undefined} />
      </KpiRow>

      <div style={{ margin: "16px 0" }}>
        <BarChart
          title="Day by day" subtitle="Children marked present, late and absent"
          loading={loading} height={260} stacked
          data={(data?.byDay || []).map(d => ({ ...d, day: fmtDate(d.date) }))}
          xKey="day"
          series={[
            { key: "present", label: "Present" },
            { key: "late", label: "Late" },
            { key: "absent", label: "Absent" },
          ]}
        />
      </div>

      {data && (
        <>
          <ReportTable
            title="By class" download={dl("classes")}
            rows={data.byClass}
            columns={[
              { key: "class", label: "Class" },
              { key: "students", label: "Children", align: "right", render: r => num(r.students) },
              { key: "present", label: "Present", align: "right", render: r => num(r.present) },
              { key: "late", label: "Late", align: "right", render: r => num(r.late) },
              { key: "absent", label: "Absent", align: "right", render: r => num(r.absent) },
              { key: "rate", label: "Attendance", align: "right", render: rateCell },
            ]}
          />
          <ReportTable
            title="By child" subtitle="Below 75% is shown in red. Children never marked in the period show a dash."
            download={dl("students")} rows={data.byStudent}
            initialSort={{ key: "rate", dir: "asc" }}
            columns={[
              { key: "studentName", label: "Child", render: r => <span style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{r.studentName || r.studentId}</span> },
              { key: "class", label: "Class" },
              { key: "marked", label: "Days marked", align: "right", render: r => num(r.marked) },
              { key: "present", label: "Present", align: "right", render: r => num(r.present) },
              { key: "late", label: "Late", align: "right", render: r => num(r.late) },
              { key: "absent", label: "Absent", align: "right", render: r => num(r.absent) },
              { key: "rate", label: "Attendance", align: "right", render: rateCell, sort: r => (r.marked ? r.rate : 101) },
            ]}
          />
          <p style={muted}>Days with no marks at all (weekends, holidays) are left out.</p>
        </>
      )}
    </div>
  );
}
