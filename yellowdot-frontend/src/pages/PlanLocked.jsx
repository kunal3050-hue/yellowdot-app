/**
 * PlanLocked — shown in place of a page the school's plan does not include.
 *
 * Menus already hide these pages, so this is reached from a bookmark, an old
 * notification, or a link someone shared. Parents are not told about plans:
 * what the school pays for is not their business, and they cannot change it.
 */
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { PLATFORM_NAME } from "../config/environment";

export default function PlanLocked({ lock }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const isParent = role === "parent";

  return (
    <div style={{
      minHeight: "100vh", background: "var(--yd-bg)", fontFamily: "var(--yd-font)",
      display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
    }}>
      <div style={{ maxWidth: 440, textAlign: "center" }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--yd-charcoal)", margin: "0 0 10px" }}>
          {isParent ? `${lock.label} isn't available` : `${lock.label} isn't in your plan`}
        </h1>
        <p style={{ fontSize: 14, lineHeight: 1.6, color: "var(--yd-text-soft)", margin: "0 0 22px" }}>
          {isParent
            ? "Your school doesn't use this part of the app."
            : `It comes with the ${lock.requiredPlan} plan. To upgrade, the school's owner can contact ${PLATFORM_NAME}. Anything already saved here is kept.`}
        </p>
        <button
          onClick={() => navigate("/")}
          style={{
            padding: "11px 20px", borderRadius: "var(--yd-radius-button)",
            background: "var(--yd-yellow)", border: "1px solid var(--yd-yellow)", color: "var(--yd-black)",
            fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
          }}
        >
          Back to home
        </button>
      </div>
    </div>
  );
}
