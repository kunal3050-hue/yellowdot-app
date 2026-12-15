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
 * "All modules" (2026-12-15) lists everything else the person may open. Phones
 * no longer have the sidebar, and Students, Holidays, Events and CCTV were
 * reachable only from there.
 */
import { useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { colors, spacing, radius, shadows, typography } from "../theme/staffMobile";
import { useCareModules } from "../platform/tasks";
import { useAuth } from "../contexts/AuthContext";
import { isBypassRole, ROUTES } from "../config/permissions";
import { visibleSidebarGroups } from "../config/sidebarConfig";
import { NAV_ICONS } from "../config/navIcons";

// Module icons are name strings, resolved from the same table as the desktop
// Sidebar. Grid is the fallback, so a future module never renders blank.

// The sidebar's link to /care, which on a phone is this tab.
const THIS_TAB = "/care";
// Has a page but no sidebar entry.
const PICKUP_HISTORY = { id: "pickup_history", label: "Pickup History", path: "/pickup-history", routeKey: ROUTES.PICKUP_HISTORY, icon: "History" };

/** Everything the user may open that has no tile above, grouped as on desktop. */
function useOtherModules(tiles) {
  const { can, role } = useAuth();
  const isBypass = isBypassRole(role);
  const shown = new Set([THIS_TAB, ...tiles.map(t => t.path)]);
  return visibleSidebarGroups({ can, effectiveRole: role, isBypass })
    .map(g => ({
      id: g.id,
      label: g.label,
      items: [
        ...g.visibleItems,
        ...(g.id === "presence_safety" && (isBypass || can(PICKUP_HISTORY.routeKey)) ? [PICKUP_HISTORY] : []),
      ].filter(i => i.path && !shown.has(i.path)),
    }))
    .filter(g => g.items.length > 0);
}

function ModuleRow({ item, onOpen, last }) {
  const Icon = NAV_ICONS[item.icon] || NAV_ICONS.Grid;
  return (
    <button
      onClick={onOpen}
      style={{
        display: "flex", alignItems: "center", gap: spacing.md, width: "100%", minHeight: 52,
        padding: `0 ${spacing.lg}px`, background: "none", border: "none",
        borderBottom: last ? "none" : `1px solid ${colors.surface.border}`,
        cursor: "pointer", textAlign: "left", WebkitTapHighlightColor: "transparent",
      }}
    >
      <Icon size={18} strokeWidth={1.8} color={colors.yellow700} style={{ flexShrink: 0 }} />
      <span style={{ ...typography.body, fontWeight: typography.weight.semibold, color: colors.text.primary, flex: 1 }}>{item.label}</span>
      <ChevronRight size={16} color={colors.text.faint} />
    </button>
  );
}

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
  const others = useOtherModules(modules);
  const navigate = useNavigate();

  return (
    <div style={{ padding: `${spacing.lg}px ${spacing.lg}px 0` }}>
      <div style={{ ...typography.h1, color: colors.text.primary, marginBottom: spacing.lg }}>
        Care
      </div>

      {modules.length === 0 && others.length === 0 ? (
        <div style={{
          padding: spacing.xl, textAlign: "center",
          border: `1px dashed ${colors.surface.border}`, borderRadius: 20,
          color: colors.text.muted, marginBottom: spacing.lg,
        }}>
          <div style={{ ...typography.caption }}>No care modules available for your account.</div>
        </div>
      ) : modules.length > 0 && (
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

      {others.length > 0 && (
        <section aria-label="All modules">
          <h2 style={{ ...typography.title, color: colors.text.primary, margin: `${spacing["2xl"]}px 0 ${spacing.sm}px` }}>
            All modules
          </h2>
          {others.map(g => (
            <div key={g.id} style={{ marginBottom: spacing.lg }}>
              <div style={{ ...typography.caption, fontWeight: typography.weight.semibold, color: colors.text.muted, margin: `0 0 ${spacing.xs}px ${spacing.xs}px` }}>
                {g.label}
              </div>
              <div style={{ background: colors.surface.card, border: `1px solid ${colors.surface.border}`, borderRadius: radius.card, overflow: "hidden" }}>
                {g.items.map((item, i) => (
                  <ModuleRow key={item.id} item={item} last={i === g.items.length - 1} onOpen={() => navigate(item.path)} />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
