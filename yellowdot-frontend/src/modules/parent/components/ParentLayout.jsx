/**
 * ParentLayout.jsx — Premium mobile-first parent app shell
 * ──────────────────────────────────────────────────────────
 * Completely separate from the staff MainLayout.
 * Feels like a modern parenting app, not a school CRM.
 *
 * Structure:
 *   ┌────────────────────┐
 *   │  Top bar           │  48px — logo, child switcher, profile, bell
 *   ├────────────────────┤
 *   │                    │
 *   │  Content           │  scrollable, warm ivory bg
 *   │                    │
 *   ├────────────────────┤
 *   │  Bottom tab bar    │  64px fixed — Home | Daily Care | Chat
 *   └────────────────────┘
 *
 * A school whose plan has no Parent Chat keeps Profile in the dock instead.
 */

import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { colors, spacing, radius, shadows, typography, layout } from "../theme";
import { useUnreadCount } from "../hooks/useNotifications";
import useChatUnread from "../hooks/useChatUnread";
import usePushNotifications from "../hooks/usePushNotifications";
import PushAlertsPrompt from "../../../components/PushAlertsPrompt";
import MascotBox from "../../../components/ui/MascotBox";
import LanguageWelcome from "../../../components/common/LanguageWelcome";
import { useAuth } from "../../../contexts/AuthContext";
import { shouldAskLanguage } from "../../../i18n/languages";
import * as parentTheme from "../theme";
import { ActiveChildProvider, useActiveChild } from "../contexts/ActiveChildContext";
import { PLATFORM_NAME } from "../../../config/environment";
import { useTranslation } from "react-i18next";

// ── Design tokens — sourced from the centralized Parent Module theme ──────────
// No hardcoded colours: everything maps to theme variables so the app reads as
// Yellow Dot the moment it opens.
const T = {
  bg:      colors.surface.background,
  surface: colors.surface.card,
  border:  colors.surface.border,
  gold:    colors.yellow500,
  text:    colors.text.primary,
  text2:   colors.text.secondary,
  text3:   colors.text.faint,
  radius:  radius.card,
};

// ── Bottom tab definitions ────────────────────────────────────────────────────
// Daily Care is the central, emphasized hub (raised button). Its mascot opens
// the lid while that page is showing.
// `labelKey` is looked up in the "parent" translations at render.
const TABS = [
  { path: "/parent-home",       labelKey: "layout.tabHome",      icon: HomeIcon                  },
  { path: "/parent-daily-care", labelKey: "layout.tabDailyCare", icon: null,        center: true },
];
const CHAT_TAB    = { path: "/parent-chat",    labelKey: "layout.tabChat",    icon: ChatIcon    };
const PROFILE_TAB = { path: "/parent-profile", labelKey: "layout.tabProfile", icon: ProfileIcon };

// ── Child switcher dropdown ───────────────────────────────────────────────────

