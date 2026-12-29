/**
 * DesktopVisitors.jsx — Visitor Management on a desktop or tablet, laid out
 * like the Gate Register: the counts are the filters, so each number appears
 * once, and every visitor is a compact row. Display only; Visitors.jsx owns
 * the data, the actions and the dialogs.
 */
import { useEffect, useState } from "react";
import { CalendarPlus, History, MoreVertical, RefreshCw, Search, UserPlus, X } from "lucide-react";
import { Button, Drawer, PageHeader } from "../../components/ui";
import { avatarGradient, initials } from "../gateRegister/helpers";
import VisitDetail from "./VisitDetail";
import { fmtDay, fmtSince, isStale, typeLabel, whenText } from "./visitorMeta";
import "../gateRegister/desktopRegister.css";
import "./visitors.css";

const EMPTY = {
  on_site: "Nobody is signed in right now.",
  expected: "No visits are booked for the next 30 days.",
  pending: "No visits are waiting for remarks.",
  history: "No visitors on these days.",
};

/** The line that changes: how long, when, or what it waits for. */
function Standing({ v, view, today, now }) {
  if (isStale(v, today)) return <span className="gd-note--bad">In since {fmtDay(v.day)}. Check they have left.</span>;
  const day = v.status === "signed_out" && v.day !== today ? `${fmtDay(v.day)}, ` : "";
  return (
    <>
      {day}{whenText(v, today)}{v.status === "on_site" && `, here ${fmtSince(v.signedInAt, now)}`}
      {v.remarksState === "pending" && (
        <> · <span className="gd-note--wait">{view === "pending" && v.hostName ? `waiting for ${v.hostName}` : "remarks pending"}</span></>
      )}
    </>
  );
}

function Row({ v, view, today, now, busy, menuOpen, onMenu, onOpen, onSignOut, onArrive, onEdit, onCancel, onRemark }) {
  const about = [v.company || typeLabel(v.visitorType), v.hostName && `to see ${v.hostName}`, v.badgeNumber && `badge ${v.badgeNumber}`]
    .filter(Boolean).join(", ");
  const act = v.status === "on_site" ? ["Sign out", onSignOut]
    : v.status === "expected" ? ["Arrived", onArrive]
    : v.canRemark && v.remarksState === "pending" ? ["Add remarks", onRemark] : null;
  const loud = v.remarksState === "pending" || (v.status === "expected" && v.expectedDate === today);
  return (
    <li className={`gd-row${menuOpen ? " gd-row--open" : ""}${isStale(v, today) ? " vz-row--stale" : ""}`}>
      <button className="vz-open" onClick={() => onOpen(v.id)}>
        <span className="gd-ava" style={{ background: avatarGradient(v.name) }} aria-hidden="true">{initials(v.name)}</span>
        <span className="gd-info">
          <span className="gd-name">{v.name}{v.partySize > 1 && ` +${v.partySize - 1}`}</span>
          <span className="gd-meta">{about}</span>
          <span className="gd-meta">{v.purpose}</span>
          <span className="gd-meta"><Standing v={v} view={view} today={today} now={now} /></span>
          {v.remarks && <span className="gd-meta vz-said">&ldquo;{v.remarks}&rdquo; {v.remarksByName}</span>}
        </span>
      </button>
      {busy ? <span className="gd-busy" role="status" aria-label="Saving" />
        : act && <button className={`gd-act${loud ? " vz-act--main" : ""}`} onClick={() => act[1](v)} aria-label={`${act[0]}: ${v.name}`}>{act[0]}</button>}
      <div className="gd-more-wrap">
        <button className="gd-more" aria-label={`More for ${v.name}`} aria-expanded={menuOpen}
          onClick={e => { e.stopPropagation(); onMenu(menuOpen ? null : v.id); }}>
          <MoreVertical size={17} />
        </button>
        {menuOpen && (
          <div className="gd-menu">
            <button onClick={() => onOpen(v.id)}>View details</button>
            {v.canRemark && v.remarksState !== "pending" && <button onClick={() => onRemark(v)}>Add remarks</button>}
            {(v.status === "on_site" || v.status === "expected") && <button onClick={() => onEdit(v)}>Edit</button>}
            {v.status === "expected" && <button onClick={() => onCancel(v)}>Cancel visit</button>}
          </div>
        )}
      </div>
    </li>
  );
}

