/**
 * ChecklistsReport.jsx — staff checklist completion over a period: by
 * checklist, by person, and every list with its status. The same numbers
 * as the History tab on the Checklists page.
 */
import { useState } from "react";
import { KpiRow, KpiCard } from "../../components/ui";
import { ErrorLine, ReportTable, RangePicker } from "./reportKit";
import { useReport, rangeFor, pct, num, fmtDate } from "./reportUtils";

const counts = [
  { key: "total",   label: "Lists",       align: "right", render: r => num(r.total) },
  { key: "done",    label: "On time",     align: "right", render: r => num(r.done) },
  { key: "late",    label: "Late",        align: "right", render: r => num(r.late) },
  { key: "overdue", label: "Overdue",     align: "right", render: r => num(r.overdue) },
  { key: "missed",  label: "Missed",      align: "right", render: r => num(r.missed) },
  { key: "rate",    label: "Completed %", align: "right", render: r => pct(r.rate) },
  { key: "onTimeRate", label: "On time %", align: "right", render: r => pct(r.onTimeRate) },
];

export default function ChecklistsReport({ canExport }) {
  const [range, setRange] = useState({ preset: "month", ...rangeFor("month") });
  const params = { from: range.from, to: range.to };
  const { data, error, loading, reload } = useReport("checklists", params);
  const t = data?.totals;
  const dl = table => (canExport ? { section: "checklists", table, params } : undefined);

  return (
    <div>
      <div style={{ marginBottom: 16 }}><RangePicker value={range} onChange={setRange} /></div>
      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Lists due" value={t ? num(t.total) : "—"} loading={loading} comparison={t ? `${num(t.open)} not due yet` : undefined} />
        <KpiCard label="Completed" value={t ? pct(t.rate) : "—"} loading={loading} comparison={t ? `${num(t.done + t.late)} lists` : undefined} />
        <KpiCard label="On time" value={t ? pct(t.onTimeRate) : "—"} loading={loading} comparison={t ? `${num(t.late)} finished late` : undefined} />
        <KpiCard label="Missed or overdue" value={t ? num(t.missed + t.overdue) : "—"} loading={loading} />
      </KpiRow>
      <div style={{ height: 16 }} />

      {data && (
        <>
          <ReportTable
            title="By checklist" subtitle="Lists not yet due are left out of the percentages"
            download={dl("checklists")} rows={data.byChecklist}
            columns={[{ key: "title", label: "Checklist" }, { key: "kindLabel", label: "Kind" }, ...counts]}
          />
          <ReportTable
            title="By person" subtitle="A shared list counts for whoever ticked it"
            download={dl("people")} rows={data.byPerson} initialSort={{ key: "rate", dir: "asc" }}
            columns={[{ key: "name", label: "Name" }, ...counts]}
          />
          <ReportTable
            title="Every list" download={dl("runs")} rows={data.runs}
            columns={[
              { key: "dueDate", label: "Due", render: r => `${fmtDate(r.dueDate)}${r.dueTime ? ` ${r.dueTime}` : ""}` },
              { key: "title", label: "Checklist" },
              { key: "people", label: "Assigned to" },
              { key: "done", label: "Items", align: "right", render: r => `${r.done} / ${r.total}` },
              { key: "state", label: "Status" },
            ]}
          />
        </>
      )}
    </div>
  );
}
