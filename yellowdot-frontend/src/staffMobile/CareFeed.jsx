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
 * 2026-12-08: this tab is the module launcher only.
 *
 * The "All modules" list below the grid (added 2026-12-15) was removed on
 * 2026-12-21 at the owner's request: it made the tab too long. Pages without a
 * tile are opened from the desktop app.
 *
 * Grid or list (2026-12-21): a switch beside MODULES shows the same modules as
 * tiles or as compact rows with their area. The choice is kept on this device.
 * A search box filters by name or area.
 *
 * Add student / Add staff (2027-01-01): one tap to either form, for whoever may
 * create that record (centre owner, centre admin). Nobody else sees them.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, LayoutGrid, List, Plus, Search, X } from "lucide-react";
import { colors, spacing, radius, shadows, typography } from "../theme/staffMobile";
import { useAuth } from "../contexts/AuthContext";
import { useCareModules } from "../platform/tasks";
import { CATEGORIES_BY_ID } from "../platform/registry";
import { NAV_ICONS } from "../config/navIcons";
import { useTranslation } from "react-i18next";
import { moduleName, areaName } from "./names";

// Module icons are name strings, resolved from the same table as the desktop
// Sidebar. Grid is the fallback, so a future module never renders blank.

const VIEW_KEY = "yd.care.view";

function readView() {
  try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid"; } catch { return "grid"; }
}

