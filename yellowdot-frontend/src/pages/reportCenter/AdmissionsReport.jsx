/**
 * AdmissionsReport.jsx — how enquiries turned into admissions over a period
 * (how far families got, where they heard of us, why some were lost) and
 * who is enrolled today, by class.
 */
import { useState } from "react";
import { KpiRow, KpiCard, BarChart } from "../../components/ui";
import { ErrorLine, ReportTable, RangePicker } from "./reportKit";
import { useReport, rangeFor, grid2, pct, num } from "./reportUtils";

export default function AdmissionsReport({ canExport }) {
  const [range, setRange] = useState({ preset: "month", ...rangeFor("month") });
  const params = { from: range.from, to: range.to };
  const { data, error, loading, reload } = useReport("admissions", params);
  const f = data?.funnel;
  const dl = table => (canExport ? { section: "admissions", table, params } : undefined);
  const bars = rows => (rows || []).filter(r => r.value).sort((a, b) => b.value - a.value);

  return (
    <div>
      <div style={{ marginBottom: 16 }}><RangePicker value={range} onChange={setRange} /></div>
      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Enquiries received" value={f ? num(f.received) : "—"} loading={loading} comparison={f ? `${num(f.open)} still open` : undefined} />
        <KpiCard label="Admitted from them" value={f ? num(f.admitted) : "—"} loading={loading} comparison={f ? `${pct(f.conversion)} conversion` : undefined} />
        <KpiCard label="Admissions completed" value={f ? num(f.admittedInPeriod) : "—"} loading={loading} comparison="in the period, any enquiry" />
        <KpiCard label="Enrolled today" value={data ? num(data.totals.enrolled) : "—"} loading={loading} comparison={data ? `${num(data.totals.joined)} joined in the period` : undefined} />
      </KpiRow>
      <div style={{ height: 16 }} />

      <div style={grid2}>
        <BarChart title="How far families got" subtitle="Enquiries received in the period, by furthest stage"
          loading={loading} height={240} horizontal showLegend={false}
          data={(data?.reached || []).map(r => ({ stage: r.label, families: r.value }))}
          xKey="stage" series={[{ key: "families", label: "Families" }]} />
        <BarChart title="Where they heard of us" subtitle="Enquiries by source"
          loading={loading} height={240} horizontal showLegend={false}
          data={bars(data?.bySource).map(r => ({ source: r.label, enquiries: r.value }))}
          xKey="source" series={[{ key: "enquiries", label: "Enquiries" }]} />
        <BarChart title="Why families were lost" subtitle="Lost enquiries by reason"
          loading={loading} height={240} horizontal showLegend={false}
          data={bars(data?.lostReasons).map(r => ({ reason: r.label, families: r.value }))}
          xKey="reason" series={[{ key: "families", label: "Families" }]} />
        <BarChart title="The pipeline today" subtitle={f ? `Open enquiries by stage · ${num(f.followUpsDue)} follow-ups due or late` : undefined}
          loading={loading} height={240} horizontal showLegend={false}
          data={(data?.openByStage || []).map(r => ({ stage: r.label, enquiries: r.value }))}
          xKey="stage" series={[{ key: "enquiries", label: "Enquiries" }]} />
      </div>

      {data && (
        <>
          <ReportTable
            title="Enrolment by class" subtitle="Active children today; joined = admission date in the period"
            download={dl("enrolment")} rows={data.enrolment}
            columns={[
              { key: "class", label: "Class" },
              { key: "enrolled", label: "Enrolled", align: "right", render: r => num(r.enrolled) },
              { key: "joined", label: "Joined in period", align: "right", render: r => num(r.joined) },
            ]}
          />
          <ReportTable
            title="Enquiries by source" download={dl("sources")} rows={data.bySource}
            initialSort={{ key: "value", dir: "desc" }}
            columns={[
              { key: "label", label: "Source" },
              { key: "value", label: "Enquiries", align: "right", render: r => num(r.value) },
            ]}
          />
        </>
      )}
    </div>
  );
}
