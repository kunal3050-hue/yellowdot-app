/**
 * LessonPlans.jsx — Parent Module · This week's learning
 * ────────────────────────────────────────────────────────────────────────────
 * The week's plan for the child's class, once a teacher has shared it: the
 * theme, the month's theme, and each day's activities with what the children
 * practise and whether it has been done. Earlier and later weeks are a tap away.
 *
 * /parent-lessons?week=<Monday>&child=<studentId> (the notification's link)
 * opens that week for that child.
 *
 * Reads /api/parent/lesson-plans (ownership-scoped). Theme tokens only.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import useParentProfile from "../hooks/useParentProfile";
import { getLessonPlan } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { AREA, DAYS, dateOfDay, dayKeyOf, fmtShort, weekLabel } from "../../../pages/lessonPlans/lessonMeta";

const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

function Card({ children, style }) {
  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</div>
  );
}

function NavButton({ children, onClick, label }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} style={{
      minWidth: 44, minHeight: 44, borderRadius: radius.pill, border: `1px solid ${colors.surface.border}`,
      background: colors.surface.card, color: colors.text.primary, fontSize: 18, cursor: "pointer",
    }}>{children}</button>
  );
}

export default function LessonPlans() {
  const { children } = useParentProfile();
  const [params, setParams] = useSearchParams();
  const [activeId, setActiveId] = useState(null);
  const [week, setWeek]         = useState(() => params.get("week") || "");
  const [data, setData]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");

  useEffect(() => {
    if (activeId || !children.length) return;
    const wanted = params.get("child");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the child once the profile has loaded
    setActiveId(children.some(c => c.studentId === wanted) ? wanted : children[0].studentId);
  }, [children, activeId, params]);

  // Drop the link's query once read, so going back shows the current week.
  useEffect(() => {
    if (params.get("week") || params.get("child")) setParams({}, { replace: true });
  }, [params, setParams]);

  const load = useCallback(async () => {
    if (!activeId) return;
    setLoading(true); setError("");
    try { setData(await getLessonPlan(activeId, week)); }
    catch (e) { setError(errorText(e, "Could not load the lesson plan.")); }
    finally { setLoading(false); }
  }, [activeId, week]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const child = children.find(c => c.studentId === activeId);
  const first = child?.studentName ? child.studentName.split(" ")[0] : "your child";
  const plan = data?.plan;
  const isThisWeek = !!data && data.today >= data.week && data.today <= dateOfDay(data.week, "sat");
  const todayKey = isThisWeek ? dayKeyOf(data.today) : "";
  const days = plan ? DAYS.filter(d => d.id !== "sat" || plan.days.sat.length) : [];

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>Learning this week</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          What {first} is exploring at school 📚
        </p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => {
            const sel = c.studentId === activeId;
            return (
              <button key={c.studentId} onClick={() => setActiveId(c.studentId)} style={{
                padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14,
                border: `1.5px solid ${sel ? colors.yellow500 : colors.surface.border}`,
                background: sel ? colors.yellow100 : colors.surface.card,
                color: sel ? colors.text.onYellow : colors.text.secondary, fontWeight: sel ? 700 : 500,
              }}>{(c.studentName || c.studentId).split(" ")[0]}</button>
            );
          })}
        </div>
      )}

      {data && (
        <div style={{ display: "flex", alignItems: "center", gap: spacing.sm }}>
          <NavButton label="Previous week" onClick={() => setWeek(data.prevWeek)}>‹</NavButton>
          <div style={{ flex: 1, textAlign: "center" }}>
            <div style={{ fontWeight: 700, color: colors.text.primary }}>{isThisWeek ? "This week" : weekLabel(data.week)}</div>
            {isThisWeek && <div style={{ ...typography.caption, color: colors.text.muted }}>{weekLabel(data.week)}</div>}
          </div>
          <NavButton label="Next week" onClick={() => setWeek(data.nextWeek)}>›</NavButton>
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button onClick={load} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>Try again</button>
        </div>
      )}

      {loading && !data ? (
        <div style={{ height: 120, borderRadius: radius.card, background: colors.gray100 }} />
      ) : data && (
        <>
          {(plan?.theme || data.monthTheme) && (
            <Card style={{ background: colors.yellow100, borderColor: colors.yellow500 }}>
              {plan?.theme && <div style={{ fontSize: 20, fontWeight: 800, color: colors.text.onYellow }}>{plan.theme}</div>}
              {data.monthTheme && (
                <div style={{ fontSize: 14, color: colors.text.onYellow, marginTop: plan?.theme ? spacing.xs : 0 }}>
                  This month: <strong>{data.monthTheme}</strong>
                </div>
              )}
              {plan?.goals && <p style={{ fontSize: 14, color: colors.text.onYellow, margin: `${spacing.sm}px 0 0`, whiteSpace: "pre-line" }}>{plan.goals}</p>}
            </Card>
          )}

          {!plan ? (
            <Card style={{ textAlign: "center" }}>
              <div style={{ fontSize: 32 }} aria-hidden="true">🗓️</div>
              <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>
                The teachers have not shared a plan for this week yet. You will get a notification when they do.
              </p>
            </Card>
          ) : (
            <>
              <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>
                {plan.className} · {plan.counts.done} of {plan.counts.total} activities done so far
              </p>
              {days.map(d => {
                const list = plan.days[d.id];
                const isToday = d.id === todayKey;
                return (
                  <section key={d.id} aria-label={d.label}>
                    <h2 style={{ ...typography.title, color: colors.text.primary, margin: `0 0 ${spacing.sm}px`, display: "flex", gap: spacing.sm, alignItems: "baseline" }}>
                      {d.label}
                      <span style={{ ...typography.caption, color: colors.text.muted, fontWeight: 500 }}>{fmtShort(dateOfDay(data.week, d.id))}</span>
                      {isToday && <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: radius.pill, background: colors.yellow100, color: colors.text.onYellow }}>Today</span>}
                    </h2>
                    {list.length === 0 ? (
                      <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>Free play and routines.</p>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                        {list.map(it => {
                          const area = AREA[it.learningArea];
                          return (
                            <Card key={it.id} style={{ padding: spacing.md, borderLeft: `4px solid ${area?.color || colors.surface.border}` }}>
                              <div style={{ display: "flex", gap: spacing.sm, alignItems: "flex-start" }}>
                                <span style={{ fontSize: 22 }} aria-hidden="true">{area?.emoji || "⭐"}</span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontWeight: 700, fontSize: 15, color: colors.text.primary }}>{it.title}</div>
                                  <div style={{ fontSize: 12, color: colors.text.muted, marginTop: 2 }}>{area?.label || "Activity"}</div>
                                  {it.objective && <p style={{ fontSize: 14, color: colors.text.secondary, margin: `${spacing.xs}px 0 0` }}>{it.objective}</p>}
                                </div>
                                {it.done && (
                                  <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: radius.pill, background: colors.successSoft, color: colors.successStrong, whiteSpace: "nowrap" }}>✓ Done</span>
                                )}
                              </div>
                            </Card>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
              <p style={{ ...typography.caption, color: colors.text.muted, margin: 0, textAlign: "center" }}>
                Ask {first} about these at home: talking about the day helps the learning stick.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
