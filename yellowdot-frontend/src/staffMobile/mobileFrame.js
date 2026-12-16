/**
 * mobileFrame.js — what the staff phone app's frame knows about a page.
 *
 * On a phone, MainLayout swaps the sidebar and web topbar for a slim title bar
 * and the Home / Care / Profile dock. These helpers give that bar its title and
 * let a page put its own buttons in it.
 */
import { createContext, useContext } from "react";
import { SIDEBAR_GROUPS } from "../config/sidebarConfig";

/** { title, actionsSlot } inside the phone frame, null on a desktop. */
export const MobileFrameContext = createContext(null);
export const useMobileFrame = () => useContext(MobileFrameContext);

/** Screens that are one task: the dock steps aside until they are finished. */
const FOCUSED = /^\/(students\/new|add-student|edit-student|child-journey\/(observe|artwork|milestone)|certificates\/issue|staff\/employees\/new|staff\/leave\/apply|billing\/(invoices|plans)\/new|billing\/plans\/[^/]+\/edit)(\/|$)/;
export const isFocusedPath = (pathname) => FOCUSED.test(pathname);

/** Pages the sidebar does not list, as [path, title]. */
const EXTRA_TITLES = [
  ["/students/new", "Add Student"],
  ["/add-student", "Add Student"],
  ["/edit-student", "Edit Student"],
  ["/student-profile", "Student"],
  ["/child-journey/observe", "New Observation"],
  ["/child-journey/artwork", "New Artwork"],
  ["/child-journey/milestone", "New Milestone"],
  ["/certificates/issue", "Issue Certificates"],
  ["/billing/invoices/new", "New Invoice"],
  ["/billing/plans/new", "New Fee Plan"],
  ["/billing/receipts", "Receipt"],
  ["/pickup-history", "Pickup History"],
  ["/pickup-migration", "Pickup Migration"],
  ["/qr-management", "QR Badges"],
  ["/staff-checkout", "Staff Checkout"],
  ["/staff/employees/new", "Add Employee"],
  ["/staff/leave/apply", "Apply for Leave"],
  ["/profile", "My Profile"],
  ["/notifications", "Notifications"],
  ["/settings/security", "Security"],
  ["/quick-nav", "Quick Navigation"],
];

const TITLES = [
  ...EXTRA_TITLES,
  ...SIDEBAR_GROUPS.flatMap(g => g.items)
    .filter(i => i.path)
    .flatMap(i => [i.path, ...(i.matchPaths || [])].map(p => [p.replace(/\/$/, ""), i.label])),
];

/** The bar's title: the most specific known address wins. */
export function titleForPath(pathname) {
  let best = ["", ""];
  for (const [path, label] of TITLES) {
    const match = pathname === path || pathname.startsWith(`${path}/`);
    if (match && path.length > best[0].length) best = [path, label];
  }
  return best[1];
}
