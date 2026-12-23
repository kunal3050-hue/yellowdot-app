/**
 * WeekView.jsx — a class's week as it will run: each day's slots (or the
 * day's change), with the lesson plan activities that match each slot's
 * learning area. Display only.
 */
import { CalendarOff, Check } from "lucide-react";
import { Badge } from "../../components/ui";
import { AREA, DAYS, KIND, fmtShort, fmtTime } from "./timetableMeta";

export default function WeekView({ data, today }) {
  const days = data.days.filter(d => d.day !== "sat" || d.slots.length || d.change);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
      {days.map(d => {
        const isToday = d.date === today;
        const label = DAYS.find(x => x.id === d.day)?.label || d.day;
        return (
          <section key={d.day} style={{ ...col, borderColor: isToday ? "var(--yd-yellow-500, #F5B800)" : "var(--yd-border)" }}>
            <header style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 8 }}>
              <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>{label}</strong>
              <span style={muted}>{fmtShort(d.date)}</span>
              {isToday && <Badge variant="yellow">Today</Badge>}
            </header>
            {d.change && (
              <div style={{ marginBottom: 8 }}>
                <Badge variant={d.closed ? "danger" : "warn"} dot>
                  {d.change.reason}{d.change.wholeSchool ? " · whole school" : ""}
                </Badge>
              </div>
            )}
            {d.closed ? (
              <div style={{ ...muted, display: "flex", alignItems: "center", gap: 6, padding: "12px 0" }}><CalendarOff size={15} /> School closed</div>
            ) : d.slots.length === 0 ? (
              <p style={{ ...muted, padding: "12px 0" }}>Nothing scheduled.</p>
            ) : (
              <ol style={list}>
                {d.slots.map(s => {
                  const kind = KIND[s.kind] || KIND.other;
                  const area = AREA[s.learningArea];
                  return (
                    <li key={s.id} style={{ ...slot, borderLeftColor: kind.color }}>
                      <div style={muted}>{fmtTime(s.start)} – {fmtTime(s.end)}</div>
                      <div style={{ fontWeight: 600, fontSize: 13, color: "var(--yd-charcoal)" }}>{kind.emoji} {s.title}</div>
                      {area && <div style={{ ...muted, color: area.color }}>{area.emoji} {area.label}</div>}
                      {s.note && <div style={muted}>{s.note}</div>}
                      {s.lessons?.length > 0 && <Lessons items={s.lessons} />}
                    </li>
                  );
                })}
              </ol>
            )}
            {d.otherLessons?.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <div style={smallCaps}>Also planned</div>
                <Lessons items={d.otherLessons} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Lessons({ items }) {
  return (
    <ul style={{ listStyle: "none", margin: "4px 0 0", padding: 0, display: "grid", gap: 2 }}>
      {items.map(i => (
        <li key={i.id} style={{ fontSize: 12, color: "var(--yd-text-soft)", display: "flex", gap: 4, alignItems: "center" }}>
          {i.done ? <Check size={12} color="var(--yd-success)" /> : <span style={{ width: 12, textAlign: "center" }}>•</span>}
          <span style={{ textDecoration: i.done ? "line-through" : "none" }}>{i.title}</span>
        </li>
      ))}
    </ul>
  );
}

const muted     = { color: "var(--yd-text-muted)", fontSize: 12, margin: 0 };
const smallCaps = { fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--yd-text-muted)" };
const col       = { border: "1.5px solid var(--yd-border)", borderRadius: 12, padding: 10, background: "var(--yd-surface)" };
const list      = { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 };
const slot      = { borderLeft: "3px solid", borderRadius: 6, padding: "4px 8px", background: "var(--yd-bg-sunken, #f7f5f0)" };
