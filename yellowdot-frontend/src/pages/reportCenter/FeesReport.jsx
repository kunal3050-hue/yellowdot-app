/**
 * FeesReport.jsx — what was billed and collected in a month, and what is
 * owed today: how late it is, by class, and child by child.
 * The month figures follow the picker; dues are always as of today.
 */
import { useState } from "react";
import { KpiRow, KpiCard, BarChart } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import { ErrorLine, ReportTable, MonthPicker } from "./reportKit";
import { useReport, fmtDate, fmtMonth, inr, pct, num, muted } from "./reportUtils";

const AGING = [
  { key: "current", label: "Not yet due" },
  { key: "1-30",    label: "1–30 days late" },
  { key: "31-60",   label: "31–60 days late" },
  { key: "61-90",   label: "61–90 days late" },
  { key: "90+",     label: "Over 90 days late" },
];
const agingLabel = k => AGING.find(a => a.key === k)?.label || k;

export default function FeesReport({ canExport }) {
  const [period, setPeriod] = useState(schoolToday().slice(0, 7));
  const params = { period };
  const { data, error, loading, reload } = useReport("fees", params);
  const m = data?.month;
  const dl = table => (canExport ? { section: "fees", table, params } : undefined);

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <MonthPicker value={period} onChange={setPeriod} label="Billing month" />
      </div>
      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        <KpiCard label={`Billed in ${fmtMonth(period)}`} value={m ? inr(m.billed) : "—"} loading={loading} comparison={m ? `${num(m.invoices)} invoices` : undefined} />
        <KpiCard label={`Collected in ${fmtMonth(period)}`} value={m ? inr(m.collected) : "—"} loading={loading} comparison={m ? `${pct(m.collectionRate)} of billed` : undefined} />
        <KpiCard label="Owed today" value={data ? inr(data.totals.outstanding) : "—"} loading={loading} comparison={data ? `${num(data.dues.length)} children` : undefined} />
        <KpiCard label="Overdue today" value={data ? inr(data.totals.overdueAmount) : "—"} loading={loading} comparison={data ? `${num(data.totals.overdueCount)} invoices` : undefined} />
      </KpiRow>

      <div style={{ margin: "16px 0" }}>
        <BarChart
          title="How late the money owed is" subtitle={data ? `Unpaid balances as of ${fmtDate(data.asOf)}` : undefined}
          loading={loading} height={220} horizontal showLegend={false} valueFormatter={inr}
          data={data ? AGING.map(a => ({ bucket: a.label, amount: data.aging?.[a.key] || 0 })) : []}
          xKey="bucket" series={[{ key: "amount", label: "Owed" }]}
        />
      </div>

      {data && (
        <>
          <ReportTable
            title="By class" subtitle="Every invoice to date, not only this month" download={dl("classes")}
            rows={data.byClass}
            columns={[
              { key: "class", label: "Class" },
              { key: "students", label: "Children billed", align: "right", render: r => num(r.students) },
              { key: "billed", label: "Billed", align: "right", render: r => inr(r.billed) },
              { key: "paid", label: "Paid", align: "right", render: r => inr(r.paid) },
              { key: "balance", label: "Owed", align: "right", render: r => inr(r.balance) },
              { key: "overdueAmount", label: "Overdue", align: "right", render: r => inr(r.overdueAmount) },
              { key: "collectionRate", label: "Collected", align: "right", render: r => pct(r.collectionRate) },
            ]}
          />
          <ReportTable
            title="Dues by child" subtitle="Everyone with money owed, largest first" download={dl("dues")}
            rows={data.dues} empty="Nobody owes anything. 🎉"
            initialSort={{ key: "balance", dir: "desc" }}
            columns={[
              { key: "studentName", label: "Child", render: r => <span style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{r.studentName || r.studentId}</span> },
              { key: "class", label: "Class" },
              { key: "billed", label: "Billed", align: "right", render: r => inr(r.billed) },
              { key: "paid", label: "Paid", align: "right", render: r => inr(r.paid) },
              { key: "balance", label: "Owed", align: "right", render: r => <strong>{inr(r.balance)}</strong> },
              { key: "overdueAmount", label: "Overdue", align: "right", render: r => (r.overdueAmount ? <span style={{ color: "var(--yd-danger)" }}>{inr(r.overdueAmount)}</span> : "—") },
              { key: "oldestDueDate", label: "Oldest due", render: r => fmtDate(r.oldestDueDate) || "—" },
              { key: "aging", label: "Lateness", render: r => agingLabel(r.aging), sort: r => AGING.findIndex(a => a.key === r.aging) },
            ]}
          />
          <p style={muted}>To chase a payment or send a reminder, open Billing & Payments.</p>
        </>
      )}
    </div>
  );
}
