/**
 * PhoneVisitors.jsx — Visitor Management as a phone screen. The four counts
 * are the views, each row carries the one thing that visit needs next, and
 * the whole visit opens in a sheet. Display only; pages/visitors/Visitors.jsx
 * owns the data, the actions and the dialogs, and shows the same ones on both
 * layouts.
 */
import { useState } from "react";
import { ChevronRight, History, UserPlus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, Empty, GhostList, Problem, Sheet, useSearch } from "../components/PhoneUI";
import LogRange from "../../pages/visitors/LogRange";
import VisitDetail from "../../pages/visitors/VisitDetail";
import { STATUS, isMissed, isStale } from "../../pages/visitors/visitorMeta";
import { typeName, whenText, stayed, dayName } from "../visitorWords";
import { useTranslation } from "react-i18next";

function Row({ v, view, today, now, busy, onOpen, onSignOut, onArrive, onEdit, onRemark }) {
  const { t } = useTranslation("staff");
  const missed = isMissed(v, today);
  const about = [v.hostName ? t("visitors.toSee", { name: v.hostName }) : v.company || typeName(t, v.visitorType), v.badgeNumber && `${t("visitors.badge")}\u00a0${v.badgeNumber}`]
    .filter(Boolean).join(" · ");
  const when = view === "on_site" ? t("visitors.here", { d: stayed(v, now) })
    : [v.status === "signed_out" && v.day !== today && dayName(v.day), whenText(t, v, today),
      view === "history" && (v.remarksState === "pending" ? t("visitorRemarks.pending")
        : !missed && v.status !== "signed_out" && v.status !== "cancelled" && t(`visitors.statuses.${v.status}`, { defaultValue: STATUS[v.status].label }))]
      .filter(Boolean).join(" · ");
  const act = view === "on_site" ? [t("visitors.signOut"), onSignOut, "plain"]
    : view === "expected" && missed ? [t("visitors.rebook"), onEdit, "plain"]
    : view === "expected" ? [t("visitors.arrivedBtn"), onArrive, v.expectedDate === today ? "out" : "plain"]
    : view === "pending" && v.canRemark ? [t("visitorRemarks.add"), onRemark, "out"] : null;
  return (
    <li className="pu-row">
      <button className="pu-open" onClick={() => onOpen(v.id)}>
        <Avatar name={v.name} />
        <span className="pu-info">
          <span className="pu-name">{v.name}{v.partySize > 1 && ` +${v.partySize - 1}`}</span>
          {isStale(v, today) && <span className="pu-note pu-note--bad">{t("visitors.inSince", { day: dayName(v.day) })}</span>}
          <span className="pu-meta">{about}</span>
          {!isStale(v, today) && <span className={missed ? "pu-note pu-note--bad" : "pu-meta"}>{when}</span>}
        </span>
        {!act && <ChevronRight size={18} className="pu-chev" aria-hidden="true" />}
      </button>
      {act && (
        <button className={`pu-act pu-act--${act[2]} pu-act--end`} disabled={busy} onClick={() => act[1](v)} aria-label={`${act[0]}: ${v.name}`}>{act[0]}</button>
      )}
    </li>
  );
}

export default function PhoneVisitors({
  view, onView, loading, error, onRetry, visits, counts, today, now, busyId,
  search, onSearch, range, onRange, onAdd, ...actions
}) {
  const { t } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("visitors.search"));
  const [openId, setOpenId] = useState(null);
  const open = openId && visits.find(v => v.id === openId);
  const fromSheet = Object.fromEntries(Object.entries(actions).map(([k, fn]) => [k, v => { setOpenId(null); fn(v); }]));

  const empty = search ? t("visitors.noMatch") : {
    on_site: t("visitors.emptyOnSite"),
    expected: t("visitors.emptyExpected"),
    pending: t("visitorRemarks.nonePending"),
    history: t("visitors.emptyHistory"),
  }[view];
  const views = [
    ["on_site", t("visitors.onSite"), counts?.onSite],
    ["expected", t("visitors.expected"), counts?.upcoming],
    ["pending", t("visitorRemarks.pending"), counts?.pending],
  ];

  return (
    <div className="pu vz-phone">
      <MobileBarActions>{searchBox.button}</MobileBarActions>

      <div className="pu-tools">
        {searchBox.field}
        <div className="vz-seg">
          {views.map(([key, label, count]) => (
            <button key={key} className={key === "pending" && count ? "vz-stat--wait" : undefined} aria-pressed={view === key} onClick={() => onView(key)}>
              <b>{count ?? "–"}</b><span>{label}</span>
            </button>
          ))}
          <button aria-pressed={view === "history"} onClick={() => onView("history")}>
            <b><History size={19} aria-hidden="true" /></b><span>{t("visitors.log")}</span>
          </button>
        </div>
        {view === "history" && <LogRange range={range} onRange={onRange} />}
      </div>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} />
        : visits.length === 0 ? <Empty><p>{empty}</p></Empty>
        : (
          <ul className="pu-list">
            {visits.map(v => <Row key={v.id} v={v} view={view} today={today} now={now} busy={busyId === v.id} onOpen={setOpenId} {...actions} />)}
          </ul>
        )}

      <div className="vz-foot">
        <button className="vz-btn vz-btn--main" onClick={onAdd}><UserPlus size={18} aria-hidden="true" />{t("visitors.add")}</button>
      </div>

      {open && (
        <Sheet title={open.name} onClose={() => setOpenId(null)}>
          <VisitDetail v={open} today={today} now={now} busy={busyId === open.id} {...fromSheet} />
        </Sheet>
      )}
    </div>
  );
}
