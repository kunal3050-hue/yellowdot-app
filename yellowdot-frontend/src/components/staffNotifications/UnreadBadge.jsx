import { useStaffUnread } from "../../hooks/useStaffUnread";
import "./staffNotifications.css";

/** The number on a bell. Its parent must be positioned. */
export default function UnreadBadge() {
  const n = useStaffUnread();
  return n > 0 ? <span className="yd-sn-badge" aria-hidden="true">{n > 99 ? "99+" : n}</span> : null;
}
