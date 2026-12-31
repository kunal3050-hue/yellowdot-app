/**
 * DailyCare.jsx — Parent Module · Daily Care Hub (full screen)
 * ──────────────────────────────────────────────────────────────────
 * The central parent hub. Child selector at top (future-ready), then a grid
 * of daily-care modules.
 *
 *   Active:      📅 Attendance  → /parent-attendance
 *   Coming Soon: 😴 Nap Tracker · 🍽️ Food Menu · 🍎 Consumption Log
 *
 * Future modules (Mood / Water / Toilet) are intentionally NOT
 * shown yet — add them to MODULES when built.
 * Theme tokens only — no hardcoded colours.
 *
 * Grid or list (2026-12-21): a switch beside "Modules" shows the same modules
 * as tiles or as compact rows, matching the staff Care tab. The choice is kept
 * on this device.
 */

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, LayoutGrid, List } from "lucide-react";
import { useAuth } from "../../../contexts/AuthContext";
import useParentProfile from "../hooks/useParentProfile";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { useTranslation } from "react-i18next";

const MODULES = [
  // Active
  { emoji: "📹", labelKey: "modules.liveCamera", to: "/parent-live",        active: true, live: true, feature: "CCTV" },
  { emoji: "📅", labelKey: "modules.attendance", to: "/parent-attendance",  active: true, view: "attendance" },
  { emoji: "🚗", labelKey: "modules.pickupApproval", to: "/parent-pickup-approval", active: true },
  { emoji: "📸", labelKey: "modules.memories", to: "/parent-memories",    active: true, feature: "CHILD_JOURNEY" },
  { emoji: "🍽️", labelKey: "modules.foodMenu", to: "/parent-food-menu",   active: true, view: "foodMenu" },
  { emoji: "🍎", labelKey: "modules.consumptionLog", to: "/parent-consumption", active: true },
  { emoji: "😴", labelKey: "modules.napTracker", to: "/parent-nap",         active: true, view: "naps" },
  { emoji: "📅", labelKey: "modules.holidays", to: "/parent-holidays",    active: true },
  { emoji: "🩺", labelKey: "modules.careHygiene", to: "/parent-care",        active: true },
  { emoji: "💊", labelKey: "modules.medication", to: "/parent-medication",  active: true },
  { emoji: "✍️", labelKey: "modules.formsConsent", to: "/parent-forms",       active: true, feature: "CONSENT_FORMS" },
  { emoji: "🕘", labelKey: "modules.timetable", to: "/parent-timetable",   active: true, feature: "TIMETABLE" },
  { emoji: "🚌", labelKey: "modules.transport", to: "/parent-transport",   active: true, feature: "TRANSPORT" },
  { emoji: "📚", labelKey: "modules.learning", to: "/parent-lessons",     active: true, feature: "LESSON_PLANS" },
  { emoji: "🏡", labelKey: "modules.homeActivities", to: "/parent-home-activities", active: true, feature: "HOME_ACTIVITIES" },
  { emoji: "📊", labelKey: "modules.progress", to: "/parent-reports",     active: true, feature: "ASSESSMENTS" },
  { emoji: "💳", labelKey: "modules.fees", to: "/parent-fees",        active: true, feature: "BILLING" },
  { emoji: "⏰", labelKey: "modules.extraHours", to: "/parent-extra-hours", active: true, feature: "EXTRA_HOURS" },
  { emoji: "🛍️", labelKey: "modules.store", to: "/parent-store",       active: true, feature: "INVENTORY" },
  { emoji: "💉", labelKey: "modules.health", to: "/parent-health",      active: true, feature: "VACCINATION" },
];

const VIEW_KEY = "yd.parent.care.view";

function readView() {
  try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid"; } catch { return "grid"; }
}

