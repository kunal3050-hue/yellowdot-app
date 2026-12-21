/**
 * StaffNotificationList.jsx — the staff alerts themselves, newest first.
 * Shown in the desktop bell's panel and on the Notifications page.
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CalendarCheck, CalendarClock, CalendarX, CheckCheck, FileText, IdCard, MessageCircle, Pill, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import service from "../../services/staffNotificationService";
import { setStaffUnread, useStaffUnread } from "../../hooks/useStaffUnread";
import "./staffNotifications.css";

const LOOK = {
  pickup_approved:       [ShieldCheck,   "good"],
  pickup_rejected:       [ShieldAlert,   "bad"],
  incident_reported:     [TriangleAlert, "warn"],
  incident_acknowledged: [CheckCheck,    "good"],
  leave_requested:       [CalendarClock, "info"],
  leave_approved:        [CalendarCheck, "good"],
  leave_rejected:        [CalendarX,     "bad"],
  leave_cancelled:       [CalendarX,     "plain"],
  document_received:     [FileText,      "info"],
  medication_requested:  [Pill,          "info"],
  medication_stopped:    [Pill,          "bad"],
  medication_due:        [Pill,          "warn"],
  medication_overdue:    [Pill,          "bad"],
  chat_message:          [MessageCircle, "info"],
  visitor_arrived:       [IdCard,        "info"],
};

function when(iso) {
  const d = new Date(iso);
  const mins = Math.floor((Date.now() - d) / 60_000);
  if (mins < 1)  return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const day = new Date(); day.setHours(0, 0, 0, 0);
  if (d >= day) return time;
  day.setDate(day.getDate() - 1);
  if (d >= day) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${time}`;
}

/** The newest alerts, refetched whenever the unread number goes up. */
function useStaffNotifications(limit) {
  const unread = useStaffUnread();
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => service.list(limit)
    .then(list => { setItems(list); setFailed(false); })
    .catch(() => setFailed(true)), [limit]);

  const shown = items ? items.filter(n => !n.read).length : -1;
  const behind = items === null || unread > shown;
  useEffect(() => { if (behind) load(); }, [behind, unread, load]);

  async function read(n) {
    if (n.read) return;
    setItems(list => list.map(x => (x.id === n.id ? { ...x, read: true } : x)));
    setStaffUnread(c => c - 1);
    try { await service.markRead(n.id); } catch { load(); }
  }

  async function readAll() {
    setItems(list => list?.map(x => ({ ...x, read: true })) ?? list);
    setStaffUnread(0);
    try { await service.markAllRead(); } catch { load(); }
  }

  return { items, failed, unread, load, read, readAll };
}

export default function StaffNotificationList({ limit = 50, onOpen, header }) {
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
          ? <div className="yd-sn-empty" role="alert"><p>Could not load notifications.</p><button type="button" className="yd-sn-link" onClick={load}>Try again</button></div>
          : <div className="yd-sn-empty" role="status">Loading…</div>
      ) : items.length === 0 ? (
        <div className="yd-sn-empty">
          <Bell size={26} strokeWidth={1.6} aria-hidden="true" />
          <p><b>No notifications yet</b></p>
          <p>Pickup answers, incidents and leave requests will show here.</p>
        </div>
      ) : (
        <ul className="yd-sn-list">
          {items.map(n => {
            const [Icon, tone] = LOOK[n.type] || [Bell, "plain"];
            return (
              <li key={n.id}>
                <button type="button" className={`yd-sn-item${n.read ? "" : " yd-sn-item--new"}`} onClick={() => open(n)}>
                  <span className={`yd-sn-icon yd-sn-icon--${n.priority === "high" && tone === "warn" ? "bad" : tone}`} aria-hidden="true"><Icon size={17} /></span>
                  <span className="yd-sn-text">
                    <span className="yd-sn-title">{n.title}</span>
                    <span className="yd-sn-msg">{n.message}</span>
                    <time className="yd-sn-time" dateTime={n.createdAt}>{when(n.createdAt)}</time>
                  </span>
                  {!n.read && <span className="yd-sn-dot" role="img" aria-label="Unread" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
