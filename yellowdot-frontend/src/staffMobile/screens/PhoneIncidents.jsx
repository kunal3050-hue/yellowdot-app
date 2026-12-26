/**
 * PhoneIncidents.jsx — Incident Reports as a phone screen: a row per report,
 * the whole report in a sheet. Display only; pages/Incidents.jsx owns the data,
 * the actions and the report form.
 */
import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { BarButton, Chip, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";
import { Trans, useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";

// Status and severity names by their stored value, else the page's English.
const statusName = (t, s) => t(`incidents.statuses.${s.value}`, { defaultValue: s.label });
const severityName = (t, s) => t(`incidents.severities.${s.value}`, { defaultValue: s.label });

function Detail({ report, statuses, deleting, onStatus, onEdit, onDelete, onClose }) {
  const { t } = useTranslation("staff");
  const { inc, child, when, place, severity } = report;
  const type = translateValue("incidentType", inc.incidentType);
  const parts = [
    [t("incidents.what"), inc.description],
    [t("incidents.response"), inc.immediateResponse],
    [t("incidents.action"), inc.actionTaken],
    [t("incidents.reportedBy"), inc.reportedByName],
    [t("incidents.witnesses"), (inc.witnessStaffNames || []).join(", ")],
    [t("incidents.parent"), inc.acknowledged ? t("incidents.acknowledged") : inc.acknowledgementRequired ? t("incidents.notAcknowledged") : ""],
  ].filter(([, text]) => text);

  return (
    <Sheet title={child || type} onClose={onClose}>
      <div className="pu-body">
        <p><Trans t={t} i18nKey="incidents.typeSeverity" values={{ type, severity: severityName(t, severity).toLowerCase() }} components={{ b: <b /> }} /></p>
        <p>{[when, place].filter(Boolean).join(" · ")}</p>
        {parts.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
        {(inc.photoUrls || []).length > 0 && (
          <div className="pu-photos">
            {inc.photoUrls.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt={t("incidents.evidence", { n: i + 1 })} /></a>)}
          </div>
        )}
        <h3>{t("incidents.status")}</h3>
        <select className="pu-field" aria-label={t("incidents.status")} value={inc.status} onChange={e => onStatus(inc.id, e.target.value)}>
          {statuses.map(s => <option key={s.value} value={s.value}>{statusName(t, s)}</option>)}
        </select>
      </div>
      <button className="pu-item pu-item--refresh" onClick={() => onEdit(inc)}>{t("incidents.edit")}</button>
      <button className="pu-item pu-item--danger" disabled={deleting} onClick={() => onDelete(inc)}>{deleting ? t("incidents.deleting") : t("incidents.delete")}</button>
    </Sheet>
  );
}

export default function PhoneIncidents({
  loading, error, onRetry, reports, total, counts, statuses, severities,
  status, onStatusFilter, severity, onSeverity, search, onSearch,
  deletingId, onNew, onEdit, onDelete, onStatus, initialOpenId = null,
}) {
  const { t } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("incidents.search"));
  const [openId, setOpenId] = useState(initialOpenId);
  const open = openId && reports.find(r => r.inc.id === openId);

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={Plus} label={t("incidents.new")} onClick={onNew} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label={t("incidents.all")} count={loading ? null : total} active={status === "all"} onClick={() => onStatusFilter("all")} />
        {statuses.map(s => (
          <Chip key={s.value} label={statusName(t, s)} count={loading ? null : counts[s.value] || 0} active={status === s.value} onClick={() => onStatusFilter(s.value)} />
        ))}
        <select className={`pu-chip${severity !== "all" ? " pu-chip--set" : ""}`} value={severity} onChange={e => onSeverity(e.target.value)} aria-label={t("incidents.severityLabel")}>
          <option value="all">{t("incidents.anySeverity")}</option>
          {severities.map(s => <option key={s.value} value={s.value}>{severityName(t, s)}</option>)}
        </select>
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : reports.length === 0 ? (
        <Empty>
          <p>{total === 0 ? t("incidents.none") : t("incidents.noMatch")}</p>
          {total === 0 && <button className="pu-act pu-act--out" onClick={onNew}>{t("incidents.newBtn")}</button>}
        </Empty>
      ) : (
        <ul className="pu-list">
          {reports.map(r => (
            <li key={r.inc.id} className="pu-row">
              <button className="pu-open" onClick={() => setOpenId(r.inc.id)}>
                <span className="pu-dot" style={{ background: r.severity.dot }} aria-hidden="true" />
                <span className="pu-info">
                  <span className="pu-name">{r.child || translateValue("incidentType", r.inc.incidentType)}</span>
                  <span className="pu-meta">{translateValue("incidentType", r.inc.incidentType)} · {severityName(t, r.severity)}</span>
                  <span className="pu-meta">{[r.status && statusName(t, r.status), r.when].filter(Boolean).join(" · ")}</span>
                  {r.inc.acknowledgementRequired && !r.inc.acknowledged && <span className="pu-note pu-note--wait">{t("incidents.waiting")}</span>}
                </span>
                <ChevronRight size={18} className="pu-chev" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <Detail
          report={open} statuses={statuses} deleting={deletingId === open.inc.id}
          onStatus={onStatus} onDelete={onDelete} onClose={() => setOpenId(null)}
          onEdit={inc => { setOpenId(null); onEdit(inc); }}
        />
      )}
    </div>
  );
}
