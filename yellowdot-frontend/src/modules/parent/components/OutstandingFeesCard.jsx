/**
 * OutstandingFeesCard.jsx — Parent Module · what we owe, on the home screen
 * ──────────────────────────────────────────────────────────────────────────
 * A parent should not have to go looking for the one thing on this app that
 * costs them money. Until now the balance lived only behind the Fees tab, so
 * the home screen could cheerfully show a holiday 53 days away while a bill
 * sat unpaid and unmentioned. This card puts the number where it is seen.
 *
 * ── What it deliberately does not do ──────────────────────────────────────
 *   • It does not appear when nothing is owed. A permanent "₹0 outstanding"
 *     is noise on a screen whose job is to say what changed today.
 *   • It does not compute anything. The outstanding figure, the overdue
 *     count and the next due date all arrive derived from the API — the same
 *     numbers the Fees screen shows, because they are literally the same
 *     response. A second opinion about what a family owes is exactly the
 *     defect the billing rebuild existed to remove.
 *   • It does not shout when it has no reason to. Overdue reads in the danger
 *     colours; a bill that is merely due reads in the brand yellow, like
 *     everything else on the feed.
 *
 * ── Whose bill this is ────────────────────────────────────────────────────
 * GET /api/parent/billing resolves the child from the parent's own link and
 * ignores any studentId — `requireOwnChild` sets `req.ownChildId` from
 * `req.user.student`, which holds ONE child. So on an account with more than
 * one child this figure covers the linked child, which is not necessarily the
 * child the feed is currently showing. Rather than print an unlabelled amount
 * under another child's heading, the card names the child whenever the family
 * has more than one. Scoping the endpoint per child is a backend change to a
 * guarded route and is not attempted here.
 */

import { useNavigate } from "react-router-dom";
import useBilling from "../hooks/useBilling";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { formatNumber, formatDate } from "../../../i18n/format";
import { useTranslation } from "react-i18next";


/** Rupees, grouped the Indian way. Mirrors Fees.jsx so the two never differ. */
function inr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "₹0";
  return `₹${formatNumber(n, {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** "2026-12-10" → "10 Dec". Parsed as parts, never as a Date string. */
function prettyDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return formatDate(new Date(y, m - 1, d), { day: "numeric", month: "short" });
}

export default function OutstandingFeesCard({ activeChildId, childCount = 1 }) {
  const { t } = useTranslation("parent");
  const navigate = useNavigate();
  const { data, loading, error } = useBilling();

  // A billing request that failed must not take the day's feed down with it.
  // The Fees tab still reports the error properly; here, silence is better
  // than an error block above a child's attendance.
  if (loading || error || !data) return null;

  const outstanding = Number(data.summary?.outstanding) || 0;
  if (outstanding <= 0) return null;

  const overdueCount = Number(data.summary?.overdueCount) || 0;
  const unpaidCount  = Number(data.summary?.unpaidCount)  || 0;
  const overdue      = overdueCount > 0;

  // Whose bill this is, read off the response rather than assumed.
  const billedFor  = (data.invoices || []).find(i => i.studentName)?.studentName || "";
  const billedId   = (data.invoices || []).find(i => i.studentId)?.studentId || "";
  const firstName  = billedFor.split(" ")[0];
  // Name the child when the account has more than one, or when the feed is
  // showing a different child from the one this balance belongs to.
  const nameTheChild = Boolean(firstName) &&
    (childCount > 1 || (activeChildId && billedId && billedId !== activeChildId));

  const accent = overdue
    ? { fg: colors.dangerStrong, soft: colors.dangerSoft, border: colors.dangerBorder }
    : { fg: colors.yellow700,    soft: colors.yellow100,  border: colors.yellow200 };

  const label = overdue
    ? (overdueCount === 1 ? t("fees.overdue") : t("feesCard.billsOverdue", { count: overdueCount }))
    : t("feesCard.feesDue");

  const dueOn = prettyDate(data.summary?.nextDueDate);
  const bills = t("feesCard.bills", { count: unpaidCount });
  const subtitle = [
    nameTheChild ? firstName : "",
    unpaidCount > 0 ? bills : "",
    overdue ? (dueOn ? t("consent.wasDue", { date: dueOn }) : t("feesCard.pastDueDate"))
            : (dueOn ? t("feesCard.dueBy", { date: dueOn }) : ""),
  ].filter(Boolean).join(" · ");

  return (
    <button
      type="button"
      onClick={() => navigate("/parent-fees")}
      style={{
        width: "100%", boxSizing: "border-box", minHeight: 92, textAlign: "left",
        font: "inherit", cursor: "pointer",
        borderRadius: radius.card, boxShadow: shadows.card, padding: spacing.lg,
        background: colors.surface.card,
        display: "flex", alignItems: "center", gap: spacing.md,
        // Overdue earns a coloured edge. A bill merely due keeps the same
        // hairline border as every other card on the feed.
        border: `1px solid ${overdue ? accent.border : colors.surface.border}`,
      }}
    >
      <span style={{
        width: 46, height: 46, borderRadius: radius.md, flexShrink: 0,
        background: accent.soft, border: `1px solid ${accent.border}`,
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 22, fontWeight: typography.weight.extra, color: accent.fg,
      }}>₹</span>

      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{
          ...typography.meta, display: "block", color: accent.fg,
          fontWeight: typography.weight.bold, textTransform: "uppercase",
          letterSpacing: typography.tracking.wider,
        }}>{label}</span>
        <span style={{
          ...typography.h2, display: "block", color: colors.text.primary,
        }}>{inr(outstanding)}</span>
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
