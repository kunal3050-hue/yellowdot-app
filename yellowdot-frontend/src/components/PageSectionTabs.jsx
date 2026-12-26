/**
 * PageSectionTabs — the tab strip across the top of every page in a tabbed area.
 * The sidebar links to an area; this strip moves between the pages inside it.
 * Tabs the user cannot open are hidden, using the same can(routeKey) check as
 * the sidebar. Renders nothing outside a tabbed area, or when one tab is left.
 */
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { isBypassRole } from "../config/permissions";
import { findPageSection } from "../config/pageSections";
import { useIsMobile } from "../hooks/useIsMobile";
import { Tabs } from "./ui";

export default function PageSectionTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { can, role, devRole } = useAuth();
  const { t: tr } = useTranslation("staff");
  const isPhone = useIsMobile();   // only the phone app is translated

  const found = findPageSection(pathname);
  if (!found) return null;

  const bypass = isBypassRole(devRole || role);
  const tabs = found.section.tabs.filter(t => bypass || can(t.routeKey));
  if (tabs.length < 2) return null;

  return (
    <div className="yd-staff-tabs">
      <Tabs
        tabs={tabs.map(t => ({ id: t.path, label: isPhone && t.id ? tr(`modules.${t.id}`, { defaultValue: t.label }) : t.label }))}
        activeTab={found.active.path}
        onChange={path => { if (path !== pathname) navigate(path); }}
      />
    </div>
  );
}

/** Route wrapper: the tab strip, then the page. */
export function PageSection({ children }) {
  return (
    <>
      <PageSectionTabs />
      {children}
    </>
  );
}
