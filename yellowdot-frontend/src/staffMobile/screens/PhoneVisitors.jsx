/**
 * PhoneVisitors.jsx — Visitor Management as a phone screen: who is on site,
 * who is expected, and the day's log, a row per visitor with the whole visit
 * in a sheet. Display only; pages/visitors/Visitors.jsx owns the data, the
 * actions and the dialogs, and shows the same ones on both layouts.
 */
import { useState } from "react";
import { CalendarPlus, ChevronRight, UserPlus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";
import { STATUS, typeLabel, fmtSince, partyText, whenText } from "../../pages/visitors/visitorMeta";

function Detail({ v, today, now, busy, onSignOut, onArrive, onEdit, onCancel, onClose }) {
  const parts = [
    ["Purpose", v.purpose],
    ["Type", typeLabel(v.visitorType)],
    ["Here to see", v.hostName],
    ["Phone", v.phone],
    ["Badge", v.badgeNumber],
    ["People", partyText(v)],
    ["Vehicle", v.vehicleNumber],
    ["Notes", v.notes],
    ["Signed in by", v.signedInByName],
    ["Signed out by", v.signedOutByName],
  ].filter(([, text]) => text);
  const close = fn => () => { onClose(); fn(v); };

  return (
    <Sheet title={v.name} onClose={onClose}>
      <div className="pu-body">
        {v.company && <p><b>{v.company}</b></p>}
        <p>{whenText(v, today)}{v.status === "on_site" ? ` · here ${fmtSince(v.signedInAt, now)}` : ""}</p>
        {parts.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
      </div>
      {v.status === "on_site" && (
        <>
          <button className="pu-item pu-item--refresh" disabled={busy} onClick={close(onSignOut)}>{busy ? "Signing out…" : "Sign out"}</button>
          <button className="pu-item" onClick={close(onEdit)}>Edit details</button>
        </>
      )}
      {v.status === "expected" && (
        <>
          <button className="pu-item pu-item--refresh" onClick={close(onArrive)}>They have arrived</button>
          <button className="pu-item" onClick={close(onEdit)}>Edit booking</button>
          <button className="pu-item pu-item--danger" onClick={close(onCancel)}>Cancel visit</button>
        </>
      )}
    </Sheet>
  );
}

export default function PhoneVisitors({
  view, onView, loading, error, onRetry, visits, counts, today, now, busyId,
  search, onSearch, onWalkIn, onBook, onSignOut, onArrive, onEdit, onCancel,
}) {
  const searchBox = useSearch(search, onSearch, "Name, phone or badge");
  const [openId, setOpenId] = useState(null);
  const open = openId && visits.find(v => v.id === openId);

  const empty = search ? "No visitors match." : {
    on_site: "Nobody is signed in right now.",
    expected: "No visits are booked for the next 30 days.",
    history: "No visitors in the last week.",
  }[view];

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={CalendarPlus} label="Book a visit" onClick={onBook} />
        <BarButton icon={UserPlus} label="Sign in visitor" onClick={onWalkIn} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label="On site" count={loading ? null : counts.onSite} active={view === "on_site"} onClick={() => onView("on_site")} />
        <Chip label="Expected" count={loading ? null : counts.upcoming} active={view === "expected"} onClick={() => onView("expected")} />
        <Chip label="Log" active={view === "history"} onClick={() => onView("history")} />
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : visits.length === 0 ? (
        <Empty>
          <p>{empty}</p>
          {view === "on_site" && !search && <button className="pu-act pu-act--out" onClick={onWalkIn}>Sign in visitor</button>}
        </Empty>
      ) : (
        <ul className="pu-list">
          {visits.map(v => {
            const stale = v.status === "on_site" && v.day && v.day < today;
            return (
              <li key={v.id} className="pu-row">
                <button className="pu-open" onClick={() => setOpenId(v.id)}>
                  <Avatar name={v.name} />
                  <span className="pu-info">
                    <span className="pu-name">{v.name}{v.badgeNumber ? ` · ${v.badgeNumber}` : ""}</span>
                    <span className="pu-meta">{[v.company || typeLabel(v.visitorType), v.hostName && `to see ${v.hostName}`].filter(Boolean).join(" · ")}</span>
                    {stale ? <span className="pu-note pu-note--bad">Never signed out</span>
                      : <span className="pu-meta">{whenText(v, today)}{view === "history" ? ` · ${STATUS[v.status].label}` : ""}</span>}
                  </span>
                  <ChevronRight size={18} className="pu-chev" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <Detail
          v={open} today={today} now={now} busy={busyId === open.id} onClose={() => setOpenId(null)}
          onSignOut={onSignOut} onArrive={onArrive} onEdit={onEdit} onCancel={onCancel}
        />
      )}
    </div>
  );
}
