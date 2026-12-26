/**
 * charts.jsx — the three graphics on the Live Dashboard.
 * Colours are CSS variables (tokens.css / liveDashboard.css), so light and
 * dark mode both work without reading tokens in JS.
 */
import {
  Area, AreaChart, Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis,
} from "recharts";
import { clock } from "./derive";

/** Attendance ring: children in today as a share of the roll. */
export function AttendanceRing({ attended, enrolled, pct }) {
  const r = 84;
  const length = 2 * Math.PI * r;
  return (
    <div
      className="ld-ring"
      role="img"
      aria-label={pct == null ? `${attended ?? "Unknown number of"} children in today` : `${attended} of ${enrolled} children in today, ${pct}%`}
    >
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <linearGradient id="ld-ring-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--ld-glow)" />
            <stop offset="100%" stopColor="var(--yd-yellow)" />
          </linearGradient>
        </defs>
        <circle className="ld-ring-track" cx="100" cy="100" r={r} />
        {pct > 0 && (
          <circle
            className="ld-ring-value" cx="100" cy="100" r={r}
            stroke="url(#ld-ring-fill)"
            strokeDasharray={length} strokeDashoffset={length * (1 - pct / 100)}
            style={{ "--ld-ring-length": length }}
          />
        )}
      </svg>
      <div className="ld-ring-label" aria-hidden="true">
        <strong>{pct == null ? attended ?? "—" : <>{pct}<small>%</small></>}</strong>
        <span>{pct == null ? "in today" : `${attended} of ${enrolled} in`}</span>
      </div>
    </div>
  );
}

function Tip({ active, payload, title, rows }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="yd-chart-tooltip">
      <div className="yd-chart-tooltip-label">{title(d)}</div>
      {rows(d).map(([name, value]) => (
        <div key={name} className="yd-chart-tooltip-row">
          <span className="yd-chart-tooltip-name">{name}</span>
          <span className="yd-chart-tooltip-value">{value}</span>
        </div>
      ))}
    </div>
  );
}

/** Children on site from the first arrival until now. */
export function OccupancyChart({ points }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={points} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="ld-occupancy" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--yd-yellow)" stopOpacity={0.38} />
            <stop offset="100%" stopColor="var(--yd-yellow)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]}
          tickCount={5} minTickGap={48} tickFormatter={clock}
          tick={{ fontSize: 11, fill: "var(--ld-hero-muted)" }} axisLine={false} tickLine={false}
        />
        <Tooltip
          cursor={{ stroke: "var(--ld-hero-line)" }}
          content={<Tip title={(d) => clock(d.t)} rows={(d) => [["On site", d.count]]} />}
        />
        <Area
          type="stepAfter" dataKey="count" stroke="var(--yd-yellow)" strokeWidth={2}
          fill="url(#ld-occupancy)" activeDot={{ r: 4, stroke: "var(--ld-hero-bg)", strokeWidth: 2 }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Children who attended, per day. Today is the highlighted column. */
export function WeekChart({ days }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={days} margin={{ top: 22, right: 4, left: 4, bottom: 0 }}>
        <XAxis
          dataKey="label" interval={0} axisLine={{ stroke: "var(--yd-border)" }} tickLine={false}
          tick={{ fontSize: 12, fill: "var(--yd-text-soft)" }}
        />
        <Tooltip
          cursor={{ fill: "var(--yd-soft)" }}
          content={(
            <Tip
              title={(d) => d.full}
              rows={(d) => (d.attended == null
                ? [["Attendance", "Not recorded"]]
                : [["Came in", d.attended], ["Of which late", d.late], ["Marked absent", d.absent]])}
            />
          )}
        />
        <Bar dataKey="attended" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
          {days.map((d) => <Cell key={d.date} fill={d.isToday ? "var(--yd-yellow)" : "var(--ld-bar-past)"} />)}
          <LabelList dataKey="attended" position="top" style={{ fontSize: 12, fontWeight: 700, fill: "var(--yd-text)" }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
