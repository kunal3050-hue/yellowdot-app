/**
 * ProgressReports.jsx — Parent Module · Progress reports
 * ────────────────────────────────────────────────────────────────────────────
 * The child's published progress reports, newest term first. A report opens
 * with the teacher's remark, then moments from the term (from Child Journey),
 * then each learning area's skills and ratings, and downloads as a PDF.
 *
 * /parent-reports?report=<id>&child=<studentId> (the notification's link)
 * opens that report for that child.
 *
 * Reads /api/parent/progress-reports (ownership-scoped; published only).
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import useParentProfile from "../hooks/useParentProfile";
import { getProgressReports, getProgressReportPdf } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { AREAS, AGE, RATINGS, RATING, ratingCounts, pdfName } from "../../../pages/assessments/assessmentMeta";
import { formatDate } from "../../../i18n/format";
import { labelFor } from "../../../i18n/values";
import { useTranslation } from "react-i18next";

/** "2026-12-21" → "21 Dec 2026" in the reader's language. */
function fmtDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso || "")) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return formatDate(new Date(y, m - 1, d), { day: "numeric", month: "short", year: "numeric" });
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

function RatingPill({ id }) {
  const r = RATING[id];
  if (!r) return <span style={{ fontSize: 12, color: colors.text.muted }}>—</span>;
  return (
    <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: radius.pill, background: r.soft, color: r.color, whiteSpace: "nowrap" }}>{labelFor("rating", r.id, r.label)}</span>
  );
}

