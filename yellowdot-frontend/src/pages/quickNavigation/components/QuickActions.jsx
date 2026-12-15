/**
 * QuickActions — one-tap shortcuts in the hero for what staff do constantly.
 *
 * Gated on granular CAPABILITIES ("students.create"), not the coarser
 * routeKey ("students"). Staff review finding C3 (2026-07-30): "Add Student"
 * checked only the VIEW-level routeKey, so it appeared — and fully opened the
 * admission wizard — for roles that do not hold students.create.
 */
import { Link } from "react-router-dom";
import { UserPlus, CalendarCheck, Megaphone } from "lucide-react";
import { useAuth } from "../../../contexts/AuthContext";

const ACTIONS = [
  { id: "mark_attendance",   label: "Open Gate Register", path: "/child-presence",capability: "attendance.mark",      icon: CalendarCheck },
  { id: "add_student",       label: "Add student",       path: "/students/new",  capability: "students.create",      icon: UserPlus },
  { id: "send_announcement", label: "Send announcement", path: "/announcements", capability: "notifications.create", icon: Megaphone },
];

export default function QuickActions() {
  const { can } = useAuth();
  const visible = ACTIONS.filter((a) => can(a.capability));
  if (visible.length === 0) return null;

  return (
    <div className="qnd-actions">
      {visible.map(({ id, label, path, icon: Icon }) => (
        <Link key={id} to={path} className="qnd-action">
          <Icon size={17} strokeWidth={2} aria-hidden="true" />{label}
        </Link>
      ))}
    </div>
  );
}
