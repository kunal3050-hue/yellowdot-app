/**
 * StaffHome.jsx — Staff Home: mobile-first shell, Parent Home's visual language
 * ─────────────────────────────────────────────────────────────────────
 * Step 1 of the Staff Home plan (2026-07-31): reproduce Parent Home's
 * overall mobile-first experience for Staff — mobile header, greeting/
 * staff-identity area, feed/card layout, bottom navigation (Home/Care/
 * Profile) — as one clean, common experience. No Teacher/Reception/
 * Accountant/Principal/Centre Owner variants, no new role permissions,
 * no "Staff App Controls" panel, no destination-module redesign. How
 * permissions populate this shell further is a deliberately separate,
 * later decision.
 *
 * Structurally parallel to modules/parent/components/ParentLayout.jsx
 * (fixed translucent top bar, scrollable centered content, floating
 * rounded bottom dock) but Staff-owned end to end and completely
 * separate: built from theme/staffMobile tokens only (a hand-duplicated
 * copy of Parent's theme, not an import), zero imports from
 * modules/parent/. Parent Home is not modified by this file in any way.
 *
 * Tabs are fixed (Home / Care / Profile) and live in the address
 * (/staff-mobile?tab=care), so Back from a module returns to its tab.
 * StaffDock is the same bar every module shows on a phone.
 * Permission-driven variation happens INSIDE each tab's content
 * (HomeFeed/CareFeed already resolve the signed-in user's capabilities
 * via the existing Widget/Task Engine hooks, reused as-is) — this shell
 * itself holds no role branching, same "no role branch in this file"
 * discipline Dashboard.jsx/Care.jsx already state.
 */
import { useNavigate, useSearchParams } from "react-router-dom";
import { Bell } from "lucide-react";
import * as staffTheme from "../theme/staffMobile";
import { colors, spacing, typography, layout } from "../theme/staffMobile";
import { PLATFORM_NAME } from "../config/environment";
import { useAuth } from "../contexts/AuthContext";
import HomeFeed from "./HomeFeed";
import CareFeed from "./CareFeed";
import ProfileTab from "./ProfileTab";
import StaffDock from "./components/StaffDock";
import UnreadBadge from "../components/staffNotifications/UnreadBadge";
import { useTranslation } from "react-i18next";
import LanguageWelcome from "../components/common/LanguageWelcome";

const TABS = { home: HomeFeed, care: CareFeed, profile: ProfileTab };

export default function StaffHome() {
  const [params, setParams] = useSearchParams();
  const activeTab = TABS[params.get("tab")] ? params.get("tab") : "home";
  const { user } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation("staff");
  const firstName = (user?.name || "").split(" ")[0];
  const initial = (user?.name || "?").charAt(0).toUpperCase();

  const ActiveContent = TABS[activeTab];

  return (
    <div style={{ minHeight: "100vh", background: colors.surface.background, display: "flex", flexDirection: "column" }}>
      {/* Asked once, on the first open after sign-in, if the school offers more than English. */}
      <LanguageWelcome theme={staffTheme} />

      {/* ── Mobile header ───────────────────────────────────────────── */}
      <header style={{
        position: "fixed", top: 0, left: 0, right: 0, zIndex: 50,
        height: layout.topbarHeight,
        background: colors.surface.backgroundTranslucent,
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderBottom: `1px solid ${colors.surface.border}`,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: `0 ${spacing.xl}px`,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {/* Decorative: the product name is written right beside it. */}
          <img
            src="/icons/logo-original.png"
            alt=""
            width={36}
            height={36}
            style={{ display: "block", objectFit: "contain", flexShrink: 0 }}
          />
          <span style={{ fontWeight: typography.weight.bold, fontSize: typography.size.sm, color: colors.text.primary, letterSpacing: typography.tracking.tight }}>
            {PLATFORM_NAME}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: spacing.sm }}>
        <button
          onClick={() => navigate("/notifications")}
          style={{
            position: "relative", width: 44, height: 44, border: "none", background: "none",
            display: "flex", alignItems: "center", justifyContent: "center",
            color: colors.text.primary, cursor: "pointer",
          }}
          aria-label={t("shell.notifications")}
        >
          <Bell size={21} strokeWidth={1.9} />
          <UnreadBadge />
        </button>
        <button
          onClick={() => setParams({ tab: "profile" }, { replace: true })}
          style={{
            width: 32, height: 32, borderRadius: "50%",
            background: colors.brand.glowSoft,
            border: `1px solid ${colors.surface.border}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 13, fontWeight: typography.weight.bold, color: colors.yellow700,
            cursor: "pointer",
          }}
          aria-label={firstName ? t("shell.profileOf", { name: firstName }) : t("shell.profile")}
        >
          {initial}
        </button>
        </div>
      </header>

      {/* ── Scrollable content ──────────────────────────────────────── */}
      <main style={{ flex: 1, marginTop: layout.topbarHeight, paddingBottom: 96, overflowY: "auto" }}>
        <div style={{ maxWidth: layout.contentMax, margin: "0 auto", padding: `0 0 ${spacing.md}px 0` }}>
          <ActiveContent />
        </div>
      </main>

      <StaffDock activeTab={activeTab} replace />
    </div>
  );
}
