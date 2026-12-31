/**
 * FranchiseRoute — guards and frames the franchise head office pages.
 *
 * Not ProtectedRoute: that one asks school questions (which centre, is the
 * school's package paid) and a head office has no school. The API is what
 * enforces this; here it only sends people to the page that is theirs.
 * Desktop only, by agreement: a phone-sized screen is asked for a computer.
 */
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Monitor } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useIsMobile } from "../../hooks/useIsMobile";
import ConsoleShell from "../../layouts/ConsoleShell";

const NAV = [
  { to: "/franchise-hq",            label: "Overview",   icon: "📊", end: true },
  { to: "/franchise-hq/franchises", label: "Franchises", icon: "🏫" },
  { to: "/franchise-hq/royalty",    label: "Royalty",    icon: "🧾" },
  { to: "/franchise-hq/audits",     label: "Audits",     icon: "✅" },
  { to: "/franchise-hq/curriculum", label: "Curriculum", icon: "📚" },
  { to: "/franchise-hq/enquiries",  label: "Enquiries",  icon: "🤝" },
];

export default function FranchiseRoute({ children }) {
  const { isAuthenticated, loading, role, user, logout, policyAcceptanceRequired } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isPhone = useIsMobile();

  if (loading) return null;   // the splash covers this
  if (!isAuthenticated) return <Navigate to="/login" state={{ from: location }} replace />;
  if (role !== "franchise_hq") return <Navigate to="/" replace />;
  if (policyAcceptanceRequired) return <Navigate to="/accept-terms" state={{ from: location }} replace />;

  async function signOut() {
    try { await logout(); } catch { navigate("/login", { replace: true }); }
  }

  if (isPhone) {
    return (
      <div style={{ padding: "64px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
        <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
        <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open head office on a computer</h1>
        <p style={{ color: "var(--yd-text-muted)", fontSize: 14 }}>
          It uses wide tables, so it only works on a laptop or desktop. Sign in there with the same account.
        </p>
        <button type="button" className="btn btn-outline" onClick={signOut} style={{ marginTop: 12 }}>Sign out</button>
      </div>
    );
  }

  return (
    <ConsoleShell
      brand={{ mark: "🏢", title: "Head office", sub: "Franchise" }}
      nav={NAV}
      who={{ name: user?.name || user?.email || "—", role: "Head office" }}
      onSignOut={signOut}
      flush
    >
      {children}
    </ConsoleShell>
  );
}
