/**
 * useStaffUnread.js — how many staff alerts are unread.
 *
 * One number for the whole app. The bars that show it are rebuilt on every page
 * change, so the number and its timer live here, outside React: the badge does
 * not flicker and moving between pages does not add requests.
 */
import { useEffect, useSyncExternalStore } from "react";
import { useAuth } from "../contexts/AuthContext";
import service from "../services/staffNotificationService";

const EVERY_MS = 30_000;

let count = 0;
let owner = null;      // whose number this is
let checkedAt = 0;
let timer = null;
const listeners = new Set();

export function setStaffUnread(next) {
  const value = Math.max(0, typeof next === "function" ? next(count) : next);
  if (value === count) return;
  count = value;
  listeners.forEach(l => l());
}

async function check() {
  if (!owner || document.hidden) return;
  const asked = owner;
  checkedAt = Date.now();
  try {
    const n = await service.unreadCount();
    if (asked === owner) setStaffUnread(n);
  } catch { /* keep the last number; the next check will correct it */ }
}

const checkIfStale = () => { if (Date.now() - checkedAt >= EVERY_MS) check(); };

function subscribe(listener) {
  listeners.add(listener);
  if (!timer) {
    timer = setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", checkIfStale);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearInterval(timer);
    timer = null;
    document.removeEventListener("visibilitychange", checkIfStale);
  };
}

export function useStaffUnread() {
  const { user, role } = useAuth();
  const me = user?.userId && role !== "parent" && role !== "unknown" ? `${user.schoolId}/${user.userId}` : null;

  useEffect(() => {
    if (owner !== me) {
      owner = me;
      checkedAt = 0;
      setStaffUnread(0);
    }
    checkIfStale();
  }, [me]);

  return useSyncExternalStore(subscribe, () => count);
}