function ChildSwitcher() {
  const { t } = useTranslation("parent");
  const { activeChild, children, setActiveId } = useActiveChild();
  const [open, setOpen] = useState(false);

  // Only render if there are multiple children
  if (!children || children.length <= 1) return null;

  return (
    <div style={{ position: "relative" }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display: "flex", alignItems: "center", gap: 6,
          padding: "5px 10px 5px 6px",
          borderRadius: radius.md,
          border: `1px solid ${colors.surface.border}`,
          background: colors.surface.raised,
          cursor: "pointer",
          fontSize: typography.size.xs,
          fontWeight: typography.weight.semibold,
          color: colors.text.primary,
          maxWidth: 160,
        }}
      >
        {/* Avatar */}
        {activeChild?.profileImage ? (
          <img src={activeChild.profileImage} alt="" style={{ width: 22, height: 22, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
        ) : (
          <div style={{
            width: 22, height: 22, borderRadius: "50%",
            background: colors.brand.glowSoft,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 11, fontWeight: typography.weight.bold, color: colors.yellow700, flexShrink: 0,
          }}>
            {(activeChild?.studentName || "?").charAt(0).toUpperCase()}
          </div>
        )}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {activeChild?.studentName?.split(" ")[0] || t("layout.selectChild")}
        </span>
        <svg width={10} height={10} viewBox="0 0 10 10" fill="none" style={{ flexShrink: 0 }}>
          <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <>
          {/* Backdrop */}
          <div style={{ position: "fixed", inset: 0, zIndex: 99 }} onClick={() => setOpen(false)} />
          {/* Dropdown */}
          <div style={{
            position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 100,
            background: colors.surface.card,
            border: `1px solid ${colors.surface.border}`,
            borderRadius: radius.lg,
            boxShadow: shadows.lg,
            minWidth: 180, overflow: "hidden",
          }}>
            <div style={{ padding: "8px 12px 6px", fontSize: 10, fontWeight: typography.weight.bold, color: colors.text.faint, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              {t("layout.switchChild")}
            </div>
            {children.map(child => {
              const isActive = child.studentId === activeChild?.studentId;
              return (
                <button
                  key={child.studentId}
                  onClick={() => { setActiveId(child.studentId); setOpen(false); }}
                  style={{
                    width: "100%", textAlign: "left",
                    padding: "9px 12px", border: "none",
                    background: isActive ? colors.brand.glowSoft : "transparent",
                    cursor: "pointer", display: "flex", alignItems: "center", gap: 8,
                  }}
                >
                  {child.profileImage ? (
                    <img src={child.profileImage} alt="" style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover" }} />
                  ) : (
                    <div style={{
                      width: 28, height: 28, borderRadius: "50%",
                      background: isActive ? colors.brand.glowSoft : colors.surface.raised,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 12, fontWeight: typography.weight.bold,
                      color: isActive ? colors.yellow700 : colors.text.secondary,
                    }}>
                      {(child.studentName || "?").charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div style={{ fontSize: 13, fontWeight: isActive ? typography.weight.bold : typography.weight.medium, color: isActive ? colors.yellow700 : colors.text.primary }}>
                      {child.studentName}
                    </div>
                    <div style={{ fontSize: 10.5, color: colors.text.faint }}>
                      {child.class || ""}
                    </div>
                  </div>
                  {isActive && (
                    <span style={{ marginLeft: "auto", fontSize: 14, color: colors.yellow600 }}>✓</span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ── Layout shell ──────────────────────────────────────────────────────────────

function ParentLayoutInner({ children }) {
  const { t } = useTranslation("parent");
  const { pathname } = useLocation();
  const { count: unreadCount } = useUnreadCount();
  const { planLocks } = useAuth();
  const hasChat = !planLocks?.some(l => l.feature === "PARENT_CHAT");
  const { any: chatUnread } = useChatUnread(hasChat);
  const onProfile = pathname === PROFILE_TAB.path;

  // Register FCM push notification token once on session start, silently when
  // permission is already granted; the card below asks from a tap otherwise.
  // The hook is fully safe: exits early if the browser doesn't support push,
  // or if permission is denied.
  const { enable: enablePush } = usePushNotifications();
  const { language } = useAuth();
  const [, setLanguageLater] = useState(false);   // re-render once "Later" is tapped

  return (
    <div style={{ minHeight: "100vh", background: T.bg, display: "flex", flexDirection: "column" }}>
      {/* First open: language first, alerts after (never both at once). */}
      <LanguageWelcome theme={parentTheme} onLater={() => setLanguageLater(true)} />
      {!shouldAskLanguage(language) && (
        <PushAlertsPrompt onEnable={enablePush} subtitle={t("layout.alertsSubtitle")} />
      )}

      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <header style={{
        position: "fixed", top: 0, left: 0, right: 0, zIndex: 50,
        height: layout.topbarHeight,
        background: colors.surface.backgroundTranslucent,
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderBottom: `1px solid ${T.border}`,
        display: "flex", alignItems: "center",
        padding: `0 ${spacing.xl}px`,
        justifyContent: "space-between",
      }}>
        {/* Logo mark */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {/* Decorative: the product name is written right beside it. */}
          <img
            src="/icons/logo-original.png"
            alt=""
            width={36}
            height={36}
            style={{ display: "block", objectFit: "contain", flexShrink: 0 }}
          />
          <span style={{ fontWeight: typography.weight.bold, fontSize: typography.size.sm, color: T.text, letterSpacing: typography.tracking.tight }}>
            {PLATFORM_NAME}
          </span>
        </div>

        {/* Right: child switcher (multi-child only) + profile + notification bell */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ChildSwitcher />
          {/* Profile; in the dock instead when there is no chat to put there */}
          {hasChat && <Link to={PROFILE_TAB.path} aria-label={t(PROFILE_TAB.labelKey)} aria-current={onProfile ? "page" : undefined} style={{
            width: 34, height: 34, borderRadius: radius.sm,
            background: onProfile ? colors.yellow100 : colors.surface.raised,
            border: `1px solid ${colors.surface.border}`,
            color: onProfile ? colors.yellow600 : colors.gray500,
            display: "flex", alignItems: "center", justifyContent: "center",
            textDecoration: "none",
          }}>
            <ProfileIcon active={onProfile} />
          </Link>}
          {/* Bell icon with unread badge */}
          <Link to="/parent-notifications" aria-label={t("layout.notifications")} style={{
            position: "relative",
            width: 34, height: 34, borderRadius: radius.sm,
            background: colors.surface.raised,
            border: `1px solid ${colors.surface.border}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            textDecoration: "none",
          }}>
            <BellIcon hasUnread={unreadCount > 0} />
            {unreadCount > 0 && (
              <span style={{
                position: "absolute", top: -5, right: -5,
                minWidth: 16, height: 16,
                background: colors.danger,
                color: colors.white,
                fontSize: 9,
                fontWeight: typography.weight.bold,
                borderRadius: radius.pill,
                display: "flex", alignItems: "center", justifyContent: "center",
                padding: "0 4px",
                border: `2px solid ${colors.surface.background}`,
                lineHeight: 1,
              }}>
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </Link>

        </div>
      </header>

      {/* ── Scrollable content ───────────────────────────────────────────── */}
      <main style={{
        flex: 1,
        marginTop: layout.topbarHeight,
        paddingBottom: 96,
        overflowY: "auto",
      }}>
        <div style={{
          maxWidth: layout.contentMax,
          margin: "0 auto",
          padding: `0 0 ${spacing.md}px 0`,
        }}>
          {children}
        </div>
      </main>

      {/* ── Floating iOS dock ───────────────────────────────────────────── */}
      <div style={{
        position: "fixed",
        bottom: `calc(${layout.safeBottom} + ${spacing.md}px)`,
        left: spacing.lg, right: spacing.lg, zIndex: 50,
        height: layout.dockHeight,
        background: colors.surface.backgroundTranslucent,
        backdropFilter: "blur(28px)",
        WebkitBackdropFilter: "blur(28px)",
        borderRadius: radius["2xl"],
        boxShadow: shadows.lg,
        display: "flex", alignItems: "stretch",
      }}>
        {[...TABS, hasChat ? CHAT_TAB : PROFILE_TAB].map(({ path, labelKey, icon: Icon, center }) => {
          const label = t(labelKey);
          const unread = path === CHAT_TAB.path && chatUnread;
          const active = pathname === path || (path !== "/parent-home" && pathname.startsWith(path));

          // ── Center "Daily Care" — raised, emphasized primary tab ──
          if (center) {
            return (
              <Link key={path} to={path} style={{
                flex: 1, position: "relative", textDecoration: "none", borderRadius: radius["2xl"],
                display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "flex-end",
                paddingBottom: 8,
              }}>
                <div style={{
                  position: "absolute", top: -24, left: "50%", transform: "translateX(-50%)",
                  width: 58, height: 58, borderRadius: radius.pill,
                  background: colors.yellow50,
                  display: "flex", alignItems: "flex-end", justifyContent: "center",
                  paddingBottom: 3, boxSizing: "border-box",
                  boxShadow: shadows.primary,
                  border: `3px solid ${colors.yellow500}`,
                }}><MascotBox open={active} /></div>
                <span style={{
                  fontSize: 9.5, fontWeight: typography.weight.bold,
                  letterSpacing: typography.tracking.wide,
                  color: active ? colors.yellow700 : colors.yellow600,
                }}>{label}</span>
              </Link>
            );
          }

          return (
            <Link key={path} to={path} aria-label={unread ? t("layout.messagesNewReply") : undefined} style={{
              flex: 1, display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center",
              gap: 3, textDecoration: "none",
              color: active ? colors.yellow700 : T.text3,
              transition: "color 0.18s",
              position: "relative",
              minHeight: 0,
              borderRadius: radius["2xl"],
            }}>
              {/* Active glow orb */}
              {active && (
                <div style={{
                  position: "absolute",
                  top: "50%", left: "50%",
                  transform: "translate(-50%, -58%)",
                  width: 50, height: 34,
                  borderRadius: 17,
                  background: colors.brand.glowSoft,
                  pointerEvents: "none",
                }} />
              )}
              <span style={{ position: "relative", display: "flex" }}>
                <Icon active={active} />
                {/* A reply the parent has not read */}
                {unread && (
                  <span style={{
                    position: "absolute", top: -4, right: -5, width: 11, height: 11, boxSizing: "border-box",
                    background: colors.danger, borderRadius: radius.pill,
                    border: `2px solid ${colors.surface.background}`,
                  }} />
                )}
              </span>
              <span style={{
                fontSize: 9.5,
                fontWeight: active ? typography.weight.bold : typography.weight.medium,
                letterSpacing: typography.tracking.wide,
                position: "relative",
              }}>{label}</span>
              {/* Active dot */}
              {active && (
                <div style={{
                  position: "absolute", bottom: 6,
                  width: 5, height: 5, borderRadius: radius.pill,
                  background: colors.brand.gradient,
                  boxShadow: shadows.primary,
                }} />
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

// ── Public export — wraps inner layout with the child context ─────────────────

export default function ParentLayout({ children }) {
  return (
    <ActiveChildProvider>
      <ParentLayoutInner>{children}</ParentLayoutInner>
    </ActiveChildProvider>
  );
}

// ── Icons ──────────────────────────────────────────────────────────────────────
const SZ = { width: 20, height: 20, fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" };

function BellIcon({ hasUnread }) {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none"
      stroke={hasUnread ? colors.yellow600 : colors.gray500}
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function ChatIcon({ active }) {
  return (
    <svg viewBox="0 0 24 24" {...SZ} strokeWidth={active ? "2.2" : "1.8"}>
      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.9 8.9 0 0 1-3.8-.8L3 21l1.9-5A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z" />
    </svg>
  );
}

function HomeIcon({ active }) {
  return (
    <svg viewBox="0 0 24 24" {...SZ} strokeWidth={active ? "2.2" : "1.8"}>
      <path d="M3 9.5L12 3l9 6.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1V9.5z" />
      <path d="M9 21V12h6v9" />
    </svg>
  );
}
function ProfileIcon({ active }) {
  return (
    <svg viewBox="0 0 24 24" {...SZ} strokeWidth={active ? "2.2" : "1.8"}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}
function CameraIcon({ active }) {
  return (
    <svg viewBox="0 0 24 24" {...SZ} strokeWidth={active ? "2.2" : "1.8"}>
      <path d="M23 7l-7 5 7 5V7z" />
      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
    </svg>
  );
}
