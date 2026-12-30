/**
 * VisitorReport.jsx — the visitor register: every visit in the period, when
 * they came and left, who they were, why, who they came to see, and the
 * host's remarks. Downloads as a PDF to print or file, or as a CSV.
 *
 * A visitor still on site from a day that is over never signed out: counted
 * at the top and marked red. Remarks the host still owes are marked amber.
 * Bookings nobody came for and cancelled visits stay in the list, greyed.
 */
import { useState } from "react";
import { FileDown } from "lucide-react";
import { Button, KpiRow, KpiCard, Select, useToast } from "../../components/ui";
import reportCenterService, { reportError } from "../../services/reportCenterService";
import { ErrorLine, ReportTable, RangePicker } from "./reportKit";
import { useReport, rangeFor, fmtDate, num, muted, DAY_PRESETS } from "./reportUtils";

const sub = { fontSize: 12, color: "var(--yd-text-muted, #777)" };
const nowrap = { whiteSpace: "nowrap" };
const GREY = ["Did not come", "Cancelled", "Expected"];
const OUTCOME_TONE = { "Never signed out": "var(--yd-danger)", "On site": "#9a5b00" };

export default function VisitorReport({ canExport }) {
  const { show: toast } = useToast();
  const [range, setRange] = useState({ preset: "today", ...rangeFor("today") });
  const [type, setType] = useState("");
  const [busy, setBusy] = useState(false);
  const params = { from: range.from, to: range.to, ...(type ? { type } : {}) };
  const { data, error, loading, reload } = useReport("visitors", params);
  const t = data?.totals;

  async function downloadPdf() {
    setBusy(true);
    try { await reportCenterService.downloadVisitorPdf(params); }
    catch (e) { toast(await reportError(e, "Could not make the PDF."), "error"); }
    finally { setBusy(false); }
  }

  const grey = r => (GREY.includes(r.outcome) ? { color: "var(--yd-text-muted, #777)" } : undefined);

  return (
    <div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} presets={DAY_PRESETS} />
        <Select aria-label="Visitor type" style={{ width: 190 }} value={type} onChange={e => setType(e.target.value)}
          options={[{ value: "", label: "Every type" }, ...(data?.types || []).map(x => ({ value: x.value, label: x.label }))]} />
        {canExport && (
          <Button size="sm" variant="primary" leftIcon={<FileDown size={14} />} onClick={downloadPdf}
            disabled={busy || loading || !data?.rows?.length} style={{ marginLeft: "auto" }}>
            {busy ? "Making PDF…" : "Download PDF"}
          </Button>
        )}
      </div>
      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Visits" value={t ? num(t.visits) : "—"} loading={loading}
          comparison={t ? `${num(t.people)} ${t.people === 1 ? "person" : "people"}${t.onSite ? ` · ${num(t.onSite)} on site now` : ""}` : undefined} />
        <KpiCard label="Did not come" value={t ? num(t.didNotCome) : "—"} loading={loading}
          comparison={t ? `${num(t.cancelled)} cancelled` : undefined} />
        <KpiCard label="Remarks pending" value={t ? num(t.remarksPending) : "—"} loading={loading}
          comparison={t ? (t.remarksPending ? "marked amber below" : "every host has written them") : undefined} />
        <KpiCard label="Never signed out" value={t ? num(t.neverSignedOut) : "—"} loading={loading}
          comparison={t ? (t.neverSignedOut ? "shown in red below" : "everyone signed out") : undefined} />
      </KpiRow>

      {data && (
        <>
          <ReportTable
            title="Visitor log" subtitle="One row per visit. The PDF has the same rows, grouped by day, with the hosts' remarks."
            download={canExport ? { section: "visitors", table: "rows", params } : undefined}
            rows={data.rows}
            rowKey={r => r.id}
            empty="No visitors in this period."
            maxHeight={640}
            columns={[
              ...(data.from === data.to ? [] : [{ key: "date", label: "Date", render: r => <span style={nowrap}>{fmtDate(r.date)}</span> }]),
              { key: "inTime", label: "In", render: r => (
                <div style={{
                  borderLeft: r.neverSignedOut ? "3px solid var(--yd-danger)" : r.remarksPending ? "3px solid #ef9f27" : undefined,
                  paddingLeft: r.neverSignedOut || r.remarksPending ? 6 : 0, ...grey(r),
                }}>{r.inTime || "—"}</div>
              ) },
              { key: "outTime", label: "Out", render: r => (
                <span style={{ color: OUTCOME_TONE[r.outcome], ...grey(r), ...nowrap }}>
                  {r.outTime || (r.outcome === "On site" ? "On site" : "—")}
                </span>
              ) },
              { key: "name", label: "Visitor", render: r => (
                <div style={{ ...nowrap, ...grey(r) }}>
                  <div style={{ fontWeight: 600, color: GREY.includes(r.outcome) ? undefined : "var(--yd-charcoal)", textDecoration: r.outcome === "Cancelled" ? "line-through" : undefined }}>{r.name}</div>
                  {r.company && <div style={sub}>{r.company}</div>}
                </div>
              ) },
              { key: "type", label: "Type", render: r => <span style={{ ...nowrap, ...grey(r) }}>{r.type}</span> },
              { key: "purpose", label: "Purpose", render: r => (
                <div style={{ minWidth: 220, maxWidth: 340, ...grey(r) }}>
                  <div>{r.purpose}</div>
                  {GREY.includes(r.outcome) && <div style={sub}>{r.outcome}{r.expectedTime ? ` · booked ${r.expectedTime}` : ""}</div>}
                  {r.remarks && <div style={sub}>Remarks{r.remarksBy ? ` (${r.remarksBy})` : ""}: {r.remarks}</div>}
                </div>
              ) },
              { key: "hostName", label: "To see", render: r => <span style={{ ...nowrap, ...grey(r) }}>{r.hostName || "—"}</span> },
              { key: "partySize", label: "People", align: "right", render: r => <span style={grey(r)}>{r.partySize}</span> },
              { key: "badgeNumber", label: "Badge", render: r => <span style={grey(r)}>{r.badgeNumber}</span> },
              { key: "phone", label: "Phone", render: r => <span style={{ ...nowrap, ...grey(r) }}>{r.phone}</span> },
              { key: "inBy", label: "Signed in by", render: r => <span style={{ ...nowrap, ...grey(r) }}>{r.inBy || (r.bookedBy ? `Booked by ${r.bookedBy}` : "")}</span> },
              { key: "outBy", label: "Signed out by", render: r => <span style={{ ...nowrap, ...grey(r) }}>{r.outBy || (r.cancelledBy ? `Cancelled by ${r.cancelledBy}` : "")}</span> },
            ]}
          />
          <p style={muted}>
            Times are the school&apos;s local time. Remarks are written by the person visited, after the visitor leaves.
            Bookings nobody came for and cancelled visits are kept in grey, because they are part of the record.
          </p>
        </>
      )}
    </div>
  );
}
