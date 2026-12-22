/**
 * FunnelNumbers.jsx — how enquiries turned into admissions over a period.
 *
 * All three charts are single-series magnitudes, so each is horizontal bars
 * in one hue (no categorical palette to validate). Every bar carries its
 * label and count as text, so the bars double as the table view, and hovering
 * a bar shows its share. The funnel counts how far each family got
 * (furthest stage), so a family who toured and was then lost still counts
 * as toured.
 */
import { useCallback, useEffect, useState } from "react";
import { KpiRow, KpiCard, Button } from "../../components/ui";
import enquiryService, { enquiryError } from "../../services/enquiryService";
import { schoolToday } from "../../utils/schoolDate";
import { labelOf, addDays, fmtDate, muted, errorBox, card } from "./admissionsMeta";

const PRESETS = [
  { id: "month", label: "This month" },
  { id: "last",  label: "Last month" },
  { id: "90",    label: "Last 90 days" },
  { id: "year",  label: "This academic year" },
];

function rangeFor(id, today = schoolToday()) {
  const [y, m] = today.split("-").map(Number);
  if (id === "last") {
    const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
    const end = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
    return { from: first, to: end };
  }
  if (id === "90") return { from: addDays(today, -89), to: today };
  if (id === "year") return { from: `${m >= 4 ? y : y - 1}-04-01`, to: today };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

export default function FunnelNumbers({ meta }) {
  const [preset, setPreset] = useState("month");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setData(await enquiryService.summary(rangeFor(preset))); }
    catch (e) { setError(enquiryError(e, "Could not load the numbers.")); }
  }, [preset]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { setData(null); load(); }, [load]);

  const funnelStages = [...meta.openStages, "admitted"];
  const sources = data ? meta.sources.map(s => ({ id: s.id, label: s.label, value: data.bySource[s.id] || 0 })).filter(r => r.value).sort((a, b) => b.value - a.value) : [];
  const reasons = data ? meta.lostReasons.map(r => ({ id: r.id, label: r.label, value: data.lostReasons[r.id] || 0 })).filter(r => r.value).sort((a, b) => b.value - a.value) : [];

  return (
    <div>
      <div role="group" aria-label="Period" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
        {PRESETS.map(p => (
          <Button key={p.id} size="sm" variant={preset === p.id ? "primary" : "outline"} onClick={() => setPreset(p.id)}>{p.label}</Button>
        ))}
      </div>
      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>}

      <KpiRow maxWidth={960}>
        <KpiCard label="Enquiries received" value={data?.received ?? 0} loading={!data && !error} />
        <KpiCard label="Admitted from them" value={data?.admitted ?? 0} loading={!data && !error}
          comparison={data ? `${data.conversion}% conversion` : undefined} />
        <KpiCard label="Still open" value={data?.open ?? 0} loading={!data && !error} />
        <KpiCard label="Lost" value={data?.lost ?? 0} loading={!data && !error} />
      </KpiRow>

      {data && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14, marginTop: 16 }}>
          <Panel title="How far families got" note={`Of ${data.received} enquir${data.received === 1 ? "y" : "ies"} received ${data.from === data.to ? `on ${fmtDate(data.from)}` : `${fmtDate(data.from)} to ${fmtDate(data.to)}`}`}>
            <Bars rows={funnelStages.map(s => ({ id: s, label: labelOf(meta.stages, s), value: data.reached[s] || 0 }))}
              total={data.received} share="of enquiries" />
          </Panel>
          <Panel title="Where they heard of us" note="Enquiries received in the period">
            {sources.length ? <Bars rows={sources} total={data.received} share="of enquiries" /> : <p style={muted}>No enquiries in this period.</p>}
          </Panel>
          <Panel title="Why families were lost" note={`${data.lost} lost from this period's enquiries`}>
            {reasons.length ? <Bars rows={reasons} total={data.lost} share="of lost" /> : <p style={muted}>None lost in this period.</p>}
          </Panel>
          <Panel title="The pipeline today" note={`${data.followUpsDue} follow-up${data.followUpsDue === 1 ? "" : "s"} due today or late · ${data.admittedInPeriod} admitted in the period`}>
            <Bars rows={meta.openStages.map(s => ({ id: s, label: labelOf(meta.stages, s), value: data.openByStage[s] || 0 }))}
              total={Object.values(data.openByStage).reduce((a, b) => a + b, 0)} share="of open enquiries" />
          </Panel>
        </div>
      )}
    </div>
  );
}

function Panel({ title, note, children }) {
  return (
    <section style={{ ...card, padding: 16 }}>
      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--yd-charcoal)" }}>{title}</h3>
      <p style={{ ...muted, fontSize: 12, margin: "2px 0 12px" }}>{note}</p>
      {children}
    </section>
  );
}

/** Horizontal bars, one hue; label and count are text, hover gives the share. */
function Bars({ rows, total, share }) {
  const [hover, setHover] = useState("");
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {rows.map(r => {
        const pct = total ? Math.round((r.value / total) * 100) : 0;
        return (
          <div key={r.id}
            onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover("")}
            onFocus={() => setHover(r.id)} onBlur={() => setHover("")} tabIndex={0}
            aria-label={`${r.label}: ${r.value}, ${pct}% ${share}`}
            style={{ position: "relative", display: "grid", gridTemplateColumns: "120px 1fr 36px", alignItems: "center", gap: 10, padding: "4px 4px", borderRadius: 6, background: hover === r.id ? "var(--yd-bg-sunken)" : "transparent", outline: "none" }}>
            <span style={{ fontSize: 12, color: "var(--yd-text-soft)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
            <span style={{ height: 14, display: "block" }}>
              <span style={{ display: "block", height: "100%", width: `${(r.value / max) * 100}%`, minWidth: r.value ? 4 : 0, background: "var(--yd-yellow-dark)", borderRadius: "0 4px 4px 0" }} />
            </span>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--yd-charcoal)", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{r.value}</span>
            {hover === r.id && (
              <span role="tooltip" style={{ position: "absolute", right: 44, top: -26, background: "var(--yd-charcoal)", color: "var(--yd-surface)", fontSize: 11, padding: "3px 8px", borderRadius: 6, whiteSpace: "nowrap", pointerEvents: "none", zIndex: 2 }}>
                {r.value} · {pct}% {share}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
