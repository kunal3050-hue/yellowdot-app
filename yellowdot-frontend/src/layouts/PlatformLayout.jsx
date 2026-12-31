/**
 * PlatformLayout.jsx — shell for the platform operator console
 * ──────────────────────────────────────────────────────────────────────
 * The console manages preschools: which are live, what plan they are on,
 * suspending them, impersonating into them. That is work done ACROSS
 * tenants, so it has no business wearing one school's chrome.
 *
 * Until now these pages rendered inside MainLayout, which meant managing
 * every school on the platform while a single school's sidebar, branding
 * and tenant switcher sat around the page — easy to misread which context
 * you were acting in, when the actions include suspending a school.
 *
 * The frame itself is ConsoleShell, shared with the franchise head office.
 */

import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import ConsoleShell from "./ConsoleShell";
import { canViewReleases, canManageTenants } from "../config/permissions";

// `requires`, when set, hides the link from a role that would be refused at
// the route (PlatformRoute requires=…) anyway.
const NAV = [
  { to: "/platform/tenants",   label: "Preschools",      icon: "🏫" },
  { to: "/platform/signups",   label: "Sign-ups",        icon: "📨", requires: canManageTenants },
  { to: "/platform/centre-groups", label: "Centre Groups", icon: "🔗", requires: canManageTenants },
  { to: "/platform/head-offices", label: "Head Offices", icon: "🏢", requires: canManageTenants },
  { to: "/platform/packages",  label: "Packages",        icon: "📦", requires: canManageTenants },
  { to: "/platform/analytics", label: "Analytics",       icon: "📈" },
  { to: "/platform/audit",     label: "Audit Log",       icon: "📋" },
  { to: "/platform/health",    label: "Health",          icon: "🩺", requires: canViewReleases },
  { to: "/platform/releases",  label: "Staged Releases", icon: "🚀", requires: canViewReleases },
  { to: "/platform/build",     label: "Release & Build", icon: "🔖", requires: canViewReleases },
];

export default function PlatformLayout({ children }) {
  const { user, role, logout } = useAuth();
  const navigate = useNavigate();

  async function handleSignOut() {
    try {
      await logout();
    } catch {
      navigate("/platform/login", { replace: true });
    }
  }

  return (
    <ConsoleShell
      brand={{ mark: "⚙️", title: "KUE BOXS", sub: "Platform" }}
      nav={NAV.filter(item => !item.requires || item.requires(role))}
      who={{ name: user?.name || user?.email || "—", role: role || "unknown" }}
      onSignOut={handleSignOut}
      /* The console is a different job from running a school, but it is
         the same person and the same session — this is a context switch,
         not a second sign-in. */
      foot={<a className="yd-pl-foot-btn" href="/">← School app</a>}
    >
      {children}
    </ConsoleShell>
  );
}
