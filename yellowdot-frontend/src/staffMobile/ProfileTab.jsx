/**
 * ProfileTab.jsx — Staff mobile profile screen
 * ─────────────────────────────────────────────────────────────────────
 * Staff mobile feed — Parent-style UX plan (2026-07-31).
 * Phase 2 (2026-08-05): enriched to Parent ParentProfile.jsx's own depth —
 * which is itself fully read-only, so this isn't a lower bar than Parent,
 * it's the same one. No edit form: desktop's own Profile.jsx/
 * SecuritySettings.jsx save handlers are unwired stubs today, so building
 * real self-edit here would mean shipping a new backend endpoint just for
 * mobile — out of scope. Contact/Centers use only fields useAuth() already
 * exposes (zero new fetches); "Account & Security" deep-links to the
 * existing desktop /profile page — same "tap → existing desktop screen"
 * pattern every Care tile already uses.
 *
 * Deliberately NOT /settings/security: live-tested as Teacher and found
 * Access Restricted there (routeKey "settings" isn't granted below
 * admin/center_owner tiers — a real, pre-existing gap between what
 * Profile.jsx links to and what its own routeKey allows, out of scope to
 * fix since it means touching role permissions). /profile itself is
 * reachable for every role, shows the same account fields, and carries
 * its own Password & Security link from there.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { IdCard, ShieldCheck, Phone, Mail, Building2, Check } from "lucide-react";
import { colors, spacing, radius, shadows, typography } from "../theme/staffMobile";
import { useAuth } from "../contexts/AuthContext";
import { ROLE_HIERARCHY } from "../config/permissions";
import { PLATFORM_NAME } from "../config/environment";
import InstallAppButton from "../components/InstallAppButton";
import LanguagePicker from "../components/common/LanguagePicker";
import { useTranslation } from "react-i18next";
import { moduleName, roleName } from "./names";

const THEME = { colors, spacing, radius, shadows, typography };

function Row({ icon: Icon, label, value }) {
  if (!value) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: spacing.md, padding: `${spacing.md}px 0` }}>
      <span style={{
        width: 34, height: 34, borderRadius: radius.md, flexShrink: 0,
        background: colors.yellow100, border: `1px solid ${colors.yellow200}`,
        display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <Icon size={16} strokeWidth={1.8} color={colors.yellow700} />
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ ...typography.meta, color: colors.text.faint }}>{label}</div>
        <div style={{ ...typography.caption, fontWeight: typography.weight.semibold, color: colors.text.primary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {value}
        </div>
      </div>
    </div>
  );
}

const centerId   = (c) => (typeof c === "string" ? c : c?.id || "");
const centerName = (c) => (typeof c === "string" ? c : c?.name || c?.label || c?.id || "")
  .replace(/-/g, " ").replace(/\b\w/g, ch => ch.toUpperCase());

/** Pick a branch. Shown only to people who work in more than one. */
function BranchSwitcher({ centers, active, onSelect }) {
  const { t } = useTranslation("staff");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function choose(id) {
    if (id === active || busy) return;
    setBusy(id); setError("");
    try { await onSelect(id); }
    catch { setError(t("profile.branchFailed")); }
    finally { setBusy(""); }
  }

  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card,
      boxShadow: shadows.card, padding: `${spacing.md}px ${spacing.lg}px`, marginBottom: spacing.lg,
    }}>
      <div style={{ ...typography.meta, color: colors.text.faint }}>{t("profile.branch")}</div>
      {centers.map(c => {
        const id = centerId(c);
        const on = id === active;
        return (
          <button
            key={id} onClick={() => choose(id)} disabled={!!busy} aria-pressed={on}
            style={{
              display: "flex", alignItems: "center", gap: spacing.sm, width: "100%", minHeight: 44,
              background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left",
              ...typography.body, fontWeight: on ? typography.weight.bold : typography.weight.medium,
              color: colors.text.primary, opacity: busy && busy !== id ? 0.5 : 1,
            }}
          >
            <span style={{ flex: 1 }}>{centerName(c)}{busy === id ? "…" : ""}</span>
            {on && <Check size={18} strokeWidth={2.4} color={colors.yellow700} />}
          </button>
        );
      })}
      {error && <div role="alert" style={{ ...typography.caption, color: colors.dangerStrong, paddingBottom: spacing.sm }}>{error}</div>}
    </div>
  );
}

