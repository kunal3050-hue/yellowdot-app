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
import { AREA, DAYS, addDays, dateOfDay, dayKeyOf } from "../../../pages/lessonPlans/lessonMeta";
import { formatDate } from "../../../i18n/format";
import { labelFor } from "../../../i18n/values";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n";

// Dates in the reader's language. Plan dates are calendar days, so read as UTC.
const utc = iso => new Date(`${iso}T00:00:00Z`);
const fmtShort = iso => formatDate(utc(iso), { day: "numeric", month: "short", timeZone: "UTC" });
/** "21 – 26 Dec 2026" */
function weekLabel(week) {
  const end = addDays(week, 5);
  const sameMonth = week.slice(0, 7) === end.slice(0, 7);
  const a = formatDate(utc(week), sameMonth ? { day: "numeric", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
  return `${a} – ${formatDate(utc(end), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`;
}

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
  const { t } = useTranslation("parent");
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
    catch (e) { setError(errorText(e, i18n.t("parent:lessons.loadFailed"))); }
    finally { setLoading(false); }
  }, [activeId, week]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const child = children.find(c => c.studentId === activeId);
  const first = child?.studentName ? child.studentName.split(" ")[0] : t("medication.yourChild");
  const plan = data?.plan;
  const isThisWeek = !!data && data.today >= data.week && data.today <= dateOfDay(data.week, "sat");
  const todayKey = isThisWeek ? dayKeyOf(data.today) : "";
  const days = plan ? DAYS.filter(d => d.id !== "sat" || plan.days.sat.length) : [];

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("lessons.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          {t("lessons.subtitle", { name: first })} 📚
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
          <NavButton label={t("lessons.prevWeek")} onClick={() => setWeek(data.prevWeek)}>‹</NavButton>
          <div style={{ flex: 1, textAlign: "center" }}>
            <div style={{ fontWeight: 700, color: colors.text.primary }}>{isThisWeek ? t("lessons.thisWeek") : weekLabel(data.week)}</div>
            {isThisWeek && <div style={{ ...typography.caption, color: colors.text.muted }}>{weekLabel(data.week)}</div>}
          </div>
          <NavButton label={t("lessons.nextWeek")} onClick={() => setWeek(data.nextWeek)}>›</NavButton>
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button onClick={load} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>{t("common:actions.retry")}</button>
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
                  {t("lessons.thisMonth")}: <strong>{data.monthTheme}</strong>
                </div>
              )}
              {plan?.goals && <p style={{ fontSize: 14, color: colors.text.onYellow, margin: `${spacing.sm}px 0 0`, whiteSpace: "pre-line" }}>{plan.goals}</p>}
            </Card>
          )}

          {!plan ? (
            <Card style={{ textAlign: "center" }}>
              <div style={{ fontSize: 32 }} aria-hidden="true">🗓️</div>
              <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>
                {t("lessons.empty")}
              </p>
            </Card>
          ) : (
            <>
              <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>
                {t("lessons.progress", { className: plan.className, done: plan.counts.done, total: plan.counts.total })}
              </p>
              {days.map(d => {
                const list = plan.days[d.id];
                const isToday = d.id === todayKey;
                return (
                  <section key={d.id} aria-label={labelFor("day", d.id, d.label)}>
                    <h2 style={{ ...typography.title, color: colors.text.primary, margin: `0 0 ${spacing.sm}px`, display: "flex", gap: spacing.sm, alignItems: "baseline" }}>
                      {labelFor("day", d.id, d.label)}
                      <span style={{ ...typography.caption, color: colors.text.muted, fontWeight: 500 }}>{fmtShort(dateOfDay(data.week, d.id))}</span>
                      {isToday && <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: radius.pill, background: colors.yellow100, color: colors.text.onYellow }}>{t("common:time.today")}</span>}
                    </h2>
                    {list.length === 0 ? (
                      <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>{t("lessons.freePlay")}</p>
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
                                  <div style={{ fontSize: 12, color: colors.text.muted, marginTop: 2 }}>{area ? labelFor("area", it.learningArea, area.label) : t("lessons.activity")}</div>
                                  {it.objective && <p style={{ fontSize: 14, color: colors.text.secondary, margin: `${spacing.xs}px 0 0` }}>{it.objective}</p>}
                                </div>
                                {it.done && (
                                  <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: radius.pill, background: colors.successSoft, color: colors.successStrong, whiteSpace: "nowrap" }}>{t("lessons.done")}</span>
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
                {t("lessons.askAtHome", { name: first })}
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
