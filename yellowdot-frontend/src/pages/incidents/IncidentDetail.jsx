/**
 * IncidentDetail.jsx — one report in full: how far along it is, what happened,
 * what was done, what the parent said, and who did what. The body of the
 * desktop's side panel (DesktopIncidents.jsx) and the phone's sheet
 * (PhoneIncidents.jsx). It only reads; the buttons are IncidentActions.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import incidentService from "../../services/incidentService";
import { NEXT, OTHER, STATUSES, momentText, placeName, severityName, statusName, whenText } from "./incidentMeta";
import "../visitors/visitors.css";
import "./incidents.css";

export function Severity({ value }) {
  const { t } = useTranslation("staff");
  return <span className={`ir-sev ir-sev--${value}`}>{severityName(t, value)}</span>;
}

/** Whether the parent has read it. Nothing to say when nobody asked them to. */
export function ParentNote({ inc, className = "gd-note" }) {
  const { t } = useTranslation("staff");
  if (inc.acknowledged) return <span className={`${className}--good`}>{t("incidents.parentRead")}</span>;
  if (inc.acknowledgementRequired) return <span className={`${className}--wait`}>{t("incidents.parentUnread")}</span>;
  return null;
}

function History({ inc }) {
  const { t } = useTranslation("staff");
  const [logs, setLogs] = useState([]);
  // Asked for again when the report changes, so the step just taken is listed.
  useEffect(() => {
    let live = true;
    incidentService.getAuditLog(inc.id).then(d => live && setLogs(d.logs || [])).catch(() => {});
    return () => { live = false; };
  }, [inc.id, inc.status, inc.updatedAt]);
  if (!logs.length) return null;
  const what = l => (l.action === "status_changed"
    ? t("incidents.log.status", { status: statusName(t, l.newValue) })
    : t(`incidents.log.${l.action}`, { defaultValue: l.action }));
  return (
    <div>
      <h3>{t("incidents.history")}</h3>
      <ol className="vz-line">
        {logs.map(l => <li key={l.id}>{what(l)} <span className="ir-soft">{[momentText(t, l.timestamp), l.changedByName].filter(Boolean).join(", ")}</span></li>)}
      </ol>
    </div>
  );
}

export default function IncidentDetail({ inc }) {
  const { t } = useTranslation("staff");
  const step = STATUSES.indexOf(inc.status);
  const parts = [
    [t("incidents.what"), inc.description],
    [t("incidents.response"), inc.immediateResponse],   // reports filed before the two answers became one
    [inc.immediateResponse ? t("incidents.action") : t("incidents.whatWeDid"), inc.actionTaken],
    [t("incidents.reportedBy"), inc.reportedByName],
    [t("incidents.witnesses"), (inc.witnessStaffNames || []).join(", ")],
  ].filter(([, text]) => text);
  const photos = inc.photoUrls || [];

  return (
    <div className="vz-detail ir-detail">
      <ol className="ir-steps" aria-label={t("incidents.status")}>
        {STATUSES.map((s, i) => <li key={s} className={i <= step ? "is-done" : undefined} aria-current={i === step ? "step" : undefined}>{statusName(t, s)}</li>)}
      </ol>
      <p className="vz-kind"><Severity value={inc.severity} /> {[whenText(t, inc.incidentDate, inc.incidentTime), placeName(inc)].filter(Boolean).join(" · ")}</p>

      {(inc.acknowledged || inc.acknowledgementRequired) && (
        <div className={`ir-parent${inc.acknowledged ? " ir-parent--read" : ""}`}>
          <b>{inc.acknowledged ? t("incidents.parentRead") : t("incidents.parentUnread")}</b>
          {inc.acknowledgedAt && <span>{momentText(t, inc.acknowledgedAt)}</span>}
          {inc.acknowledgementNotes && <p>&ldquo;{inc.acknowledgementNotes}&rdquo;</p>}
        </div>
      )}

      {parts.map(([title, text]) => <div key={title}><h3>{title}</h3><p className="ir-text">{text}</p></div>)}

      {photos.length > 0 && (
        <div className="ir-photos">
          {photos.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt={t("incidents.evidence", { n: i + 1 })} /></a>)}
        </div>
      )}
      <History inc={inc} />
    </div>
  );
}

/** The next step, and the quieter things. Used where the whole report is open. */
export function IncidentActions({ inc, busy, onStatus, onEdit, onDelete }) {
  const { t } = useTranslation("staff");
  const next = NEXT[inc.status];
  return (
    <div className="ir-actions">
      <div className="ir-pair">
        <button className="vz-btn" disabled={busy} onClick={() => onEdit(inc)}>{t("form.edit")}</button>
        {next && <button className="vz-btn vz-btn--main" disabled={busy} onClick={() => onStatus(inc, next)}>{t(`incidents.to.${next}`)}</button>}
      </div>
      <div className="ir-quiet">
        <button disabled={busy} onClick={() => onStatus(inc, OTHER[inc.status])}>{t(`incidents.to.${OTHER[inc.status]}`)}</button>
        <button className="is-bad" disabled={busy} onClick={() => onDelete(inc)}>{t("form.delete")}</button>
      </div>
    </div>
  );
}
