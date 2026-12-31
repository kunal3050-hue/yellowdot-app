/**
 * GrowthChart.jsx — a child's weight or height against the WHO lines
 * ─────────────────────────────────────────────────────────────────────
 * The server sends the WHO percentile lines (3rd, 15th, 50th, 85th, 97th) by
 * month of age, worked out from WHO's own tables, and the child's
 * measurements with their age in months. This draws:
 *   - the 3rd–97th range lightly shaded, the 15th–85th a little darker,
 *   - the median as a dashed line,
 *   - the child's measurements as a line with dots.
 * Shared by the staff page (pages/vaccination) and the parent page.
 *
 * Props: indicator "weight" | "height", bands (array for that indicator),
 * points (measurements), labels (words, for the parent app's language).
 */
import {
  ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip,
} from "recharts";

const DEFAULT_LABELS = {
  weight: "Weight", height: "Height", kg: "kg", cm: "cm",
  ageAxis: "Age (months)", child: "Measured", median: "WHO median",
  band: "WHO 3rd–97th percentile", ageMonths: m => `${m} months`,
};

const COLORS = {
  outer:  "var(--yd-yellow-50, #FFF7D6)",
  inner:  "var(--yd-yellow-light, #FFE9A3)",
  median: "var(--yd-text-muted, #8A8A8A)",
  child:  "var(--yd-charcoal, #2B2B2B)",
  grid:   "var(--yd-border, #E5E5E5)",
};

function fmtAge(months, labels) {
  if (months == null) return "";
  const m = Math.round(months * 10) / 10;
  if (m >= 24) {
    const y = Math.floor(m / 12);
    const rest = Math.round(m - y * 12);
    return rest ? `${y}y ${rest}m` : `${y}y`;
  }
  return labels.ageMonths(Math.round(m));
}

export default function GrowthChart({ indicator, bands, points, labels: given, height = 260 }) {
  const labels = { ...DEFAULT_LABELS, ...given };
  const unit = indicator === "weight" ? labels.kg : labels.cm;
  const key = indicator === "weight" ? "weightKg" : "heightCm";
  const series = (points || [])
    .filter(p => p[key] != null && p.ageMonths != null)
    .map(p => ({ month: p.ageMonths, value: p[key], date: p.date }));

  const band = (bands || []).map(b => ({ month: b.month, outer: [b.p3, b.p97], inner: [b.p15, b.p85], median: b.p50 }));
  const months = [...band.map(b => b.month), ...series.map(s => s.month)];
  const minX = series.length ? Math.max(0, Math.floor(Math.min(...series.map(s => s.month)) - 6)) : 0;
  const maxX = months.length ? Math.ceil(Math.max(...months)) : 12;
  const shown = band.filter(b => b.month >= minX);

  const values = [
    ...shown.flatMap(b => b.outer), ...series.map(s => s.value),
  ].filter(v => typeof v === "number");
  const lo = values.length ? Math.floor(Math.min(...values) * 0.95) : 0;
  const hi = values.length ? Math.ceil(Math.max(...values) * 1.03) : 10;

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <ComposedChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
          <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" />
          <XAxis
            dataKey="month" type="number" domain={[minX, maxX]} allowDataOverflow
            tickFormatter={m => (m >= 24 && m % 12 === 0 ? `${m / 12}y` : String(m))}
            label={{ value: labels.ageAxis, position: "insideBottom", offset: -10, fontSize: 11 }}
            tick={{ fontSize: 11 }}
          />
          <YAxis domain={[lo, hi]} width={40} tick={{ fontSize: 11 }} unit="" />
          <Tooltip
            formatter={(v, name) => {
              if (Array.isArray(v)) return [`${v[0]}–${v[1]} ${unit}`, name];
              return [`${v} ${unit}`, name];
            }}
            labelFormatter={m => fmtAge(m, labels)}
          />
          {shown.length > 0 && (
            <>
              <Area data={shown} dataKey="outer" name={labels.band} stroke="none" fill={COLORS.outer} fillOpacity={1} isAnimationActive={false} activeDot={false} />
              <Area data={shown} dataKey="inner" name="WHO 15th–85th" stroke="none" fill={COLORS.inner} fillOpacity={0.9} isAnimationActive={false} activeDot={false} />
              <Line data={shown} dataKey="median" name={labels.median} stroke={COLORS.median} strokeDasharray="5 4" dot={false} strokeWidth={1.5} isAnimationActive={false} />
            </>
          )}
          <Line
            data={series} dataKey="value" name={labels.child} stroke={COLORS.child} strokeWidth={2.5}
            dot={{ r: 4, fill: COLORS.child }} isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
