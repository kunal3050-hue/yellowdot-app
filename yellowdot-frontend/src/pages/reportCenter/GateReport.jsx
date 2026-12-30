/**
 * GateReport.jsx — the gate register log: one row per child per day, with
 * when they came in and who brought them, when they left and who collected
 * them, how that person was cleared, and which staff member recorded it.
 * Downloads as a PDF to print or file, or as a CSV.
 *
 * A child checked in and never checked out, on a day that is over, is the
 * row an audit looks for first, so it is counted at the top and marked red.
 */
import { useState } from "react";
import { FileDown } from "lucide-react";
import { Button, KpiRow, KpiCard, Select, useToast } from "../../components/ui";
import reportCenterService, { reportError } from "../../services/reportCenterService";
import { ErrorLine, ReportTable, RangePicker } from "./reportKit";
import { useReport, rangeFor, fmtDate, num, muted, DAY_PRESETS } from "./reportUtils";

const sub = { fontSize: 12, color: "var(--yd-text-muted, #777)" };
const nowrap = { whiteSpace: "nowrap" };
const two = (main, second) => (
  <div style={nowrap}>
    <div>{main || "—"}</div>
    {second && <div style={sub}>{second}</div>}
  </div>
);
const hm = m => (m === null || m === undefined ? "" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const STATUS_TONE = { Absent: "var(--yd-danger)", Late: "#9a5b00" };

export default function GateReport({ canExport }) {
  const { show: toast } = useToast();
  const [range, setRange] = useState({ preset: "today", ...rangeFor("today") });
  const [cls, setCls] = useState("");
  const [child, setChild] = useState("");
  const [busy, setBusy] = useState(false);
  const params = { from: range.from, to: range.to, ...(cls ? { class: cls } : {}), ...(child ? { studentId: child } : {}) };
  const { data, error, loading, reload } = useReport("gate", params);
  const t = data?.totals;

  // The child picker lists whoever appears in the period, in this class.
  const children = [...new Map((data?.rows || []).map(r => [r.studentId, r.studentName])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));

  async function downloadPdf() {
    setBusy(true);
    try { await reportCenterService.downloadGatePdf(params); }
    catch (e) { toast(await reportError(e, "Could not make the PDF."), "error"); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} presets={DAY_PRESETS} />
        <Select aria-label="Class" style={{ width: 160 }} value={cls} onChange={e => { setCls(e.target.value); setChild(""); }}
          options={[{ value: "", label: "Every class" }, ...(data?.classes || []).map(c => ({ value: c, label: c }))]} />
        <Select aria-label="Child" style={{ width: 190 }} value={child} onChange={e => setChild(e.target.value)}
          options={[{ value: "", label: "Every child" }, ...children.map(([id, name]) => ({ value: id, label: name }))]} />
        {canExport && (
          <Button size="sm" variant="primary" leftIcon={<FileDown size={14} />} onClick={downloadPdf}
            disabled={busy || loading || !data?.rows?.length} style={{ marginLeft: "auto" }}>
            {busy ? "Making PDF…" : "Download PDF"}
          </Button>
        )}
      </div>
      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Checked in" value={t ? num(t.checkIns) : "—"} loading={loading}
          comparison={t ? `${num(t.children)} ${t.children === 1 ? "child" : "children"} · ${num(t.days)} ${t.days === 1 ? "day" : "days"}` : undefined} />
        <KpiCard label="Checked out" value={t ? num(t.checkOuts) : "—"} loading={loading}
          comparison={t ? `${num(t.parentApproved)} with parent approval` : undefined} />
        <KpiCard label="Late" value={t ? num(t.late) : "—"} loading={loading} comparison={t ? `${num(t.absent)} absent` : undefined} />
        <KpiCard label="No check-out recorded" value={t ? num(t.noCheckout) : "—"} loading={loading}
          comparison={t ? (t.noCheckout ? "shown in red below" : "every child was checked out") : undefined} />
      </KpiRow>

      {data && (
        <>
          <ReportTable
            title="Gate log" subtitle="One row per child per day. The PDF has the same rows, grouped by day."
            download={canExport ? { section: "gate", table: "rows", params } : undefined}
            rows={data.rows}
            rowKey={r => `${r.date}|${r.studentId}`}
            empty="No one came through the gate in this period."
            maxHeight={640}
            columns={[
              // One day at a time is the usual read: the date is then in the toolbar already.
              ...(data.from === data.to ? [] : [{ key: "date", label: "Date", render: r => <span style={nowrap}>{fmtDate(r.date)}</span> }]),
              { key: "studentName", label: "Child", render: r => (
                <div style={{ borderLeft: r.noCheckout ? "3px solid var(--yd-danger)" : undefined, paddingLeft: r.noCheckout ? 6 : 0 }}>
                  <div style={{ fontWeight: 600, color: "var(--yd-charcoal)", ...nowrap }}>{r.studentName}</div>
                  {r.class && <div style={sub}>{r.class}</div>}
                </div>
              ) },
              { key: "status", label: "Status", render: r => <span style={{ color: STATUS_TONE[r.status], fontWeight: STATUS_TONE[r.status] ? 600 : undefined }}>{r.status}</span> },
              { key: "inTime", label: "In", render: r => r.inTime || "—" },
              { key: "broughtBy", label: "Brought by", render: r => (r.inTime ? two(r.broughtBy || r.inMethod, r.broughtBy ? r.broughtRelation : "") : "—") },
              { key: "outTime", label: "Out", render: r => (r.outTime || (r.noCheckout ? <span style={{ color: "var(--yd-danger)" }}>—</span> : "—")) },
              { key: "collectedBy", label: "Collected by", render: r => (r.outTime
                ? two(r.collectedBy, r.collectedRelation)
                : r.noCheckout ? <span style={{ color: "var(--yd-danger)", fontWeight: 600 }}>No check-out recorded</span> : "—") },
              { key: "cleared", label: "Cleared as", render: r => <span style={nowrap}>{r.cleared || ""}</span> },
              { key: "inBy", label: "Checked in by", render: r => <span style={nowrap}>{r.inBy || ""}</span> },
              { key: "outBy", label: "Checked out by", render: r => <span style={nowrap}>{r.outBy || ""}</span> },
              { key: "minutes", label: "At school", align: "right", render: r => hm(r.minutes), sort: r => r.minutes ?? -1 },
            ]}
          />
          <p style={muted}>
            Times are the school's local time. &quot;Cleared as&quot; says how the collector was allowed: on the child&apos;s pickup list,
            or approved by the parent that day. A badge scan names no adult, so &quot;Brought by&quot; shows the method.
          </p>
        </>
      )}
    </div>
  );
}