export default function DailyCare() {
  const { t } = useTranslation("parent");
  const { children, views, loading } = useParentProfile();
  const [activeId, setActiveId] = useState(null);
  const navigate = useNavigate();
  // Tiles for modules the school's plan does not include, or that it has
  // switched off for parents, are not shown.
  const { planLocks } = useAuth();
  const modules = MODULES.filter(m =>
    !planLocks?.some(l => l.feature === m.feature) && (!m.view || (!loading && views?.[m.view] !== false)));
  const [view, setView] = useState(readView);
  const changeView = (v) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: keep it for this visit */ }
  };
  const open = (m) => m.active && m.to && navigate(m.to);

  useEffect(() => {
    if (!activeId && children.length) setActiveId(children[0].studentId);
  }, [children, activeId]);

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>

      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("dailyCare.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          {t("dailyCare.subtitle")} ☀️
        </p>
      </header>

      {/* Child selector (future-ready: switcher when multi-child, chip when single) */}
      <ChildSelector children={children} activeId={activeId} onSelect={setActiveId} />

      {/* Modules, as a grid or a list */}
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm }}>
          <span style={{ ...typography.caption, fontWeight: typography.weight.semibold, color: colors.text.muted, paddingLeft: spacing.xs }}>
            {t("dailyCare.modules")}
          </span>
          <ViewSwitch view={view} onChange={changeView} />
        </div>
        {view === "list" ? (
          <div style={{
            background: colors.surface.card, border: `1px solid ${colors.surface.border}`,
            borderRadius: radius.card, boxShadow: shadows.card, overflow: "hidden",
          }}>
            {modules.map((m, i) => (
              <ModuleRow key={m.labelKey} module={m} last={i === modules.length - 1} onOpen={() => open(m)} />
            ))}
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: spacing.md }}>
            {modules.map(m => (
              <ModuleCard key={m.labelKey} module={m} onOpen={() => open(m)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Child selector ──────────────────────────────────────────────────
function ChildSelector({ children, activeId, onSelect }) {
  if (!children.length) return null;
  const active = children.find(c => c.studentId === activeId) || children[0];

  // Single child → static chip. Multi-child → pill switcher.
  if (children.length === 1) {
    return (
      <div style={{
        display: "flex", alignItems: "center", gap: spacing.md,
        background: colors.surface.card, borderRadius: radius.card,
        boxShadow: shadows.card, padding: spacing.md,
      }}>
        <Avatar name={active.studentName} image={active.profileImage} />
        <div>
          <div style={{ ...typography.title, color: colors.text.primary }}>{active.studentName}</div>
          <div style={{ ...typography.caption, color: colors.text.muted }}>{active.class || "—"}</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", gap: spacing.sm, overflowX: "auto", paddingBottom: spacing.xs }}>
      {children.map(c => {
        const sel = c.studentId === activeId;
        return (
          <button key={c.studentId} onClick={() => onSelect(c.studentId)} style={{
            ...typography.caption, flexShrink: 0,
            padding: `${spacing.sm}px ${spacing.lg}px`, borderRadius: radius.pill, cursor: "pointer",
            fontWeight: typography.weight.bold,
            color: sel ? colors.text.onYellow : colors.text.secondary,
            background: sel ? colors.brand.gradient : colors.surface.card,
            border: `1px solid ${sel ? "transparent" : colors.surface.border}`,
            boxShadow: sel ? shadows.primary : "none",
          }}>
            {(c.studentName || "").split(" ")[0] || c.studentId}
          </button>
        );
      })}
    </div>
  );
}

// ── View switch ─────────────────────────────────────────────────────
function ViewSwitch({ view, onChange }) {
  const { t } = useTranslation("parent");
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
    <div role="group" aria-label={t("dailyCare.layout")} style={{
      display: "flex", gap: 2, padding: 2,
      border: `1px solid ${colors.surface.border}`, borderRadius: radius.md + 2, background: colors.surface.card,
    }}>
      {btn("grid", LayoutGrid, t("dailyCare.gridView"))}
      {btn("list", List, t("dailyCare.listView"))}
    </div>
  );
}

// ── Module row (list view) ──────────────────────────────────────────
function ModuleRow({ module, onOpen, last }) {
  const { t } = useTranslation("parent");
  const { emoji, labelKey, active, live } = module;
  const label = t(labelKey);
  return (
    <button
      onClick={onOpen}
      disabled={!active}
      style={{
        display: "flex", alignItems: "center", gap: spacing.md, width: "100%", minHeight: 60,
        padding: `${spacing.sm}px ${spacing.lg}px`, background: "none", border: "none",
        borderBottom: last ? "none" : `1px solid ${colors.surface.border}`,
        cursor: active ? "pointer" : "default", opacity: active ? 1 : 0.7,
        textAlign: "left", WebkitTapHighlightColor: "transparent",
      }}
    >
      <span style={{
        width: 38, height: 38, borderRadius: radius.md, flexShrink: 0,
        background: active ? colors.yellow100 : colors.gray100,
        border: `1px solid ${active ? colors.yellow200 : colors.surface.border}`,
        display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19,
      }}>{emoji}</span>
      <span style={{ ...typography.body, fontWeight: typography.weight.semibold, color: active ? colors.text.primary : colors.text.secondary, flex: 1, minWidth: 0 }}>
        {label}
      </span>
      {live && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: radius.pill, background: "#FEE2E2", border: "1px solid #FCA5A5", flexShrink: 0 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#EF4444" }} />
          <span style={{ fontSize: 10, fontWeight: typography.weight.bold, color: "#B91C1C", letterSpacing: "0.06em" }}>{t("dailyCare.live")}</span>
        </span>
      )}
      {active ? (
        <ChevronRight size={16} color={colors.text.faint} style={{ flexShrink: 0 }} />
      ) : (
        <span style={{ ...typography.meta, color: colors.text.muted, flexShrink: 0 }}>{t("dailyCare.comingSoon")}</span>
      )}
    </button>
  );
}

// ── Module card ─────────────────────────────────────────────────────
function ModuleCard({ module, onOpen }) {
  const { t } = useTranslation("parent");
  const { emoji, labelKey, active, live } = module;
  const label = t(labelKey);
  return (
    <button
      onClick={onOpen}
      disabled={!active}
      style={{
        position: "relative",
        display: "flex", flexDirection: "column", alignItems: "flex-start", gap: spacing.sm,
        minHeight: 132,
        padding: spacing.lg,
        borderRadius: radius.card,
        background: active ? colors.surface.card : colors.surface.raised,
        border: `1px solid ${active ? colors.yellow200 : colors.surface.border}`,
        boxShadow: active ? shadows.card : "none",
        cursor: active ? "pointer" : "default",
        opacity: active ? 1 : 0.7,
        textAlign: "left",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span style={{
        width: 48, height: 48, borderRadius: radius.md,
        background: active ? colors.yellow100 : colors.gray100,
        border: `1px solid ${active ? colors.yellow200 : colors.surface.border}`,
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 24,
        filter: active ? "none" : "grayscale(0.4)",
      }}>{emoji}</span>

      <span style={{ ...typography.title, color: active ? colors.text.primary : colors.text.secondary }}>
        {label}
      </span>

      {active ? (
        live ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: radius.pill, background: "#FEE2E2", border: "1px solid #FCA5A5" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#EF4444", flexShrink: 0 }} />
            <span style={{ fontSize: 10, fontWeight: typography.weight.bold, color: "#B91C1C", letterSpacing: "0.06em" }}>{t("dailyCare.live")}</span>
          </span>
        ) : (
        <span style={{ ...typography.meta, color: colors.yellow700, fontWeight: typography.weight.bold, display: "inline-flex", alignItems: "center", gap: 4 }}>
          {t("dailyCare.open")}
          <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke={colors.yellow700} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </span>
        )
      ) : (
        <span style={{
          ...typography.meta, fontWeight: typography.weight.bold,
          color: colors.text.muted, background: colors.gray100,
          border: `1px solid ${colors.surface.border}`,
          borderRadius: radius.pill, padding: `2px ${spacing.sm}px`,
        }}>{t("dailyCare.comingSoon")}</span>
      )}
    </button>
  );
}

function Avatar({ name, image }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  return (
    <div style={{
      width: 44, height: 44, borderRadius: radius.lg, flexShrink: 0,
      background: image ? `url(${image}) center/cover` : colors.brand.gradient,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: 18, fontWeight: typography.weight.extra, color: colors.text.onYellow,
    }}>{image ? "" : initial}</div>
  );
}
