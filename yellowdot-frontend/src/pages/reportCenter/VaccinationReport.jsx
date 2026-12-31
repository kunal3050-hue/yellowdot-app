/**
 * VaccinationReport.jsx — Vaccination & growth as of today: every overdue
 * dose, parent reports waiting to be verified, and children whose latest
 * weight is outside the WHO 3rd–97th percentile. The same figures as the
 * Vaccination & growth page.
 */
import { KpiRow, KpiCard } from "../../components/ui";
import { ErrorLine, ReportTable } from "./reportKit";
import { useReport, num, fmtDate } from "./reportUtils";

export default function VaccinationReport({ canExport }) {
  const { data, error, loading, reload } = useReport("vaccination", {});
  const t = data?.totals;
  const dl = table => (canExport ? { section: "vaccination", table, params: {} } : undefined);

  return (
    <div>
      <ErrorLine error={error} onRetry={reload} />
      <KpiRow maxWidth={1100}>
        <KpiCard label="Children with overdue vaccines" value={t ? num(t.childrenOverdue) : "—"} loading={loading}
          comparison={t ? `of ${num(t.children)} children` : undefined} />
        <KpiCard label="Overdue doses" value={t ? num(t.overdueDoses) : "—"} loading={loading} />
        <KpiCard label="Parent reports to verify" value={t ? num(t.toVerify) : "—"} loading={loading} />
        <KpiCard label="Growth flags" value={t ? num(t.flagged) : "—"} loading={loading}
          comparison={t ? `${num(t.measured)} children measured` : undefined} />
      </KpiRow>
      <div style={{ height: 16 }} />

      {data && (
        <>
          <ReportTable
            title="Overdue vaccines" subtitle="More than four weeks past the due date and not recorded"
            download={dl("overdue")} rows={data.overdue}
            columns={[
              { key: "child", label: "Child" }, { key: "className", label: "Class" },
              { key: "vaccine", label: "Vaccine" }, { key: "dueDate", label: "Due", render: r => fmtDate(r.dueDate) },
            ]}
          />
          <ReportTable
            title="Parent reports to verify" subtitle="Check against the vaccination card"
            download={dl("toVerify")} rows={data.toVerify}
            columns={[
              { key: "child", label: "Child" }, { key: "className", label: "Class" }, { key: "vaccine", label: "Vaccine" },
              { key: "givenOn", label: "Given on", render: r => fmtDate(r.givenOn) },
              { key: "reportedBy", label: "Reported by" }, { key: "photo", label: "Card photo" },
            ]}
          />
          <ReportTable
            title="Growth flags" subtitle="Latest weight below the 3rd or above the 97th WHO percentile. Not shown to parents."
            download={dl("flags")} rows={data.flags}
            columns={[
              { key: "child", label: "Child" }, { key: "className", label: "Class" },
              { key: "date", label: "Measured", render: r => fmtDate(r.date) },
              { key: "heightCm", label: "Height (cm)", align: "right" },
              { key: "weightKg", label: "Weight (kg)", align: "right" },
              { key: "weightPercentile", label: "Weight percentile", align: "right" },
              { key: "flag", label: "Flag" },
            ]}
          />
        </>
      )}
    </div>
  );
}
