/**
 * PhoneIncidents.jsx — Incident Reports as a phone screen. The four counts are
 * the views, each report is one row, and the whole report opens in a sheet
 * with the step it needs next. Display only; pages/incidents/Incidents.jsx owns
 * the data, the actions and the dialogs, and shows the same ones on both layouts.
 */
import { ChevronRight, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, Empty, GhostList, Problem, Sheet, useSearch } from "../components/PhoneUI";
import IncidentDetail, { IncidentActions, ParentNote, Severity } from "../../pages/incidents/IncidentDetail";
import { SEVERITIES, needsAction, placeName, severityName, statusName, typeName, whenText } from "../../pages/incidents/incidentMeta";

export default function PhoneIncidents({
  view, onView, counts, loading, error, onRetry, reports, open, onOpen, busyId,
  search, onSearch, severity, onSeverity, onNew, ...actions
}) {
  const { t } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("incidents.search"));
  const views = [["action", t("incidents.short.action")], ["parent", t("incidents.short.parent")], ["resolved", t("incidents.views.resolved")], ["all", t("incidents.all")]];

  return (
    <div className="pu vz-phone">
      <MobileBarActions>{searchBox.button}</MobileBarActions>

      <div className="pu-tools">
        {searchBox.field}
        <div className="vz-seg">
          {views.map(([key, label]) => (
            <button key={key} className={key === "parent" && counts?.parent ? "vz-stat--wait" : undefined} aria-pressed={view === key} onClick={() => onView(key)}>
              <b>{counts ? counts[key] : "–"}</b><span>{label}</span>
            </button>
          ))}
        </div>
        {searchBox.field && (
          <div className="pu-chips">
            <select className={`pu-chip${severity !== "all" ? " pu-chip--set" : ""}`} value={severity} onChange={e => onSeverity(e.target.value)} aria-label={t("incidents.severityLabel")}>
              <option value="all">{t("incidents.anySeverity")}</option>
              {SEVERITIES.map(s => <option key={s} value={s}>{severityName(t, s)}</option>)}
            </select>
          </div>
        )}
      </div>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} />
        : reports.length === 0 ? <Empty><p>{search || severity !== "all" ? t("incidents.noMatch") : t(`incidents.empty.${view}`)}</p></Empty>
        : (
          <ul className="pu-list">
            {reports.map(inc => (
              <li key={inc.id} className={`pu-row${inc.severity === "critical" && needsAction(inc) ? " ir-critical" : ""}`}>
                <button className="pu-open" onClick={() => onOpen(inc.id)}>
                  <Avatar name={inc.child} />
                  <span className="pu-info">
                    <span className="pu-name">{inc.child} <Severity value={inc.severity} /></span>
                    <span className="pu-meta">{[typeName(inc), placeName(inc)].filter(Boolean).join(" · ")}</span>
                    <span className="pu-meta">{[whenText(t, inc.incidentDate, inc.incidentTime), statusName(t, inc.status)].filter(Boolean).join(" · ")}</span>
                    <span className="pu-meta"><ParentNote inc={inc} className="ir-note" /></span>
                  </span>
                  <ChevronRight size={18} className="pu-chev" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

      <div className="vz-foot">
        <button className="vz-btn vz-btn--main" onClick={onNew}><Plus size={18} aria-hidden="true" />{t("incidents.new")}</button>
      </div>

      {open && (
        <Sheet title={[open.child, typeName(open)].filter(Boolean).join(": ")} onClose={() => onOpen(null)}>
          <IncidentDetail inc={open} />
          <IncidentActions inc={open} busy={busyId === open.id} {...actions} />
        </Sheet>
      )}
    </div>
  );
}
