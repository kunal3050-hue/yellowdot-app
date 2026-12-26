/**
 * Control Center — src/pages/quickNavigation/
 * ─────────────────────────────────────────────────────────────────────
 * Where staff land after login (see RootRedirect in App.jsx). Top to bottom:
 * a hero with search, one-tap actions and today's figures; the user's pinned
 * and recent pages; then every module they can open, one panel per category.
 *
 * No business logic lives here — everything links to an existing route, and
 * visibility is the same can(routeKey) check used app-wide.
 *
 * The route (/quick-navigation), folder name, qnd- class prefix and
 * localStorage keys still say "quick navigation" on purpose: they are stable
 * identifiers, so renaming the page never reset anyone's pins.
 */
import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SearchX } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { EmptyState } from "../../components/ui";
import { useNow } from "../../hooks/useNow";
import { useIsMobile } from "../../hooks/useIsMobile";
import { greeting } from "../../utils/greeting";
import { SCHOOL_TIMEZONE } from "../../utils/schoolDate";
import { MODULES_BY_ID, SECTIONS } from "./modules";
import useRecentModules from "./useRecentModules";
import useFavouriteModules from "./useFavouriteModules";
import DashboardMetrics from "./components/DashboardMetrics";
import ModuleSection from "./components/ModuleSection";
import QuickActions from "./components/QuickActions";
import QuickSearch from "./components/QuickSearch";
import Shortcuts from "./components/Shortcuts";

export default function QuickNavigation() {
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const now = useNow(60_000);
  const { recentIds, recordVisit } = useRecentModules();
  const { favouriteIds, toggleFavourite, pinFavourite } = useFavouriteModules();
  const [query, setQuery] = useState("");

  // Desktop-only modules (Report Center) never appear on a phone, pinned or not.
  const isPhone = useIsMobile();
  const allowed = useCallback(
    (m) => m && !(isPhone && m.desktopOnly) && (!m.routeKey || can(m.routeKey)),
    [can, isPhone],
  );

  // A category name matches everything in it, so "security" finds CCTV.
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (text) => text.toLowerCase().includes(q);
    return SECTIONS
      .map((s) => ({ ...s, items: s.items.filter((m) => allowed(m) && (hit(s.label) || hit(m.label) || hit(m.description))) }))
      .filter((s) => s.items.length > 0);
  }, [query, allowed]);

  const pinned = favouriteIds.map((id) => MODULES_BY_ID[id]).filter(allowed);
  const recent = recentIds.filter((id) => !favouriteIds.includes(id)).map((id) => MODULES_BY_ID[id]).filter(allowed);

  function openFirstMatch() {
    const first = query.trim() && sections[0]?.items[0];
    if (!first) return;
    recordVisit(first.id);
    navigate(first.path);
  }

  const name = (user?.name || "").trim().split(/\s+/)[0];
  const date = new Date(now).toLocaleDateString("en-IN", { timeZone: SCHOOL_TIMEZONE, weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="qnd-page">
      <div className="qnd-root">
        <header className="qnd-hero">
          <p className="qnd-hero-top yd-page-heading"><b>{greeting(now)}{name ? `, ${name}` : ""}</b><span>{date}</span></p>
          <h1 className="yd-page-heading">Control Center</h1>
          <QuickSearch query={query} onQueryChange={setQuery} onSubmit={openFirstMatch} />
          <QuickActions />
          <DashboardMetrics />
        </header>

        {!query.trim() && (
          <Shortcuts pinned={pinned} recent={recent} onVisit={recordVisit} onPin={pinFavourite} />
        )}

        {sections.length > 0 ? (
          <div className="qnd-panels">
            {sections.map((section) => (
              <ModuleSection
                key={section.id}
                section={section}
                favouriteIds={favouriteIds}
                onVisit={recordVisit}
                onTogglePin={toggleFavourite}
                query={query}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            variant="filtered"
            icon={<SearchX size={32} strokeWidth={1.5} />}
            title={query.trim() ? `No pages match "${query.trim()}"` : "No pages available"}
            description={query.trim() ? "Try a shorter word, or clear the search to see everything." : "Ask your administrator to give your role access."}
            secondaryAction={query.trim() ? { label: "Clear search", onClick: () => setQuery("") } : undefined}
          />
        )}
      </div>
    </div>
  );
}
