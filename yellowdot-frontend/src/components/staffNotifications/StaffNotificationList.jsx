/**
 * StaffNotificationList.jsx — the staff alerts themselves, newest first.
 * Shown in the desktop bell's panel and on the Notifications page.
 */
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { useStaffNotifications } from "../../hooks/useStaffNotifications";
import { alertAge, alertLook } from "./alertLook";
import "./staffNotifications.css";
import { useTranslation } from "react-i18next";

export default function StaffNotificationList({ limit = 50, onOpen, header }) {
  const { t } = useTranslation("staff");
  const navigate = useNavigate();
  const { items, failed, unread, load, read, readAll } = useStaffNotifications(limit);

  function open(n) {
    read(n);
    onOpen?.();
    if (n.deepLink) navigate(n.deepLink);
  }

  return (
    <>
      {header({ unread, readAll })}
      {items === null ? (
        failed
          ? <div className="yd-sn-empty" role="alert"><p>{t("bell.loadFailed")}</p><button type="button" className="yd-sn-link" onClick={load}>{t("bell.retry")}</button></div>
          : <div className="yd-sn-empty" role="status">{t("bell.loading")}</div>
      ) : items.length === 0 ? (
        <div className="yd-sn-empty">
          <Bell size={26} strokeWidth={1.6} aria-hidden="true" />
          <p><b>{t("bell.emptyTitle")}</b></p>
          <p>{t("bell.emptyBody")}</p>
        </div>
      ) : (
        <ul className="yd-sn-list">
          {items.map(n => {
            const [Icon, tone] = alertLook(n);
            return (
              <li key={n.id}>
                <button type="button" className={`yd-sn-item${n.read ? "" : " yd-sn-item--new"}`} onClick={() => open(n)}>
                  <span className={`yd-sn-icon yd-sn-icon--${tone}`} aria-hidden="true"><Icon size={17} /></span>
                  <span className="yd-sn-text">
                    <span className="yd-sn-title">{n.title}</span>
                    <span className="yd-sn-msg">{n.message}</span>
                    <time className="yd-sn-time" dateTime={n.createdAt}>{alertAge(n.createdAt, t)}</time>
                  </span>
                  {!n.read && <span className="yd-sn-dot" role="img" aria-label={t("bell.unread")} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
