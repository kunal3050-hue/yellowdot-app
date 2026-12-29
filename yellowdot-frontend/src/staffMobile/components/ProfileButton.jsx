/** ProfileButton.jsx — the signed-in person's initial, top right. Opens Profile. */
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { colors, typography } from "../../theme/staffMobile";

export default function ProfileButton({ active = false, replace = false }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation("staff");
  const firstName = (user?.name || "").split(" ")[0];

  return (
    <button
      type="button"
      onClick={() => navigate("/staff-mobile?tab=profile", { replace })}
      aria-label={firstName ? t("shell.profileOf", { name: firstName }) : t("shell.profile")}
      aria-current={active ? "page" : undefined}
      style={{
        width: 44, height: 44, flexShrink: 0, padding: 0, border: "none", background: "none",
        display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
      }}
    >
      <span aria-hidden="true" style={{
        width: 32, height: 32, borderRadius: "50%", boxSizing: "border-box",
        background: active ? colors.yellow100 : colors.brand.glowSoft,
        border: active ? `2px solid ${colors.yellow500}` : `1px solid ${colors.surface.border}`,
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 13, fontWeight: typography.weight.bold, color: colors.yellow700,
      }}>
        {(user?.name || "?").charAt(0).toUpperCase()}
      </span>
    </button>
  );
}
