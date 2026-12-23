/**
 * Timetable.jsx — Parent Module · My child's day
 * ────────────────────────────────────────────────────────────────────────────
 * The schedule of the child's class for each day of the week: the usual
 * timetable, or that date's change (a holiday, a sports day). Under each slot,
 * the lesson plan activities for it once the teacher has shared the week.
 *
 * Reads /api/parent/timetable (ownership-scoped). Theme tokens only.
 */
import { useCallback, useEffect, useState } from "react";
import useParentProfile from "../hooks/useParentProfile";
import { getTimetable } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { AREA, DAYS, KIND, addDays, currentSlot, dayKeyOf, fmtTime, nowMinutes } from "../../../pages/timetable/timetableMeta";
import { formatDate } from "../../../i18n/format";
import { labelFor } from "../../../i18n/values";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n";

const utc = iso => new Date(`${iso}T00:00:00Z`);
const fmt = (iso, opts) => formatDate(utc(iso), { ...opts, timeZone: "UTC" });
function weekLabel(week) {
  const end = addDays(week, 5);
  const a = fmt(week, week.slice(0, 7) === end.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "short" });
  return `${a} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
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

function Pill({ selected, onClick, children, alert }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} style={{
      padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14, minHeight: 40,
      border: `1.5px solid ${selected ? colors.yellow500 : alert ? colors.dangerBorder : colors.surface.border}`,
      background: selected ? colors.yellow100 : colors.surface.card,
      color: selected ? colors.text.onYellow : colors.text.secondary, fontWeight: selected ? 700 : 500,
    }}>{children}</button>
  );
}

export default function Timetable() {
  const { t } = useTranslation("parent");
  const { children, loading: profileLoading } = useParentProfile();
  const [activeId, setActiveId] = useState(null);
  const [week, setWeek]         = useState("");
  const [day, setDay]           = useState("");
  const [data, setData]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [now, setNow]           = useState(nowMinutes);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the first child once the profile has loaded
    if (!activeId && children.length) setActiveId(children[0].studentId);
  }, [children, activeId]);

  useEffect(() => { const id = setInterval(() => setNow(nowMinutes()), 60_000); return () => clearInterval(id); }, []);

  const load = useCallback(async () => {
    if (!activeId) return;
    setLoading(true); setError("");
    try {
      const d = await getTimetable(activeId, week);
      setData(d);
      const inWeek = d.week && d.today >= d.week && d.today <= addDays(d.week, 5);
      setDay(inWeek ? dayKeyOf(d.today) : "mon");
    } catch (e) { setError(errorText(e, i18n.t("parent:timetable.loadFailed"))); }
    finally { setLoading(false); }
  }, [activeId, week]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const child = children.find(c => c.studentId === activeId);
  const first = child?.studentName ? child.studentName.split(" ")[0] : t("medication.yourChild");
  const days = (data?.days || []).filter(d => d.day !== "sat" || d.slots.length || d.change);
  const row = data?.days?.find(d => d.day === day);
  const running = row && row.date === data.today ? currentSlot(row.slots, now) : null;

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("timetable.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          {t("timetable.subtitle", { name: first })} 🕘
        </p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => (
            <Pill key={c.studentId} selected={c.studentId === activeId} onClick={() => { setActiveId(c.studentId); setWeek(""); }}>
              {(c.studentName || c.studentId).split(" ")[0]}
            </Pill>
          ))}
        </div>
      )}

      {data?.week && (
        <div style={{ display: "flex", alignItems: "center", gap: spacing.sm }}>
          <NavButton label={t("timetable.prevWeek")} onClick={() => setWeek(data.prevWeek)}>‹</NavButton>
          <div style={{ flex: 1, textAlign: "center", fontWeight: 700, color: colors.text.primary }}>{weekLabel(data.week)}</div>
          <NavButton label={t("timetable.nextWeek")} onClick={() => setWeek(data.nextWeek)}>›</NavButton>
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button onClick={load} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>{t("common:actions.retry")}</button>
        </div>
      )}

      {!profileLoading && !children.length ? (
        <Card style={{ textAlign: "center" }}>
          <p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>{t("timetable.empty")}</p>
        </Card>
      ) : loading && !data ? (
        <div style={{ height: 120, borderRadius: radius.card, background: colors.gray100 }} />
      ) : data && (!data.week || !data.hasTemplate && !days.some(d => d.change)) ? (
        <Card style={{ textAlign: "center" }}>
          <div style={{ fontSize: 32 }} aria-hidden="true">🕘</div>
          <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>{t("timetable.empty")}</p>
        </Card>
      ) : data && (
        <>
          <div style={{ display: "flex", gap: spacing.xs, overflowX: "auto", paddingBottom: 2 }}>
            {days.map(d => (
              <Pill key={d.day} selected={d.day === day} alert={!!d.change} onClick={() => setDay(d.day)}>
                {fmt(d.date, { weekday: "short" })} {fmt(d.date, { day: "numeric" })}
                {d.date === data.today ? ` · ${t("common:time.today")}` : ""}
              </Pill>
            ))}
          </div>

          {row?.change && (
            <Card style={{ padding: spacing.md, background: row.closed ? colors.dangerSoft : colors.yellow100, borderColor: row.closed ? colors.dangerBorder : colors.yellow500 }}>
              <strong style={{ color: row.closed ? colors.dangerStrong : colors.text.onYellow }}>
                {row.closed ? t("timetable.closed", { reason: row.change.reason }) : t("timetable.changed", { reason: row.change.reason })}
              </strong>
            </Card>
          )}

          {row && !row.closed && (row.slots.length === 0 ? (
            <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>{t("timetable.nothing", { day: labelFor("day", row.day, DAYS.find(x => x.id === row.day)?.label) })}</p>
          ) : (
            <section aria-label={labelFor("day", row.day, DAYS.find(x => x.id === row.day)?.label)} style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
              {row.slots.map(s => {
                const kind = KIND[s.kind] || KIND.other;
                const area = AREA[s.learningArea];
                const on = running?.id === s.id;
                return (
                  <Card key={s.id} style={{ padding: spacing.md, borderLeft: `4px solid ${kind.color}`, ...(on ? { background: colors.yellow100 } : {}) }}>
                    <div style={{ display: "flex", gap: spacing.md, alignItems: "flex-start" }}>
                      <div style={{ width: 58, flex: "0 0 auto", fontSize: 13, fontWeight: 700, color: colors.text.muted, lineHeight: 1.4 }}>
                        {fmtTime(s.start)}<br />{fmtTime(s.end)}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 15, color: colors.text.primary }}>
                          <span aria-hidden="true">{kind.emoji}</span> {s.title}
                          {on && <span style={{ marginLeft: 8, fontSize: 12, color: colors.successStrong }}>● {t("timetable.now")}</span>}
                        </div>
                        <div style={{ fontSize: 12, color: colors.text.muted, marginTop: 2 }}>
                          {labelFor("slotKind", kind.id, kind.label)}{area ? ` · ${area.emoji} ${labelFor("area", area.id, area.label)}` : ""}
                        </div>
                        {s.note && <p style={{ fontSize: 14, color: colors.text.secondary, margin: `${spacing.xs}px 0 0` }}>{s.note}</p>}
                        {s.lessons?.length > 0 && (
                          <ul style={{ margin: `${spacing.xs}px 0 0`, paddingLeft: 18, fontSize: 14, color: colors.text.secondary }}>
                            {s.lessons.map(i => <li key={i.id}>{i.title}{i.done ? ` ✓` : ""}</li>)}
                          </ul>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
              {row.otherLessons?.length > 0 && (
                <Card style={{ padding: spacing.md }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: colors.text.primary }}>{t("timetable.alsoLearning")}</div>
                  <ul style={{ margin: `${spacing.xs}px 0 0`, paddingLeft: 18, fontSize: 14, color: colors.text.secondary }}>
                    {row.otherLessons.map(i => <li key={i.id}>{i.title}{i.done ? " ✓" : ""}</li>)}
                  </ul>
                </Card>
              )}
            </section>
          ))}
        </>
      )}
    </div>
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
