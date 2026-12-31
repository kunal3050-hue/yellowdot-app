/**
 * ExtraHours.jsx — Parent Module · Extra daycare hours
 * ────────────────────────────────────────────────────────────────────────────
 * The child's daycare hours, the school's rule, and each day of the last three
 * months the child was outside those hours: check-in/out, minutes, amount and
 * where it stands (waiting for the school's review, on the next bill, on a
 * bill, waived).
 *
 * Reads /api/parent/extra-hours (ownership-scoped). Theme tokens only.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import useParentProfile from "../hooks/useParentProfile";
import { getExtraHours } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import i18n from "../../../i18n";

const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;
const inr = n => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const fmtDay = iso => new Date(`${iso}T00:00:00`).toLocaleDateString(i18n.language || "en-IN", { weekday: "short", day: "numeric", month: "short" });

function Card({ children, style }) {
  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</div>
  );
}

function Pill({ selected, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} style={{
      padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14, minHeight: 40,
      border: `1.5px solid ${selected ? colors.yellow500 : colors.surface.border}`,
      background: selected ? colors.yellow100 : colors.surface.card,
      color: selected ? colors.text.onYellow : colors.text.secondary, fontWeight: selected ? 700 : 500,
    }}>{children}</button>
  );
}

const TONE = {
  pending:  () => ({ bg: colors.warningSoft, fg: colors.warningStrong }),
  approved: () => ({ bg: colors.infoSoft, fg: colors.infoStrong }),
  billed:   () => ({ bg: colors.successSoft, fg: colors.successStrong }),
  waived:   () => ({ bg: colors.gray100, fg: colors.text.secondary }),
};

export default function ExtraHours() {
  const { t } = useTranslation("parent");
  const { children, loading: profileLoading } = useParentProfile();
  const [params] = useSearchParams();
  const [activeId, setActiveId] = useState(params.get("child") || null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the first child once the profile has loaded
    if (!activeId && children.length) setActiveId(children[0].studentId);
  }, [children, activeId]);

  const load = useCallback(async () => {
    if (!activeId) return;
    setLoading(true); setError("");
    try { setData(await getExtraHours(activeId)); }
    catch (e) { setError(errorText(e, i18n.t("parent:extraHours.loadFailed"))); }
    finally { setLoading(false); }
  }, [activeId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const child = children.find(c => c.studentId === activeId);
  const first = child?.studentName ? child.studentName.split(" ")[0] : t("medication.yourChild");
  const charges = data?.charges || [];
  const sum = st => charges.filter(c => c.status === st).reduce((s, c) => s + Number(c.amount || 0), 0);

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("extraHours.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          {t("extraHours.subtitle", { name: first })} ⏰
        </p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => (
            <Pill key={c.studentId} selected={c.studentId === activeId} onClick={() => setActiveId(c.studentId)}>
              {(c.studentName || c.studentId).split(" ")[0]}
            </Pill>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button onClick={load} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>{t("common:actions.retry")}</button>
        </div>
      )}

      {!profileLoading && !children.length ? (
        <Card style={{ textAlign: "center" }}><p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>{t("extraHours.noChildren")}</p></Card>
      ) : loading && !data ? (
        <div style={{ height: 160, borderRadius: radius.card, background: colors.gray100 }} />
      ) : data && !data.enabled && !charges.length ? (
        <Card style={{ textAlign: "center" }}><p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>{t("extraHours.off", { name: first })}</p></Card>
      ) : data && (
        <>
          <Card style={{ background: colors.yellow100 }}>
            <div style={{ ...typography.caption, color: colors.text.muted }}>{t("extraHours.hours")}</div>
            <div style={{ fontWeight: 800, fontSize: 22, color: colors.text.onYellow }}>{data.hours.mode === "total" ? t("extraHours.totalHours", { hours: Math.round(data.hours.minutes / 0.6) / 100 }) : `${data.hours.start} – ${data.hours.end}`}
            </div>
            <div style={{ ...typography.caption, color: colors.text.secondary, marginTop: spacing.xs }}>
              {t("extraHours.rule", { grace: data.rule.graceMinutes, rate: data.rule.ratePerBlock, block: data.rule.blockMinutes })}
              {data.hours.mode === "total" ? ` ${t("extraHours.ruleTotal", { name: first })}` : data.rule.chargeEarly ? ` ${t("extraHours.ruleEarly")}` : ""}
            </div>
          </Card>

          {(sum("pending") > 0 || sum("approved") > 0) && (
            <div style={{ display: "flex", gap: spacing.md }}>
              {sum("pending") > 0 && (
                <Card style={{ flex: 1, padding: spacing.md }}>
                  <div style={{ ...typography.caption, color: colors.text.muted }}>{t("extraHours.pendingTotal")}</div>
                  <div style={{ fontWeight: 700, fontSize: 18, color: colors.text.primary }}>{inr(sum("pending"))}</div>
                </Card>
              )}
              {sum("approved") > 0 && (
                <Card style={{ flex: 1, padding: spacing.md }}>
                  <div style={{ ...typography.caption, color: colors.text.muted }}>{t("extraHours.nextBill")}</div>
                  <div style={{ fontWeight: 700, fontSize: 18, color: colors.text.primary }}>{inr(sum("approved"))}</div>
                </Card>
              )}
            </div>
          )}

          {!charges.length ? (
            <Card style={{ textAlign: "center" }}><p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>{t("extraHours.none")}</p></Card>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
              {charges.map(c => {
                const tone = (TONE[c.status] || TONE.waived)();
                const parts = [c.earlyMinutes ? t("extraHours.early", { min: c.earlyMinutes }) : "", c.lateMinutes ? t("extraHours.late", { min: c.lateMinutes }) : ""].filter(Boolean).join(" · ");
                return (
                  <Card key={c.chargeId} style={{ padding: spacing.md }}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: spacing.sm }}>
                      <div style={{ flex: 1, fontWeight: 700, color: colors.text.primary }}>{fmtDay(c.date)}</div>
                      <div style={{ fontWeight: 800, fontSize: 16, color: c.status === "waived" ? colors.text.muted : colors.text.primary, textDecoration: c.status === "waived" ? "line-through" : "none" }}>
                        {c.status === "waived" ? "₹0" : inr(c.amount)}
                      </div>
                    </div>
                    <div style={{ ...typography.caption, color: colors.text.secondary, marginTop: 2 }}>
                      {t("extraHours.inOut", { in: c.inTime, out: c.outTime })} · {t("extraHours.extra", { min: c.extraMinutes })}{parts ? ` (${parts})` : ""}
                    </div>
                    <div style={{ marginTop: spacing.xs, display: "inline-block", padding: `2px ${spacing.sm}px`, borderRadius: radius.pill, background: tone.bg, color: tone.fg, fontSize: 12, fontWeight: 700 }}>
                      {t(`extraHours.status.${c.status}`, { invoice: c.invoiceNumber })}
                    </div>
                    {c.note && <div style={{ ...typography.caption, color: colors.text.muted, marginTop: 4 }}>{c.note}</div>}
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
