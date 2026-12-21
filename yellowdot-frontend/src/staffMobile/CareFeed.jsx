/**
 * CareFeed.jsx — Staff Home "Care" tab
 * ─────────────────────────────────────────────────────────────────────
 * Staff Home — Parent Home visual language, Staff-owned (2026-07-31).
 *
 * Destination grid (added after direct visual comparison against
 * production Parent Home's Daily Care tab, per explicit request) mirrors
 * Parent's ModuleCard exactly — 2-column grid, icon tile, title, "Open ›"
 * — and consumes useCareModules() UNCHANGED from platform/tasks, the
 * same capability-driven destination list the desktop Care.jsx grid
 * already uses. No new data source, no role branching: the module set
 * differs per signed-in user purely because useCareModules() already
 * resolves that from capabilities, exactly as it does on desktop.
 *
 * The task feed (NEEDS ATTENTION / TEAM ACTIVITY) was removed on
 * 2026-12-08: Home already surfaces the same alerts as widgets, so this
 * tab is the module launcher only.
 *
 * The "All modules" list below the grid (added 2026-12-15) was removed on
 * 2026-12-21 at the owner's request: it made the tab too long. Pages without a
 * tile are opened from the desktop app.
 */
import { useNavigate } from "react-router-dom";
import { colors, spacing, radius, shadows, typography } from "../theme/staffMobile";
import { useCareModules } from "../platform/tasks";
import { NAV_ICONS } from "../config/navIcons";

// Module icons are name strings, resolved from the same table as the desktop
// Sidebar. Grid is the fallback, so a future module never renders blank.

/** Mirrors Parent DailyCare.jsx's ModuleCard exactly (icon tile / title / "Open ›"). */
function ModuleTile({ mod, onOpen }) {
  const Icon = NAV_ICONS[mod.icon] || NAV_ICONS.Grid;
  return (
    <button
      onClick={onOpen}
      style={{
        position: "relative",
        display: "flex", flexDirection: "column", alignItems: "flex-start", gap: spacing.sm,
        minHeight: 132,
        padding: spacing.lg,
        borderRadius: radius.card,
        background: colors.surface.card,
        border: `1px solid ${colors.yellow200}`,
        boxShadow: shadows.card,
        cursor: "pointer",
        textAlign: "left",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span style={{
        width: 48, height: 48, borderRadius: radius.md,
        background: colors.yellow100,
        border: `1px solid ${colors.yellow200}`,
        display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <Icon size={22} strokeWidth={1.8} color={colors.yellow700} />
      </span>

      <span style={{ ...typography.title, color: colors.text.primary }}>{mod.label}</span>

      <span style={{ ...typography.meta, color: colors.yellow700, fontWeight: typography.weight.bold, display: "inline-flex", alignItems: "center", gap: 4 }}>
        Open
        <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke={colors.yellow700} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </span>
    </button>
  );
}

export default function CareFeed() {
  const modules = useCareModules();
  const navigate = useNavigate();

  return (
    <div style={{ padding: `${spacing.lg}px ${spacing.lg}px 0` }}>
      <div style={{ ...typography.h1, color: colors.text.primary, marginBottom: spacing.lg }}>
        Care
      </div>

      {modules.length === 0 ? (
        <div style={{
          padding: spacing.xl, textAlign: "center",
          border: `1px dashed ${colors.surface.border}`, borderRadius: 20,
          color: colors.text.muted, marginBottom: spacing.lg,
        }}>
          <div style={{ ...typography.caption }}>No care modules available for your account.</div>
        </div>
      ) : (
        <>
          <div style={{ ...typography.caption, fontWeight: typography.weight.semibold, color: colors.text.muted, marginBottom: spacing.sm }}>
            MODULES
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: spacing.md, marginBottom: spacing.lg }}>
            {modules.map(m => (
              <ModuleTile key={m.id} mod={m} onOpen={() => m.path && navigate(m.path)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
