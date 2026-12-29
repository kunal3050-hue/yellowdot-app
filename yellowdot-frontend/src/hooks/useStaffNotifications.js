/** useStaffNotifications.js — the signed-in person's alerts: the bell's list and the phone's Home. */
import { useCallback, useEffect, useState } from "react";
import service from "../services/staffNotificationService";
import { setStaffUnread, useStaffUnread } from "./useStaffUnread";

/** The newest alerts, refetched whenever the unread number goes up. */
export function useStaffNotifications(limit) {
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

/** A conversation was opened in Parents Chat: its alerts have been seen too. */
export async function markChatAlertsSeen(studentId) {
  const link = `/chat?child=${encodeURIComponent(studentId)}`;
  try {
    const seen = (await service.list(100)).filter(n => !n.read && n.deepLink === link);
    await Promise.all(seen.map(n => service.markRead(n.id)));
    // The true number, not a subtraction: Home may be marking the same alerts.
    if (seen.length) setStaffUnread(await service.unreadCount());
  } catch { /* the alerts stay until they are opened */ }
}
