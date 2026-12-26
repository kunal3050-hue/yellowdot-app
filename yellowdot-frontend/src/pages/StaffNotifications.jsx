/**
 * StaffNotifications.jsx — every recent alert for the signed-in staff member.
 * The phone app's bell opens this; on a desktop it is the bell panel's "See all".
 */
import { CheckCheck } from "lucide-react";
import { PageHeader, PageShell } from "../components/ui";
import StaffNotificationList from "../components/staffNotifications/StaffNotificationList";
import { MobileBarActions } from "../staffMobile/components/MobileBar";
import { BarButton } from "../staffMobile/components/PhoneUI";
import { useIsMobile } from "../hooks/useIsMobile";
import PushHelp from "../components/PushHelp";
import { useTranslation } from "react-i18next";

export default function StaffNotifications() {
  const { t } = useTranslation("staff");
  const isMobile = useIsMobile();

  const list = (
    <div className="yd-sn-page">
      <div className="yd-sn-help"><PushHelp /></div>
      <StaffNotificationList
        limit={100}
        header={({ unread, readAll }) => (isMobile ? (
          <MobileBarActions>
            {unread > 0 && <BarButton icon={CheckCheck} label={t("bell.markAll")} onClick={readAll} />}
          </MobileBarActions>
        ) : unread > 0 && (
          <div className="yd-sn-head">
            <h2>{unread} unread</h2>
            <button type="button" className="yd-sn-link" onClick={readAll}>{t("bell.markAll")}</button>
          </div>
        ))}
      />
    </div>
  );

  return isMobile ? <div className="yd-sn-phone">{list}</div> : <PageShell header={<PageHeader title={t("bell.title")} />}>{list}</PageShell>;
}
