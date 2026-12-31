/**
 * unreadCounter.js — one unread number for the whole staff app.
 *
 * The bars that show it are rebuilt on every page change, so the number and
 * its timer live here, outside React: the badge does not flicker and moving
 * between pages does not add requests.
 */
import { useEffect, useSyncExternalStore } from "react";

/** @returns {{ set, use }} `use(me)` counts for that person; null counts nothing. */
export function createUnreadCounter({ fetchCount, everyMs }) {
  let count = 0;
  let owner = null;      // whose number this is
  let checkedAt = 0;
  let timer = null;
  const listeners = new Set();

  function set(next) {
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
      const n = await fetchCount();
      if (asked === owner) set(n);
    } catch { /* keep the last number; the next check will correct it */ }
  }

  const checkIfStale = () => { if (Date.now() - checkedAt >= everyMs) check(); };

  function subscribe(listener) {
    listeners.add(listener);
    if (!timer) {
      timer = setInterval(check, everyMs);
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

  function use(me) {
    useEffect(() => {
      if (owner !== me) {
        owner = me;
        checkedAt = 0;
        set(0);
      }
      checkIfStale();
    }, [me]);

    return useSyncExternalStore(subscribe, () => count);
  }

  return { set, use };
}
