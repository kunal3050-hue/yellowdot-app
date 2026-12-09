/**
 * StaffSectionTabs — the tab strip across the top of every Staff page.
 * The sidebar links to an area; this strip moves between the pages inside it.
 * Tabs the user cannot open are hidden, using the same can(routeKey) check as
 * the sidebar. Renders nothing outside a tabbed area, or when one tab is left.
 */
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { isBypassRole } from "../../config/permissions";
import { findStaffSection } from "../../config/staffSections";
import { Tabs } from "../ui";

export default function StaffSectionTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { can, role, devRole } = useAuth();

  const found = findStaffSection(pathname);
  if (!found) return null;

  const bypass = isBypassRole(devRole || role);
  const tabs = found.section.tabs.filter(t => bypass || can(t.routeKey));
  if (tabs.length < 2) return null;

  return (
    <div className="yd-staff-tabs">
      <Tabs
        tabs={tabs.map(t => ({ id: t.path, label: t.label }))}
        activeTab={found.active.path}
        onChange={path => { if (path !== pathname) navigate(path); }}
      />
    </div>
  );
}

/** Route wrapper: the tab strip, then the page. */
export function StaffSection({ children }) {
  return (
    <>
      <StaffSectionTabs />
      {children}
    </>
  );
}