export default function ProgressReports() {
  const { t } = useTranslation("parent");
  const { children } = useParentProfile();
  const [params, setParams] = useSearchParams();
  const [activeId, setActiveId] = useState(null);
  const [wantedReport, setWantedReport] = useState(() => params.get("report") || "");
  const [reports, setReports] = useState(null);
  const [openId, setOpenId]   = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (activeId || !children.length) return;
    const wanted = params.get("child");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the child once the profile has loaded
    setActiveId(children.some(c => c.studentId === wanted) ? wanted : children[0].studentId);
  }, [children, activeId, params]);

  useEffect(() => {
    if (params.get("report") || params.get("child")) setParams({}, { replace: true });
  }, [params, setParams]);

  const load = useCallback(async () => {
    if (!activeId) return;
    setLoading(true); setError("");
    try {
      const { reports: list } = await getProgressReports(activeId);
      setReports(list);
      setOpenId(list.find(r => r.id === wantedReport)?.id || list[0]?.id || "");
      setWantedReport("");
    } catch (e) { setError(errorText(e, t("reports.loadFailed"))); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the link's report is read once
  }, [activeId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const child = children.find(c => c.studentId === activeId);
  const first = child?.studentName ? child.studentName.split(" ")[0] : t("medication.yourChild");
  const report = reports?.find(r => r.id === openId);

  const download = async () => {
    setDownloading(true);
    try {
      const blob = await getProgressReportPdf(report.id, activeId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = pdfName(report);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { setError(errorText(e, t("reports.pdfFailed"))); }
    finally { setDownloading(false); }
  };

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("modules.progress")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          {t("reports.subtitle", { name: first })} 📊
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

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button onClick={load} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>{t("common:actions.retry")}</button>
        </div>
      )}

      {loading && !reports ? (
        <div style={{ height: 160, borderRadius: radius.card, background: colors.gray100 }} />
      ) : reports && reports.length === 0 ? (
        <Card style={{ textAlign: "center" }}>
          <div style={{ fontSize: 32 }} aria-hidden="true">📊</div>
          <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>
            {t("reports.empty", { name: first })}
          </p>
        </Card>
      ) : report && (
        <>
          {reports.length > 1 && (
            <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }} role="tablist" aria-label={t("reports.term")}>
              {reports.map(r => {
                const sel = r.id === openId;
                return (
                  <button key={r.id} role="tab" aria-selected={sel} onClick={() => setOpenId(r.id)} style={{
                    padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 13,
                    border: `1.5px solid ${sel ? colors.yellow500 : colors.surface.border}`,
                    background: sel ? colors.yellow100 : colors.surface.card, color: sel ? colors.text.onYellow : colors.text.secondary, fontWeight: sel ? 700 : 500,
                  }}>{r.termLabel} · {r.academicYear}</button>
                );
              })}
            </div>
          )}

          <Card style={{ background: colors.yellow100, borderColor: colors.yellow500 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: colors.text.onYellow }}>{report.termLabel} · {report.academicYear}</div>
            <div style={{ fontSize: 13, color: colors.text.onYellow, marginTop: 2 }}>
              {[report.className, AGE[report.ageGroup] && labelFor("ageGroup", report.ageGroup, AGE[report.ageGroup].label)].filter(Boolean).join(" · ")} · {t("reports.range", { from: fmtDate(report.termStart), to: fmtDate(report.termEnd) })}
            </div>
            <Summary report={report} />
            <button onClick={download} disabled={downloading} style={{
              marginTop: spacing.md, minHeight: 44, padding: `0 ${spacing.lg}px`, borderRadius: radius.pill, border: "none",
              background: colors.text.primary, color: colors.surface.card, fontWeight: 700, fontSize: 14, cursor: "pointer",
            }}>{downloading ? t("feeDoc.preparing") : `⬇ ${t("feeDoc.download")}`}</button>
          </Card>

          {report.overallRemark && (
            <Card>
              <h2 style={{ ...typography.title, margin: `0 0 ${spacing.sm}px`, color: colors.text.primary }}>{report.teacherName ? t("reports.fromName", { name: report.teacherName.split(" ")[0] }) : t("reports.fromTeacher")}</h2>
              <p style={{ ...typography.body, margin: 0, color: colors.text.secondary, whiteSpace: "pre-line", lineHeight: 1.55 }}>{report.overallRemark}</p>
            </Card>
          )}

          {report.highlights?.length > 0 && (
            <section aria-label={t("reports.moments")}>
              <h2 style={{ ...typography.title, margin: `0 0 ${spacing.sm}px`, color: colors.text.primary }}>⭐ {t("reports.moments")}</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                {report.highlights.map(h => (
                  <Card key={h.id} style={{ padding: spacing.md }}>
                    <div style={{ fontSize: 12, color: colors.text.muted }}>{fmtDate(h.date)}</div>
                    <div style={{ fontSize: 14, color: colors.text.primary, marginTop: 2 }}>{h.text}</div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {AREAS.map(area => {
            const skills = report.skills.filter(s => s.area === area.id);
            if (!skills.length) return null;
            return (
              <Card key={area.id} style={{ padding: spacing.md, borderLeft: `4px solid ${area.color}` }}>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: `0 0 ${spacing.sm}px`, color: colors.text.primary }}>
                  <span aria-hidden="true">{area.emoji}</span> {labelFor("area", area.id, area.label)}
                </h2>
                {skills.map(s => (
                  <div key={s.id} style={{ display: "flex", alignItems: "center", gap: spacing.sm, padding: `${spacing.xs}px 0`, borderTop: `1px solid ${colors.surface.border}` }}>
                    <span style={{ flex: 1, fontSize: 14, color: colors.text.secondary }}>{s.label}</span>
                    <RatingPill id={report.ratings[s.id]} />
                  </div>
                ))}
                {report.areaRemarks?.[area.id] && (
                  <p style={{ fontSize: 13, fontStyle: "italic", color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>{report.areaRemarks[area.id]}</p>
                )}
              </Card>
            );
          })}

          <p style={{ ...typography.caption, color: colors.text.muted, margin: 0, textAlign: "center", lineHeight: 1.5 }}>
            {t("reports.legend")}
            {report.publishedByName ? ` ${t("reports.approvedBy", { name: report.publishedByName })}` : ""}
          </p>
        </>
      )}
    </div>
  );
}

function Summary({ report }) {
  const counts = ratingCounts(report);
  const total = report.skills.length || 1;
  return (
    <div style={{ marginTop: spacing.md }}>
      <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", background: colors.surface.card }}>
        {RATINGS.map(r => counts[r.id] ? <span key={r.id} style={{ width: `${(counts[r.id] / total) * 100}%`, background: r.color }} /> : null)}
      </div>
      <div style={{ display: "flex", gap: spacing.sm, flexWrap: "wrap", marginTop: spacing.xs }}>
        {RATINGS.filter(r => counts[r.id]).map(r => (
          <span key={r.id} style={{ fontSize: 12, color: colors.text.onYellow }}>
            <span aria-hidden="true" style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: r.color, marginRight: 4 }} />
            {labelFor("rating", r.id, r.label)} {counts[r.id]}
          </span>
        ))}
      </div>
    </div>
  );
}
