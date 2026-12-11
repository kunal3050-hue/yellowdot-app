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
 * The whole family's, and that is the point of the number. GET
 * /api/parent/billing resolves EVERY child linked to the account — server-side,
 * from the parent's own email link, ignoring any studentId a client sends — and
 * answers with the household roll-up in `summary` plus a per-child breakdown in
 * `children`. So this figure is what the family owes, whichever child the feed
 * happens to be showing.
 *
 * It was not always. `requireOwnChild` used to scope the endpoint to
 * `req.user.student`, which held ONE child, so the card named that child
 * whenever the account had more than one. That made the amount honest about
 * whose it was without making it right — a two-child family read ₹7,000 above a
 * ₹14,000 debt. The guard now resolves the full set, so the naming stopgap is
 * gone, and with it the `activeChildId` and `childCount` props that fed it.
 *
 * What replaces it is a count, not a name: when the total spans more than one
 * child the subtitle says so, because a figure no single child's Fees row will
 * match should say why. The breakdown itself belongs on the Fees screen, one
 * tap away, which is where this card already sends them.
 */

import { useNavigate } from "react-router-dom";
import useBilling from "../hooks/useBilling";
import { colors, spacing, radius, shadows, typography } from "../theme";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Rupees, grouped the Indian way. Mirrors Fees.jsx so the two never differ. */
function inr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "₹0";
  return `₹${n.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** "2026-12-10" → "10 Dec". Parsed as parts, never as a Date string. */
function prettyDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}

export default function OutstandingFeesCard() {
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

  // How many of the family's children this total covers — children who
  // actually owe something, not children on the account. One child owing while
  // a sibling is paid up is a single-child total and reads as one.
  const owing = (data.children || [])
    .filter(c => (Number(c.summary?.outstanding) || 0) > 0).length;

  const accent = overdue
    ? { fg: colors.dangerStrong, soft: colors.dangerSoft, border: colors.dangerBorder }
    : { fg: colors.yellow700,    soft: colors.yellow100,  border: colors.yellow200 };

  const label = overdue
    ? (overdueCount === 1 ? "Overdue" : `${overdueCount} bills overdue`)
    : "Fees due";

  const dueOn = prettyDate(data.summary?.nextDueDate);
  const bills = unpaidCount === 1 ? "1 bill" : `${unpaidCount} bills`;
  const subtitle = [
    owing > 1 ? `${owing} children` : "",
    unpaidCount > 0 ? bills : "",
    overdue ? (dueOn ? `was due ${dueOn}` : "past its due date")
            : (dueOn ? `due by ${dueOn}` : ""),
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
