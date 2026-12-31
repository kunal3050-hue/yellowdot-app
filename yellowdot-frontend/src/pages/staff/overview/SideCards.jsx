/** SideCards.jsx — Needs you, Coming up and Latest changes, beside the staff list. */
import { useState } from "react";
import { schoolToday } from "../../../utils/schoolDate";
import { dateRange, dayNumber, firstName, monthTag, plural, shortDate } from "./overviewFormat";

const names = people => {
  const list = people.map(p => firstName(p.name));
  if (list.length <= 2) return list.join(" and ");
  return `${list.slice(0, 2).join(", ")} and ${list.length - 2} more`;
};

/** One line of "Needs you": title, detail, button label, and where the button leads. */
function lineFor(need, { onGo, onFix }) {
  const fix = field => () => onFix(need.people.map(p => p.staffId), field);
  const one = need.count === 1;
  switch (need.id) {
    case "leave": {
      const r = need.requests[0];
      return one
        ? { title: `${firstName(r.name)} asked for leave`, sub: [dateRange(r.fromDate, r.toDate), r.leaveName].filter(Boolean).join(" · "), label: "Review", primary: true, go: () => onGo("/staff/leave/approvals") }
        : { title: `${need.count} leave requests`, sub: `From ${names(need.requests)}`, label: "Review", primary: true, go: () => onGo("/staff/leave/approvals") };
    }
    case "centre":
      return { title: one ? `${firstName(need.people[0].name)} is not in your centre` : `${need.count} staff are not in your centre`,
        sub: `${one ? "Left" : `${names(need.people)} are left`} out of centre lists`, label: "Fix", go: fix("centre") };
    case "role":
      return { title: one ? `${firstName(need.people[0].name)} has no role` : `${need.count} staff have no role`,
        sub: one ? "Pick what they do at school" : names(need.people), label: "Set role", go: fix("role") };
    case "birthday":
      return { title: need.count === need.of ? "No birthdays on record" : one ? `${firstName(need.people[0].name)}’s birthday is missing` : `${need.count} birthdays are missing`,
        sub: "Add them and they show under Coming up", label: "Add", go: fix("birthday") };
    case "checklists":
      return { title: plural(need.count, "checklist is overdue", "checklists are overdue"), sub: "Not finished by the time set", label: "Open", go: () => onGo("/staff/checklists/today") };
    case "training": {
      const bits = [
        need.expired && `${need.expired} expired`, need.missing && `${need.missing} not done`,
        need.expiring && `${need.expiring} expiring soon`, need.toCheck && `${need.toCheck} to check`,
      ].filter(Boolean);
      return { title: "Training needs attention", sub: bits.join(" · "), label: "Open", go: () => onGo("/staff/training/manage") };
    }
    case "interviews":
      return { title: plural(need.count, "interview today", "interviews today"),
        sub: need.interviews.map(i => `${firstName(i.applicantName)}${i.time ? ` at ${i.time}` : ""}`).join(", "), label: "Open", go: () => onGo("/staff/hiring") };
    default: return null;
  }
}

const PARTS = { attendance: "attendance", leave: "leave", checklists: "checklists", training: "training", interviews: "interviews", changes: "latest changes", roles: "role names", centres: "centres" };

export function NeedsYou({ needs, failed, onGo, onFix }) {
  const lines = needs.map(n => ({ id: n.id, ...lineFor(n, { onGo, onFix }) })).filter(l => l.title);
  return (
    <section className="so-card so-box" aria-label="Needs you">
      <h2>Needs you {lines.length > 0 && <span>{lines.length}</span>}</h2>
      {lines.length === 0 && failed.length === 0 && <p className="so-soft">Nothing right now.</p>}
      {lines.map(l => (
        <div className="so-line" key={l.id}>
          <div><b>{l.title}</b><span className="so-soft">{l.sub}</span></div>
          <button type="button" className={`so-btn so-btn--sm ${l.primary ? "so-btn--y" : ""}`} onClick={l.go}>{l.label}</button>
        </div>
      ))}
      {failed.length > 0 && <p className="so-failed" role="alert">Could not check: {failed.map(f => PARTS[f] || f).join(", ")}.</p>}
    </section>
  );
}

const SHOWN = 5;

export function ComingUp({ items }) {
  const [all, setAll] = useState(false);
  const today = schoolToday();
  const text = i => {
    const name = firstName(i.name);
    if (i.kind === "birthday")    return [`${name}’s birthday`, i.date === today ? "Today" : ""];
    if (i.kind === "anniversary") return [`${name} · ${plural(i.years, "year", "years")} at school`, "Work anniversary"];
    return [`${name} on leave`, [plural(i.days, "day", "days"), i.pending ? "if approved" : ""].filter(Boolean).join(" · ")];
  };
  return (
    <section className="so-card so-box" aria-label="Coming up">
      <h2>Coming up <span>Next 30 days</span></h2>
      {items.length === 0 && <p className="so-soft">No birthdays, work anniversaries or leave.</p>}
      {(all ? items : items.slice(0, SHOWN)).map(i => {
        const [title, sub] = text(i);
        return (
          <div className="so-line" key={`${i.kind}-${i.staffId}-${i.date}`}>
            <span className="so-day">{dayNumber(i.date)}<small>{monthTag(i.date)}</small></span>
            <div><b>{title}</b>{sub && <span className="so-soft">{sub}</span>}</div>
          </div>
        );
      })}
      {!all && items.length > SHOWN && <button type="button" className="so-link" onClick={() => setAll(true)}>Show {items.length - SHOWN} more</button>}
    </section>
  );
}

const EVENTS = {
  STAFF_CREATED: "Joined", STAFF_UPDATED: "Profile updated", STAFF_RESTORED: "Restored", STAFF_DELETED: "Marked inactive",
  STATUS_CHANGED: "Status changed", STAFF_STATUS_CHANGED: "Status changed",
  DEPARTMENT_CHANGED: "Department changed", DESIGNATION_CHANGED: "Designation changed",
  DOCUMENT_UPLOADED: "Documents uploaded", PHOTO_UPDATED: "New photo", PHOTO_REMOVED: "Photo removed",
  USER_INVITED: "Login invite sent", USER_ACCOUNT_LINKED: "Login account linked",
  USER_UNLINKED: "Login account removed", USER_DISABLED: "Login disabled",
};
/** "SOME_NEW_EVENT" → "Some new event", for a type this page does not know yet. */
const humanise = type => { const t = String(type || "Changed").toLowerCase().replace(/_/g, " "); return t[0].toUpperCase() + t.slice(1); };

export function LatestChanges({ events }) {
  const [all, setAll] = useState(false);
  if (!events.length) return null;
  return (
    <section className="so-card so-box" aria-label="Latest changes">
      <h2>Latest changes {events.length > 3 && <button type="button" className="so-link" onClick={() => setAll(a => !a)}>{all ? "Show fewer" : "See all"}</button>}</h2>
      {(all ? events : events.slice(0, 3)).map(ev => (
        <div className="so-line" key={ev.eventId || `${ev.staffId}-${ev.createdAt}`}>
          <div><b>{ev.staffName || "Former employee"}</b><span className="so-soft">{EVENTS[ev.type] || humanise(ev.type)} · {shortDate(schoolToday(new Date(ev.createdAt)))}</span></div>
        </div>
      ))}
    </section>
  );
}
