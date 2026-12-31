/**
 * PageSectionTabs — the tab strip across the top of every page in a tabbed area.
 * The sidebar links to an area; this strip moves between the pages inside it.
 * Tabs the user cannot open are hidden, using the same can(routeKey) check as
 * the sidebar. Renders nothing outside a tabbed area, or when one tab is left.
 *
 * A section with a `title` also gets one shared heading (sectionFrame.js), and
 * a tab with `subs` gets a second, smaller strip for the pages inside it.
 */
import { useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { isBypassRole } from "../config/permissions";
import { findPageSection, openPath, tabLabel } from "../config/pageSections";
import { useIsMobile } from "../hooks/useIsMobile";
import { SectionContext, useSectionCounts } from "./sectionFrame";
import { Tabs } from "./ui";

function Strips({ found }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { can, role, devRole } = useAuth();
  const { t: tr } = useTranslation("staff");
  const isPhone = useIsMobile();   // only the phone app is translated
  const counts = useSectionCounts();

  const bypass = isBypassRole(devRole || role);
  const canOpen = key => bypass || can(key);
  const tabs = found.section.tabs
    .filter(t => !(t.desktopOnly && isPhone))
    .map(t => ({ tab: t, path: openPath(t, canOpen) })).filter(t => t.path);
  const subs = found.active.plain ? [] : (found.active.subs || []).filter(s => canOpen(s.routeKey));
  const go = path => { if (path !== pathname) navigate(path); };

  return (
    <>
      {tabs.length > 1 && (
        <div className="yd-staff-tabs">
          <Tabs
            tabs={tabs.map(({ tab, path }) => {
              const label = tabLabel(tab, canOpen);
              return { id: path, label: isPhone && tab.id ? tr(`modules.${tab.id}`, { defaultValue: label }) : label, count: counts[tab.countKey] || undefined };
            })}
            activeTab={openPath(found.active, canOpen)}
            onChange={go}
          />
        </div>
      )}
      {subs.length > 1 && (
        <div className="yd-staff-tabs">
          <Tabs variant="pill" tabs={subs.map(s => ({ id: s.path, label: s.label }))} activeTab={found.sub?.path} onChange={go} />
        </div>
      )}
    </>
  );
}

/** Route wrapper: the shared heading and tab strip, then the page. */
export function PageSection({ children }) {
  const { pathname } = useLocation();
  const isPhone = useIsMobile();
  const [sub, setSub] = useState(null);
  const [actions, setActions] = useState(null);
  const found = findPageSection(pathname);
  const titled = !!found?.section.title && !isPhone;
  const frame = useMemo(() => (titled ? { sub, actions } : null), [titled, sub, actions]);

  if (!found) return children;
  if (!titled) return <><Strips found={found} />{children}</>;
  return (
    <SectionContext.Provider value={frame}>
      <div className="yd-section">
        <header className="yd-section-head">
          <h1>{found.section.title}</h1>
          <span className="yd-section-sub" ref={setSub} />
          <div className="yd-section-actions" ref={setActions} />
        </header>
        <Strips found={found} />
        {children}
      </div>
    </SectionContext.Provider>
  );
}

/** Old address of a page that moved; what follows the "?" goes along, so notification links keep working. */
export function MovedTo({ path }) {
  const { search } = useLocation();
  return <Navigate to={`${path}${search}`} replace />;
}
