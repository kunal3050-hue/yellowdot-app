/**
 * IncidentAttentionCard.jsx — Parent Module · incident reports, on the home screen
 * ──────────────────────────────────────────────────────────────────────────────
 * An incident report about a parent's own child used to be reachable only
 * through a push notification or the Incidents screen. Miss the notification
 * and the report — including one the school needs acknowledged — went unseen.
 * This card puts it on Home, above the fees card: a child-safety report
 * outranks a bill.
 *
 * ── When it shows ─────────────────────────────────────────────────────────
 *   • Any report the school has asked the parent to acknowledge and they have
 *     not yet. These stay until acknowledged.
 *   • Otherwise, any report dated within the last RECENT_DAYS days, so a
 *     report that needs no acknowledgement is still seen without the parent
 *     going looking — and then quietly drops off.
 *   • Nothing otherwise. A permanent "no incidents" card is noise.
 *
 * Scoped to the child the feed is showing (GET /api/parent/incidents returns
 * every linked child's reports). A failed request renders nothing: the
 * Incidents screen reports the error properly, Home should not.
 */

import { useNavigate } from "react-router-dom";
import { useIncidents } from "../hooks/useIncidents";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { useTranslation } from "react-i18next";
import { formatDate } from "../../../i18n/format";
import { translateValue } from "../../../i18n/values";

const RECENT_DAYS = 2;

/** "2026-12-14" → "14 Dec" in the reader's language. Parsed as parts, never as a Date string. */
function prettyDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return formatDate(new Date(y, m - 1, d), { day: "numeric", month: "short" });
}

/** Local-calendar "YYYY-MM-DD" for `daysAgo` days before today. */
function localISO(daysAgo = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const needsAck = i => i.acknowledgementRequired && !i.acknowledged;

export default function IncidentAttentionCard({ activeChildId }) {
  const { t } = useTranslation("parent");
  const navigate = useNavigate();
  const { data, loading, error } = useIncidents();

  if (loading || error || !data) return null;

  const mine = (data.incidents || []).filter(i => !activeChildId || i.studentId === activeChildId);
  const pending = mine.filter(needsAck);
  const since   = localISO(RECENT_DAYS - 1);
  const recent  = mine.filter(i => !needsAck(i) && (i.incidentDate || "") >= since);

  const list = pending.length > 0 ? pending : recent;
  if (list.length === 0) return null;

  // The API sorts most-severe first, then newest — the first item leads.
  const lead    = list[0];
  const urgent  = pending.length > 0;
  const serious = lead.severity === "high" || lead.severity === "critical";

  const accent = serious
    ? { fg: colors.dangerStrong,  soft: colors.dangerSoft,  border: colors.dangerBorder }
    : { fg: colors.warningStrong, soft: colors.warningSoft, border: colors.warningBorder };

  const label = urgent
    ? (pending.length === 1 ? t("incidents.needsYourAck") : t("incidents.needAck", { count: pending.length }))
    : t("incidents.reports", { count: list.length });

  const firstName = (lead.studentName || "").split(" ")[0];
  const subtitle = [
    firstName,
    prettyDate(lead.incidentDate),
    lead.location === "Other" ? lead.locationOther : translateValue("location", lead.location),
  ].filter(Boolean).join(" · ");

  // One report → open it directly; several → the list, where they are grouped.
  const to = list.length === 1
    ? `/parent-incidents?open=${encodeURIComponent(lead.id)}`
    : "/parent-incidents";

  return (
    <button
      type="button"
      onClick={() => navigate(to)}
      style={{
        width: "100%", boxSizing: "border-box", minHeight: 92, textAlign: "left",
        font: "inherit", cursor: "pointer",
        borderRadius: radius.card, boxShadow: shadows.card, padding: spacing.lg,
        background: colors.surface.card,
        display: "flex", alignItems: "center", gap: spacing.md,
        // Waiting on the parent earns a coloured edge; an informational
        // report keeps the feed's hairline border.
        border: `1px solid ${urgent ? accent.border : colors.surface.border}`,
      }}
    >
      <span style={{
        width: 46, height: 46, borderRadius: radius.md, flexShrink: 0,
        background: accent.soft, border: `1px solid ${accent.border}`,
        display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22,
      }}>{urgent ? "⏳" : "🩹"}</span>

      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{
          ...typography.meta, display: "block", color: accent.fg,
          fontWeight: typography.weight.bold, textTransform: "uppercase",
          letterSpacing: typography.tracking.wider,
        }}>{label}</span>
        <span style={{
          ...typography.title, display: "block", color: colors.text.primary,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}>{translateValue("incidentType", lead.incidentType)}</span>
        {subtitle && (
          <span style={{
            ...typography.caption, display: "block", color: colors.text.muted,
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}>{subtitle}</span>
        )}
      </span>

      <span style={{ ...typography.title, color: accent.fg, opacity: 0.7, flexShrink: 0 }}>›</span>
    </button>
  );
}
