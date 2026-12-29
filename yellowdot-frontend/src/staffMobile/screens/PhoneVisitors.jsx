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
import { STATUS } from "../../pages/visitors/visitorMeta";
import { typeName, whenText, since, dayName } from "../visitorWords";
import { useTranslation } from "react-i18next";

function Detail({ v, today, now, busy, onSignOut, onArrive, onEdit, onCancel, onRemark, onClose }) {
  const { t } = useTranslation("staff");
  const parts = [
    [t("visitors.purpose"), v.purpose],
    [t("visitors.type"), typeName(t, v.visitorType)],
    [t("visitors.hereToSee"), v.hostName],
    [t("visitors.phone"), v.phone],
    [t("visitors.badge"), v.badgeNumber],
    [t("visitors.people"), v.partySize > 1 ? t("visitors.partySize", { count: v.partySize }) : ""],
    [t("visitors.vehicle"), v.vehicleNumber],
    [t("visitors.notes"), v.notes],
    [t("visitors.signedInBy"), v.signedInByName],
    [t("visitors.signedOutBy"), v.signedOutByName],
    [t("visitorRemarks.heading"), v.remarks && `${v.remarks} (${v.remarksByName})`],
  ].filter(([, text]) => text);
  const close = fn => () => { onClose(); fn(v); };

  return (
    <Sheet title={v.name} onClose={onClose}>
      <div className="pu-body">
        {v.company && <p><b>{v.company}</b></p>}
        <p>{v.status === "signed_out" && v.day !== today ? `${dayName(v.day)}, ` : ""}{whenText(t, v, today)}{v.status === "on_site" ? t("visitors.hereFor", { d: since(v.signedInAt, now) }) : ""}</p>
        {parts.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
      </div>
      {v.status === "on_site" && (
        <>
          <button className="pu-item pu-item--refresh" disabled={busy} onClick={close(onSignOut)}>{busy ? t("visitors.signingOut") : t("visitors.signOut")}</button>
          <button className="pu-item" onClick={close(onEdit)}>{t("visitors.editDetails")}</button>
        </>
      )}
      {v.canRemark && <button className={`pu-item${v.status === "on_site" ? "" : " pu-item--refresh"}`} onClick={close(onRemark)}>{t("visitorRemarks.add")}</button>}
      {v.status === "expected" && (
        <>
          <button className="pu-item pu-item--refresh" onClick={close(onArrive)}>{t("visitors.arrived")}</button>
          <button className="pu-item" onClick={close(onEdit)}>{t("visitors.editBooking")}</button>
          <button className="pu-item pu-item--danger" onClick={close(onCancel)}>{t("visitors.cancelVisit")}</button>
        </>
      )}
    </Sheet>
  );
}

export default function PhoneVisitors({
  view, onView, loading, error, onRetry, visits, counts, today, now, busyId,
  search, onSearch, onWalkIn, onBook, onSignOut, onArrive, onEdit, onCancel, onRemark,
}) {
  const { t } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("visitors.search"));
  const [openId, setOpenId] = useState(null);
  const open = openId && visits.find(v => v.id === openId);

  const empty = search ? t("visitors.noMatch") : {
    on_site: t("visitors.emptyOnSite"),
    expected: t("visitors.emptyExpected"),
    pending: t("visitorRemarks.nonePending"),
    history: t("visitors.emptyHistory"),
  }[view];

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={CalendarPlus} label={t("visitors.book")} onClick={onBook} />
        <BarButton icon={UserPlus} label={t("visitors.signIn")} onClick={onWalkIn} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label={t("visitors.onSite")} count={loading ? null : counts.onSite} active={view === "on_site"} onClick={() => onView("on_site")} />
        <Chip label={t("visitors.expected")} count={loading ? null : counts.upcoming} active={view === "expected"} onClick={() => onView("expected")} />
        <Chip label={t("visitorRemarks.pending")} count={loading ? null : counts.pending} active={view === "pending"} onClick={() => onView("pending")} />
        <Chip label={t("visitors.log")} active={view === "history"} onClick={() => onView("history")} />
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : visits.length === 0 ? (
        <Empty>
          <p>{empty}</p>
          {view === "on_site" && !search && <button className="pu-act pu-act--out" onClick={onWalkIn}>{t("visitors.signIn")}</button>}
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
                    <span className="pu-meta">{[v.company || typeName(t, v.visitorType), v.hostName && t("visitors.toSee", { name: v.hostName })].filter(Boolean).join(" · ")}</span>
                    {stale ? <span className="pu-note pu-note--bad">{t("visitors.neverOut")}</span>
                      : view === "pending" ? <span className="pu-meta">{[v.day !== today && dayName(v.day), whenText(t, v, today)].filter(Boolean).join(" · ")}</span>
                      : <span className="pu-meta">{whenText(t, v, today)}{view === "history" ? ` · ${t(`visitors.statuses.${v.status}`, { defaultValue: STATUS[v.status].label })}` : ""}</span>}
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
          onSignOut={onSignOut} onArrive={onArrive} onEdit={onEdit} onCancel={onCancel} onRemark={onRemark}
        />
      )}
    </div>
  );
}
