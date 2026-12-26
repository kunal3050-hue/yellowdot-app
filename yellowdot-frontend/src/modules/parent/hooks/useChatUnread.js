/**
 * useChatUnread — whether any linked child's conversation with the centre has
 * a reply the parent has not opened. Polls, like the notification bell.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getChatSummary } from "../services/parentService";

const POLL_MS = 30_000;

/** @param {boolean} enabled false when the school's plan has no Parent Chat */
export default function useChatUnread(enabled = true) {
  const [byChild, setByChild] = useState({});
  const { pathname } = useLocation();

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const { threads = [] } = await getChatSummary();
      setByChild(Object.fromEntries(threads.map(t => [t.studentId, !!t.unread])));
    } catch { /* silent: a missing dot is not worth an error */ }
  }, [enabled]);

  // Reload on every page change too, so leaving the chat clears the dot.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load, pathname]);
  useEffect(() => {
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  return { any: Object.values(byChild).some(Boolean), byChild, reload: load };
}
