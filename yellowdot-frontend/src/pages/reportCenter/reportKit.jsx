/**
 * reportKit.jsx — the components every Report Center section shares: period
 * pickers, an error line, and a sortable table that can download itself as
 * CSV (the server builds the file, so it matches the table exactly).
 */
import { useMemo, useState } from "react";
import { Download, ArrowUp, ArrowDown } from "lucide-react";
import { Button, useToast } from "../../components/ui";
import reportCenterService, { reportError } from "../../services/reportCenterService";
import { schoolToday } from "../../utils/schoolDate";
import { RANGE_PRESETS, rangeFor, muted, card, errorBox, th, td, dateInput } from "./reportUtils";

/** Preset buttons, plus custom From/To dates. value: { preset, from, to }. */
export function RangePicker({ value, onChange, presets = RANGE_PRESETS }) {
  const set = patch => onChange({ ...value, ...patch });
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }} role="group" aria-label="Period">
      {presets.map(p => (
        <Button key={p.id} size="sm" variant={value.preset === p.id ? "primary" : "outline"}
          onClick={() => set({ preset: p.id, ...rangeFor(p.id) })}>{p.label}</Button>
      ))}
      <label style={{ ...muted, display: "flex", alignItems: "center", gap: 6, marginLeft: 6 }}>
        From <input type="date" value={value.from} max={value.to} onChange={e => e.target.value && set({ preset: "custom", from: e.target.value })} style={dateInput} />
      </label>
      <label style={{ ...muted, display: "flex", alignItems: "center", gap: 6 }}>
        To <input type="date" value={value.to} min={value.from} max={schoolToday()} onChange={e => e.target.value && set({ preset: "custom", to: e.target.value })} style={dateInput} />
      </label>
    </div>
  );
}

export function MonthPicker({ value, onChange, label = "Month" }) {
  return (
    <label style={{ ...muted, display: "flex", alignItems: "center", gap: 6 }}>
      {label}
      <input type="month" value={value} max={schoolToday().slice(0, 7)} onChange={e => e.target.value && onChange(e.target.value)} style={dateInput} />
    </label>
  );
}
export function ErrorLine({ error, onRetry }) {
  if (!error) return null;
  return <div style={errorBox} role="alert">{error} {onRetry && <Button size="xs" variant="ghost" onClick={onRetry}>Try again</Button>}</div>;
}

// ── Table ───────────────────────────────────────────────────────────────────

/**
 * A sortable table with its own CSV button.
 *   columns: [{ key, label, align?, render?(row), sort?(row) }]
 *   download: { section, table, params } — omitted when the role cannot export.
 *   rowKey(row): a unique key, when rows have no studentId/staffId/class/date of their own.
 */
export function ReportTable({ title, subtitle, columns, rows, empty = "Nothing to show for this period.", download, initialSort, maxHeight = 520, rowKey }) {
  const { show: toast } = useToast();
  const [sort, setSort] = useState(initialSort || null);
  const [busy, setBusy] = useState(false);

  const sorted = useMemo(() => {
    if (!sort) return rows || [];
    const col = columns.find(c => c.key === sort.key);
    const val = r => (col?.sort ? col.sort(r) : r[sort.key]);
    return [...(rows || [])].sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""));
      return sort.dir === "asc" ? c : -c;
    });
  }, [rows, columns, sort]);

  const toggle = key => setSort(s => (s?.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  async function onDownload() {
    setBusy(true);
    try { await reportCenterService.download(download.section, download.table, download.params); }
    catch (e) { toast(await reportError(e, "Could not download the file."), "error"); }
    finally { setBusy(false); }
  }

  return (
    <section style={{ ...card, marginBottom: 16 }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 14px", borderBottom: "1px solid var(--yd-border)" }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" }}>{title}</h3>
          {subtitle && <p style={{ ...muted, margin: "2px 0 0" }}>{subtitle}</p>}
        </div>
        {download && (
          <Button size="sm" variant="outline" leftIcon={<Download size={14} />} onClick={onDownload} disabled={busy || !rows?.length}>
            {busy ? "Preparing…" : "Download CSV"}
          </Button>
        )}
      </header>
      {!rows?.length ? (
        <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{empty}</p>
      ) : (
        <div style={{ overflow: "auto", maxHeight }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead style={{ position: "sticky", top: 0, background: "var(--yd-surface)", zIndex: 1 }}>
              <tr style={{ color: "var(--yd-text-muted)", fontSize: 12 }}>
                {columns.map(c => {
                  const active = sort?.key === c.key;
                  return (
                    <th key={c.key} style={{ ...th, textAlign: c.align || "left", cursor: "pointer" }}
                      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                      <button type="button" onClick={() => toggle(c.key)}
                        style={{ all: "unset", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                        {c.label}
                        {active && (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r, i) => (
                <tr key={rowKey ? rowKey(r) : (r.studentId || r.staffId || r.class || r.date || i)} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  {columns.map(c => (
                    <td key={c.key} style={{ ...td, textAlign: c.align || "left", fontVariantNumeric: c.align === "right" ? "tabular-nums" : undefined }}>
                      {c.render ? c.render(r) : r[c.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
