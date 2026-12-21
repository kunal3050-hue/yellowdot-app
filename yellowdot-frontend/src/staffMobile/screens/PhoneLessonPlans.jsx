/**
 * PhoneLessonPlans.jsx — Lesson Plans as a phone screen: one class's
 * activities for a day of the week, ticked off as they are done in class.
 * Weeks are planned on a computer. Display only; pages/lessonPlans/LessonPlans.jsx
 * owns the data and actions.
 */
import { useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Chip, Empty, GhostList, PhoneTools, Problem } from "../components/PhoneUI";
import { AREA, DAYS, addDays, dateOfDay, dayKeyOf, fmtShort, weekLabel } from "../../pages/lessonPlans/lessonMeta";

export default function PhoneLessonPlans({ classes, classId, onClass, week, today, onWeek, plan, frame, loading, error, onRetry, onToggle }) {
  const [day, setDay] = useState(() => (today && dayKeyOf(today)) || "mon");
  const list = plan?.days?.[day] || [];
  const done = list.filter(i => i.done).length;

  return (
    <div className="pu">
      <PhoneTools>
        {classes.length > 1 && (
          <select className="pu-chip pu-chip--class pu-chip--set" value={classId} onChange={e => onClass(e.target.value)} aria-label="Class">
            {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {DAYS.filter(d => d.id !== "sat" || (plan?.days?.sat || []).length).map(d => (
          <Chip key={d.id} label={dateOfDay(week || today || "2000-01-03", d.id) === today ? `${d.short} · today` : d.short}
            count={plan?.days?.[d.id]?.length || null} active={day === d.id} onClick={() => setDay(d.id)} />
        ))}
      </PhoneTools>

      {week && (
        <div className="pu-body" style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 0 }}>
          <button className="pu-more" onClick={() => onWeek(addDays(week, -7))} aria-label="Previous week"><ChevronLeft size={18} /></button>
          <div style={{ flex: 1, textAlign: "center" }}>
            <b>{weekLabel(week)}</b>
            {(plan?.theme || frame?.theme) && (
              <div style={{ fontSize: 13, color: "var(--yd-text-muted)" }}>{plan?.theme || frame?.theme}</div>
            )}
          </div>
          <button className="pu-more" onClick={() => onWeek(addDays(week, 7))} aria-label="Next week"><ChevronRight size={18} /></button>
        </div>
      )}

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : list.length === 0 ? (
        <Empty>
          <p>Nothing planned for {DAYS.find(d => d.id === day)?.label}{week ? `, ${fmtShort(dateOfDay(week, day))}` : ""}.</p>
          <p>Weeks are planned on a computer.</p>
        </Empty>
      ) : (
        <>
          <p className="pu-meta" style={{ padding: "8px 16px 0" }}>{done} of {list.length} done{plan?.shared ? " · parents can see this week" : ""}</p>
          <ul className="pu-list">
            {list.map(it => {
              const area = AREA[it.learningArea];
              return (
                <li key={it.id} className="pu-row">
                  <button className="pu-open" onClick={() => onToggle(it)} aria-pressed={!!it.done}
                    aria-label={`${it.done ? "Untick" : "Tick"} ${it.title}`}>
                    <span aria-hidden="true" style={{
                      width: 32, height: 32, borderRadius: 10, display: "grid", placeItems: "center", flex: "0 0 auto",
                      border: `2px solid ${it.done ? "var(--yd-success)" : "var(--yd-border)"}`,
                      background: it.done ? "var(--yd-success)" : "var(--yd-surface)", color: "#fff",
                    }}>{it.done && <Check size={18} strokeWidth={3} />}</span>
                    <span className="pu-info">
                      <span className="pu-name" style={{ textDecoration: it.done ? "line-through" : "none" }}>{it.title}</span>
                      <span className="pu-meta">{area ? `${area.emoji} ${area.label}` : "Other"}{it.durationMins ? ` · ${it.durationMins} min` : ""}</span>
                      {it.note && <span className="pu-meta">{it.note}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