/** The view switch: two icon buttons, the active one filled yellow. */
function ViewSwitch({ view, onChange }) {
  const { t } = useTranslation("staff");
  const btn = (value, Icon, label) => {
    const on = view === value;
    return (
      <button
        type="button"
        aria-label={label}
        aria-pressed={on}
        onClick={() => onChange(value)}
        style={{
          width: 40, height: 36, display: "flex", alignItems: "center", justifyContent: "center",
          border: "none", borderRadius: radius.md, cursor: "pointer",
          background: on ? colors.yellow100 : "transparent",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        <Icon size={18} strokeWidth={1.9} color={on ? colors.yellow700 : colors.text.muted} />
      </button>
    );
  };
  return (
    <div role="group" aria-label={t("care.layout")} style={{
      display: "flex", gap: 2, padding: 2,
      border: `1px solid ${colors.surface.border}`, borderRadius: radius.md + 2, background: colors.surface.card,
    }}>
      {btn("grid", LayoutGrid, t("care.grid"))}
      {btn("list", List, t("care.list"))}
    </div>
  );
}

const ADD = [
  { path: "/students/new",        capability: "students.create",         label: "care.addStudent" },
  { path: "/staff/employees/new", capability: "staff_management.create", label: "care.addStaff" },
];

/** The add buttons this person may use, side by side; nothing if none. */
function AddButtons({ onOpen }) {
  const { t } = useTranslation("staff");
  const { can } = useAuth();
  const mine = ADD.filter(a => can(a.capability));
  if (!mine.length) return null;
  return (
    <div style={{ display: "flex", gap: spacing.sm, marginBottom: spacing.md }}>
      {mine.map(a => (
        <button key={a.path} type="button" onClick={() => onOpen(a.path)} style={{
          flex: 1, minWidth: 0, minHeight: 48, padding: `${spacing.sm}px ${spacing.md}px`,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
          borderRadius: radius.md + 4, border: `1px solid ${colors.yellow200}`, background: colors.yellow100,
          ...typography.body, fontWeight: typography.weight.semibold, color: colors.text.primary,
          cursor: "pointer", WebkitTapHighlightColor: "transparent",
        }}>
          <Plus size={18} strokeWidth={2.2} color={colors.yellow700} style={{ flexShrink: 0 }} />
          {t(a.label)}
        </button>
      ))}
    </div>
  );
}

/** One module as a list row: icon, name, its area, chevron. */
function ModuleRow({ mod, onOpen, last }) {
  const Icon = NAV_ICONS[mod.icon] || NAV_ICONS.Grid;
  return (
    <button
      onClick={onOpen}
      style={{
        display: "flex", alignItems: "center", gap: spacing.md, width: "100%", minHeight: 60,
        padding: `${spacing.sm}px ${spacing.lg}px`, background: "none", border: "none",
        borderBottom: last ? "none" : `1px solid ${colors.surface.border}`,
        cursor: "pointer", textAlign: "left", WebkitTapHighlightColor: "transparent",
      }}
    >
      <span style={{
        width: 36, height: 36, borderRadius: radius.md, flexShrink: 0,
        background: colors.yellow100, border: `1px solid ${colors.yellow200}`,
        display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <Icon size={18} strokeWidth={1.8} color={colors.yellow700} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ ...typography.body, fontWeight: typography.weight.semibold, color: colors.text.primary, display: "block" }}>{mod.label}</span>
        {mod.area && (
          <span style={{ ...typography.meta, color: colors.text.muted, display: "block" }}>{mod.area}</span>
        )}
      </span>
      <ChevronRight size={16} color={colors.text.faint} style={{ flexShrink: 0 }} />
    </button>
  );
}

/** Mirrors Parent DailyCare.jsx's ModuleCard exactly (icon tile / title / "Open ›"). */
function ModuleTile({ mod, onOpen }) {
  const { t } = useTranslation("staff");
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
        {t("care.open")}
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
  const { t, i18n } = useTranslation("staff");
  const [view, setView] = useState(readView);
  const [query, setQuery] = useState("");

  // The registry stores an area id ("safety"); people see its name.
  const named = useMemo(
    // Shown in the reader's language; search also finds the English name.
    () => modules.map(m => ({
      ...m,
      english: `${m.label} ${CATEGORIES_BY_ID[m.category]?.label || ""}`,
      label: moduleName(m.id, m.label),
      area: areaName(m.category, CATEGORIES_BY_ID[m.category]?.label || ""),
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- names follow the language
    [modules, i18n.language],
  );

  const changeView = (v) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: keep it for this visit */ }
  };

  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () => (q ? named.filter(m => `${m.label} ${m.area} ${m.english}`.toLowerCase().includes(q)) : named),
    [named, q],
  );
  const open = (m) => m.path && navigate(m.path);

  return (
    <div style={{ padding: `${spacing.lg}px ${spacing.lg}px 0` }}>
      <div style={{ ...typography.h1, color: colors.text.primary, marginBottom: spacing.lg }}>
        {t("nav.care")}
      </div>

      <AddButtons onOpen={navigate} />

      {modules.length === 0 ? (
        <div style={{
          padding: spacing.xl, textAlign: "center",
          border: `1px dashed ${colors.surface.border}`, borderRadius: 20,
          color: colors.text.muted, marginBottom: spacing.lg,
        }}>
          <div style={{ ...typography.caption }}>{t("care.empty")}</div>
        </div>
      ) : (
        <>
          <label style={{
            display: "flex", alignItems: "center", gap: spacing.sm, height: 44, padding: `0 ${spacing.md}px`,
            marginBottom: spacing.md, borderRadius: radius.md + 4,
            border: `1px solid ${colors.surface.border}`, background: colors.surface.raised,
          }}>
            <Search size={17} color={colors.text.muted} style={{ flexShrink: 0 }} />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t("care.search")}
              aria-label={t("care.search")}
              style={{
                flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent",
                ...typography.body, fontSize: 16, color: colors.text.primary,
              }}
            />
            {query && (
              <button type="button" aria-label={t("care.clear")} onClick={() => setQuery("")} style={{
                width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center",
                border: "none", background: "none", cursor: "pointer", flexShrink: 0,
              }}>
                <X size={16} color={colors.text.muted} />
              </button>
            )}
          </label>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm }}>
            <div style={{ ...typography.caption, fontWeight: typography.weight.semibold, color: colors.text.muted }}>
              {t("care.modules")}{q ? ` · ${shown.length}` : ""}
            </div>
            <ViewSwitch view={view} onChange={changeView} />
          </div>

          {shown.length === 0 ? (
            <div style={{ ...typography.caption, color: colors.text.muted, textAlign: "center", padding: spacing.xl }}>
              {t("care.noMatch", { q: query.trim() })}
            </div>
          ) : view === "list" ? (
            <div style={{
              background: colors.surface.card, border: `1px solid ${colors.surface.border}`,
              borderRadius: radius.card, overflow: "hidden", marginBottom: spacing.lg,
            }}>
              {shown.map((m, i) => (
                <ModuleRow key={m.id} mod={m} last={i === shown.length - 1} onOpen={() => open(m)} />
              ))}
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: spacing.md, marginBottom: spacing.lg }}>
              {shown.map(m => (
                <ModuleTile key={m.id} mod={m} onOpen={() => open(m)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