function LinkRow({ icon: Icon, label, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        width: "100%",
        display: "flex", alignItems: "center", gap: spacing.md,
        background: colors.surface.card,
        border: `1px solid ${colors.surface.border}`,
        borderRadius: radius.card,
        padding: spacing.lg,
        textAlign: "left",
        cursor: "pointer",
        marginBottom: spacing.sm,
      }}
    >
      <span style={{
        width: 34, height: 34, borderRadius: radius.md, flexShrink: 0,
        background: colors.yellow100, border: `1px solid ${colors.yellow200}`,
        display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <Icon size={16} strokeWidth={1.8} color={colors.yellow700} />
      </span>
      <span style={{ ...typography.title, color: colors.text.primary, flex: 1 }}>{label}</span>
      <span style={{ color: colors.text.faint, fontSize: 16 }}>›</span>
    </button>
  );
}

export default function ProfileTab() {
  const navigate = useNavigate();
  const { user, role, logout, selectCenter, isDeveloper, devRole, setDevRole } = useAuth();
  const { t } = useTranslation("staff");
  const name = user?.name || t("profile.staff");
  const initial = name.charAt(0).toUpperCase();
  const roleLabel = roleName(role);
  const centers = Array.isArray(user?.centers) ? user.centers : [];

  return (
    <div style={{ padding: `${spacing.lg}px ${spacing.lg}px 0` }}>
      <div style={{ ...typography.h1, color: colors.text.primary, marginBottom: spacing.lg }}>
        {t("profile.title")}
      </div>

      <div style={{
        display: "flex", alignItems: "center", gap: spacing.md,
        background: colors.surface.card, borderRadius: radius.card,
        boxShadow: shadows.card, padding: spacing.lg, marginBottom: spacing.lg,
      }}>
        <div style={{
          width: 56, height: 56, borderRadius: "50%",
          background: colors.brand.glowSoft,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 22, fontWeight: typography.weight.bold, color: colors.yellow700,
          flexShrink: 0,
        }}>
          {initial}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ ...typography.title, color: colors.text.primary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {name}
          </div>
          <div style={{ ...typography.caption, color: colors.text.muted, marginTop: 2 }}>
            {roleLabel}
          </div>
          {user?.email && (
            <div style={{ ...typography.meta, color: colors.text.faint, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {user.email}
            </div>
          )}
        </div>
      </div>

      <div style={{
        background: colors.surface.card, borderRadius: radius.card,
        boxShadow: shadows.card, padding: `0 ${spacing.lg}px`, marginBottom: spacing.lg,
      }}>
        <Row icon={Phone} label={t("profile.mobile")} value={user?.mobile} />
        <Row icon={Mail} label={t("profile.email")} value={user?.email} />
        <Row icon={Building2} label={t("profile.center")} value={centerName(user?.activeCenter)} />
      </div>

      {centers.length > 1 && (
        <BranchSwitcher centers={centers} active={user?.activeCenter} onSelect={selectCenter} />
      )}

      {/* App language — only when the school offers more than English */}
      <LanguagePicker theme={THEME} style={{ marginBottom: spacing.lg }} />

      {/* The sidebar's Role Switcher, for the people who had it there. */}
      {isDeveloper && (
        <label style={{
          display: "flex", alignItems: "center", gap: spacing.md,
          background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
          padding: `${spacing.md}px ${spacing.lg}px`, marginBottom: spacing.lg,
          ...typography.body, color: colors.text.primary,
        }}>
          <span style={{ flex: 1 }}>{t("profile.viewAs")}</span>
          <select
            value={devRole || ""}
            onChange={e => setDevRole(e.target.value || null)}
            style={{ minHeight: 44, border: "none", background: "none", fontSize: 16, color: colors.text.primary }}
          >
            <option value="">{t("profile.ownRole")}</option>
            {ROLE_HIERARCHY.filter(r => r !== "parent").map(r => <option key={r} value={r}>{roleName(r)}</option>)}
          </select>
        </label>
      )}

      <LinkRow icon={IdCard} label={moduleName("my_visitors", "My Visitors")} onClick={() => navigate("/my-visitors")} />
      <LinkRow icon={ShieldCheck} label={t("profile.security")} onClick={() => navigate("/profile")} />

      <button
        onClick={() => logout("user_initiated")}
        style={{
          width: "100%",
          background: colors.surface.card,
          border: `1px solid ${colors.surface.border}`,
          borderRadius: radius.card,
          padding: spacing.lg,
          textAlign: "left",
          cursor: "pointer",
          ...typography.title,
          color: colors.dangerStrong,
        }}
      >
        {t("profile.signOut")}
      </button>

      <div style={{ textAlign: "center", marginTop: spacing.lg }}>
        <InstallAppButton variant="link" />
      </div>

      <div style={{ ...typography.meta, color: colors.text.faint, textAlign: "center", marginTop: spacing.lg }}>
        {PLATFORM_NAME}
      </div>
    </div>
  );
}
