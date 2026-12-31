/**
 * StaffDock.jsx — Home / Care / Parents Chat, the staff phone app's bottom bar.
 * Profile is top right (ProfileButton). Someone who cannot open Parent Chat, by
 * role or by the school's plan, gets Profile here instead of a dead button.
 *
 * Used by Staff Home and, through MainLayout, by every module, so it never
 * disappears when one is opened. The tab lives in the address
 * (/staff-mobile?tab=care): Back from a module returns to the tab it was
 * opened from instead of always landing on Home.
 */
import { useNavigate } from "react-router-dom";
import { Home, MessageCircle, User } from "lucide-react";
import MascotBox from "../../components/ui/MascotBox";
import { useStaffUnread } from "../../hooks/useStaffUnread";
import { useStaffChat } from "../../hooks/useStaffChat";
import { colors, radius, shadows, typography, layout } from "../../theme/staffMobile";
import { useTranslation } from "react-i18next";

// Care is the center, raised/emphasized tab — same treatment and position as
// the parent app's "Daily Care" dock button. It is the "go do something" hub.
// Its mascot opens the lid while Care, or a module opened from it, is showing.
const TABS = [
  { id: "home",    icon: Home },
  { id: "care",    center: true },
];
const CHAT_TAB    = { id: "chat",    icon: MessageCircle };
const PROFILE_TAB = { id: "profile", icon: User };

export default function StaffDock({ activeTab, replace = false }) {
  const navigate = useNavigate();
  const { t } = useTranslation("staff");
  const unread = useStaffUnread();   // the bell is on Home, so Home carries the dot
  const { hasChat, unread: chatUnread } = useStaffChat();
  const open = (id) => {
    // Chat is a page of its own, so Back returns to the tab it was opened from.
    if (id === "chat") navigate("/chat", { replace: activeTab === "chat" });
    else navigate(id === "home" ? "/staff-mobile" : `/staff-mobile?tab=${id}`, { replace });
  };
  const dots = {
    home: unread > 0 && t("shell.unread"),
    chat: chatUnread > 0 && t("shell.chatUnread"),
  };

  return (
    <nav aria-label={t("shell.mainNav")} style={{
      position: "fixed",
      bottom: 0, left: 0, right: 0,
      // Below the z-50 that sheets and dialogs use, so a form covers the dock.
      zIndex: 40,
      height: layout.dockHeight,
      paddingBottom: layout.safeBottom,
      boxSizing: "content-box",
      // Solid: rows scrolling underneath must not show through.
      background: colors.surface.card,
      borderTop: `1px solid ${colors.surface.border}`,
      display: "flex", alignItems: "stretch",
    }}>
      {[...TABS, hasChat ? CHAT_TAB : PROFILE_TAB].map(({ id, icon: Icon, center }) => {
        const label = t(`nav.${id}`);
        const active = activeTab === id;

        if (center) {
          return (
            <button
              key={id}
              className="yd-dock-btn"
              onClick={() => open(id)}
              aria-current={active ? "page" : undefined}
              style={{
                flex: 1, position: "relative", border: "none", background: "none", cursor: "pointer",
                display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "flex-end",
                paddingBottom: 8,
              }}
            >
              <div style={{
                position: "absolute", top: -24, left: "50%", transform: "translateX(-50%)",
                width: 58, height: 58, borderRadius: radius.pill,
                background: colors.yellow50,
                display: "flex", alignItems: "flex-end", justifyContent: "center",
                paddingBottom: 3, boxSizing: "border-box",
                boxShadow: shadows.primary,
                border: `3px solid ${colors.yellow500}`,
              }}>
                <MascotBox open={active} />
              </div>
              <span style={{
                fontSize: 9.5, fontWeight: typography.weight.bold,
                letterSpacing: typography.tracking.wide,
                color: active ? colors.yellow700 : colors.yellow600,
              }}>{label}</span>
            </button>
          );
        }

        return (
          <button
            key={id}
            className="yd-dock-btn"
            onClick={() => open(id)}
            aria-current={active ? "page" : undefined}
            style={{
              flex: 1, display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center", gap: 3,
              background: "none", border: "none", cursor: "pointer",
              color: active ? colors.yellow700 : colors.text.faint,
              position: "relative",
            }}
          >
            {active && (
              <div style={{
                position: "absolute", top: "50%", left: "50%",
                transform: "translate(-50%, -58%)",
                width: 50, height: 34, borderRadius: 17,
                background: colors.brand.glowSoft,
                pointerEvents: "none",
              }} />
            )}
            <Icon size={20} strokeWidth={active ? 2.2 : 1.8} style={{ position: "relative" }} />
            {dots[id] && !active && (
              <span role="img" aria-label={dots[id]} style={{
                position: "absolute", top: 12, left: "calc(50% + 7px)", width: 9, height: 9, boxSizing: "border-box",
                borderRadius: radius.pill, background: "#DC2626", border: `1.5px solid ${colors.surface.card}`,
              }} />
            )}
            <span style={{
              fontSize: 9.5,
              fontWeight: active ? typography.weight.bold : typography.weight.medium,
              letterSpacing: typography.tracking.wide,
              position: "relative",
            }}>{label}</span>
            {active && (
              <div style={{
                position: "absolute", bottom: 6,
                width: 5, height: 5, borderRadius: radius.pill,
                background: colors.brand.gradient,
                boxShadow: shadows.primary,
              }} />
            )}
          </button>
        );
      })}
    </nav>
  );
}
