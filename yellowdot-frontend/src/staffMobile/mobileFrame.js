/**
 * mobileFrame.js — what the staff phone app's frame knows about a page.
 *
 * On a phone, MainLayout swaps the sidebar and web topbar for a slim title bar
 * and the Home / Care / Parents Chat dock. These helpers give that bar its title and
 * let a page put its own buttons in it.
 */
import { createContext, useContext } from "react";
import { SIDEBAR_GROUPS } from "../config/sidebarConfig";
import { PAGE_SECTIONS } from "../config/pageSections";

/** { title, actionsSlot } inside the phone frame, null on a desktop. */
export const MobileFrameContext = createContext(null);
export const useMobileFrame = () => useContext(MobileFrameContext);

/** Screens that are one task: the dock steps aside until they are finished. */
const FOCUSED = /^\/(students\/new|add-student|edit-student|child-journey\/(observe|artwork|milestone|media)|certificates\/issue|staff\/employees\/new|staff\/leave\/apply|billing\/(invoices|plans)\/new|billing\/plans\/[^/]+\/edit)(\/|$)/;
export const isFocusedPath = (pathname) => FOCUSED.test(pathname);

/** Pages the sidebar does not list, as [path, title, id]. The id names the
 *  title in staff.json → modules, so the bar can show it translated. */
const EXTRA_TITLES = [
  ["/students/new", "Add Student", "add_student"],
  ["/add-student", "Add Student", "add_student"],
  ["/edit-student", "Edit Student", "edit_student"],
  ["/student-profile", "Student", "student_profile"],
  ["/child-journey/observe", "New Observation", "new_observation"],
  ["/child-journey/artwork", "New Artwork", "new_artwork"],
  ["/child-journey/media", "Photos & Videos", "new_media"],
  ["/child-journey/milestone", "New Milestone", "new_milestone"],
  ["/certificates/issue", "Issue Certificates", "issue_certificates"],
  ["/billing/invoices/new", "New Invoice", "new_invoice"],
  ["/billing/plans/new", "New Fee Plan", "new_fee_plan"],
  ["/billing/receipts", "Receipt", "receipt"],
  ["/pickup-history", "Pickup History", "pickup_history"],
  ["/pickup-migration", "Pickup Migration", "pickup_migration"],
  ["/qr-management", "QR Badges", "qr_badges"],
  ["/staff-checkout", "Staff Checkout", "staff_checkout"],
  ["/staff/employees/new", "Add Employee", "add_employee"],
  ["/staff/leave/apply", "Apply for Leave", "apply_leave"],
  ["/profile", "My Profile", "my_profile"],
  ["/notifications", "Notifications", "notifications"],
  ["/settings/security", "Security", "security"],
  ["/quick-nav", "Quick Navigation", "quick_nav"],
  ["/my-visitors", "My Visitors", "my_visitors"],
  ["/my-classes", "My Classes", "my_classes"],
];

const TITLES = [
  ...EXTRA_TITLES,
  // Tabs that are pages of their own (Batches, Invoices…) keep their own title.
  ...PAGE_SECTIONS.flatMap(s => s.tabs)
    .filter(tab => tab.id)
    .flatMap(tab => [tab.path, ...(tab.match || [])].map(p => [p.replace(/\/$/, ""), tab.label, tab.id])),
  ...SIDEBAR_GROUPS.flatMap(g => g.items)
    .filter(i => i.path)
    .flatMap(i => [i.path, ...(i.matchPaths || [])].map(p => [p.replace(/\/$/, ""), i.label, i.id])),
];

function bestTitle(pathname) {
  let best = ["", "", ""];
  for (const entry of TITLES) {
    const path = entry[0];
    const match = pathname === path || pathname.startsWith(`${path}/`);
    if (match && path.length > best[0].length) best = entry;
  }
  return best;
}

/** The bar's title in English: the most specific known address wins. Pages
 *  compare it with their own English heading (PageHeader). */
export const titleForPath = (pathname) => bestTitle(pathname)[1];

/** The id of that title, for staff.json → modules. */
export const titleIdForPath = (pathname) => bestTitle(pathname)[2];
