/**
 * sectionFrame.js — the heading a joined page (Staff, Attendance & Leave,
 * Training & Reviews) shares between its tabs.
 *
 * PageSection draws one title above the tabs and offers two places in that
 * line: `sub` beside the title and `actions` at the right. PageHeader and
 * SectionHead put their content there, so a tab never repeats a title of its
 * own. Null outside a titled section, and on a phone, whose bar has the title.
 */
import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import leaveService from "../services/leaveService";
import { ROUTES } from "../config/permissions";
import useCanRoute from "../hooks/useCanRoute";

export const SectionContext = createContext(null);
export const useSection = () => useContext(SectionContext);

// ── The small numbers on tabs and in the sidebar ("2 leave requests waiting") ──
let counts = {};
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export function setSectionCount(key, n) {
  if (counts[key] === n) return;
  counts = { ...counts, [key]: n };
  listeners.forEach(fn => fn());
}
export const useSectionCounts = () => useSyncExternalStore(subscribe, () => counts);

/** Read again how many leave requests wait for an answer. Quiet: a number that cannot be read is left as it was. */
export const refreshLeaveCount = () => leaveService.listRequests({ status: "pending" })
  .then(r => setSectionCount("leave", (r.requests || []).length)).catch(() => {});

const EVERY_MS = 5 * 60_000;

/** Keeps the leave number fresh while the sidebar is on screen, for those who answer requests. */
export function useLeaveCount() {
  const approver = useCanRoute(ROUTES.STAFF_LEAVE_APPROVE);
  useEffect(() => {
    if (!approver) { setSectionCount("leave", 0); return undefined; }
    refreshLeaveCount();
    const timer = setInterval(() => { if (!document.hidden) refreshLeaveCount(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [approver]);
}
