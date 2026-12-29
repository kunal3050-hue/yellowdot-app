/** useStaffUnread.js — how many staff alerts are unread (the bell). */
import { useAuth } from "../contexts/AuthContext";
import service from "../services/staffNotificationService";
import { createUnreadCounter } from "./unreadCounter";

const counter = createUnreadCounter({ fetchCount: () => service.unreadCount(), everyMs: 30_000 });

export const setStaffUnread = counter.set;

export function useStaffUnread() {
  const { user, role } = useAuth();
  return counter.use(user?.userId && role !== "parent" && role !== "unknown" ? `${user.schoolId}/${user.userId}` : null);
}