export default function DesktopVisitors({
  view, onView, loading, error, onRetry, visits, counts, today, now, busyId,
  search, onSearch, range, onRange, onWalkIn, onBook, ...actions
}) {
  const [menuId, setMenuId] = useState(null);
  const [openId, setOpenId] = useState(null);
  const open = openId && visits.find(v => v.id === openId);
  // An action from the side panel closes it, so its dialog is not underneath.
  const fromPanel = Object.fromEntries(Object.entries(actions).map(([k, fn]) => [k, v => { setOpenId(null); fn(v); }]));

  useEffect(() => {
    if (!menuId) return;
    const close = () => setMenuId(null);
    const onKey = e => { if (e.key === "Escape") close(); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuId]);

  const day = new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const people = counts?.people;
  const stats = [["on_site", "On site", "onSite"], ["expected", "Expected", "upcoming"], ["pending", "Pending remarks", "pending"]];

  return (
    <div className="gd">
      <PageHeader
        title="Visitors"
        subtitle={counts ? `${day} · ${people} ${people === 1 ? "person" : "people"} on site` : day}
        actions={<>
          <Button variant="outline" size="md" icon onClick={onRetry} aria-label="Refresh" title="Refresh"><RefreshCw size={15} /></Button>
          <Button variant="outline" size="md" leftIcon={<CalendarPlus size={15} />} onClick={onBook}>Book a visit</Button>
          <Button variant="primary" size="md" leftIcon={<UserPlus size={15} />} onClick={onWalkIn}>Sign in visitor</Button>
        </>}
      />

      <div className="gd-stats vz-stats" role="group" aria-label="Show">
        {stats.map(([key, label, count]) => (
          <button key={key} className={`gd-stat${key === "pending" && counts?.pending ? " vz-stat--wait" : ""}`} aria-pressed={view === key} onClick={() => onView(key)}>
            <b>{counts ? counts[count] : "–"}</b><span>{label}</span>
          </button>
        ))}
        <button className="gd-stat" aria-pressed={view === "history"} onClick={() => onView("history")}>
          <b><History size={20} aria-hidden="true" /></b><span>Log</span>
        </button>
      </div>

      <div className="gd-tools">
        <div className="gd-search">
          <Search size={16} aria-hidden="true" />
          <input value={search} onChange={e => onSearch(e.target.value)} placeholder="Search by name, phone, company or badge" aria-label="Search visitors" />
          {search && <button onClick={() => onSearch("")} aria-label="Clear search"><X size={14} /></button>}
        </div>
        {view === "history" && (
          <div className="vz-range">
            <input type="date" aria-label="From" value={range.from} max={range.to}
              onChange={e => e.target.value && onRange(r => ({ ...r, from: e.target.value }))} />
            <span>to</span>
            <input type="date" aria-label="To" value={range.to} min={range.from}
              onChange={e => e.target.value && onRange(r => ({ ...r, to: e.target.value }))} />
          </div>
        )}
      </div>

      {loading ? (
        <ul className="gd-list" aria-label="Loading">
          {Array.from({ length: 6 }, (_, i) => <li key={i} className="gd-row gd-row--ghost"><span className="gd-ava" /><span className="gd-bar" /></li>)}
        </ul>
      ) : error ? (
        <div className="gd-empty" role="alert">
          <p>{error}</p>
          <Button variant="outline" size="md" onClick={onRetry}>Try again</Button>
        </div>
      ) : visits.length === 0 ? (
        <div className="gd-empty"><p>{search ? "No visitors match your search." : EMPTY[view]}</p></div>
      ) : (
        <ul className="gd-list">
          {visits.map(v => (
            <Row key={v.id} v={v} view={view} today={today} now={now} busy={busyId === v.id}
              menuOpen={menuId === v.id} onMenu={setMenuId} onOpen={setOpenId} {...actions} />
          ))}
        </ul>
      )}

      <Drawer isOpen={!!open} onClose={() => setOpenId(null)} title={open?.name} width={400}>
        {open && <VisitDetail v={open} today={today} now={now} busy={busyId === open.id} {...fromPanel} />}
      </Drawer>
    </div>
  );
}
