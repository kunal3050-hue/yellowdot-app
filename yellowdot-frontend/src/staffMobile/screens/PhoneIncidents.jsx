/**
 * PhoneIncidents.jsx — Incident Reports as a phone screen: a row per report,
 * the whole report in a sheet. Display only; pages/Incidents.jsx owns the data,
 * the actions and the report form.
 */
import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { BarButton, Chip, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";

function Detail({ report, statuses, deleting, onStatus, onEdit, onDelete, onClose }) {
  const { inc, child, when, place, severity } = report;
  const parts = [
    ["What happened", inc.description],
    ["Immediate response", inc.immediateResponse],
    ["Action taken", inc.actionTaken],
    ["Reported by", inc.reportedByName],
    ["Witnesses", (inc.witnessStaffNames || []).join(", ")],
    ["Parent", inc.acknowledged ? "Acknowledged" : inc.acknowledgementRequired ? "Has not acknowledged yet" : ""],
  ].filter(([, text]) => text);

  return (
    <Sheet title={child || inc.incidentType} onClose={onClose}>
      <div className="pu-body">
        <p><b>{inc.incidentType}</b>, {severity.label.toLowerCase()} severity</p>
        <p>{[when, place].filter(Boolean).join(" · ")}</p>
        {parts.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
        {(inc.photoUrls || []).length > 0 && (
          <div className="pu-photos">
            {inc.photoUrls.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Evidence ${i + 1}`} /></a>)}
          </div>
        )}
        <h3>Status</h3>
        <select className="pu-field" aria-label="Status" value={inc.status} onChange={e => onStatus(inc.id, e.target.value)}>
          {statuses.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>
      <button className="pu-item pu-item--refresh" onClick={() => onEdit(inc)}>Edit report</button>
      <button className="pu-item pu-item--danger" disabled={deleting} onClick={() => onDelete(inc)}>{deleting ? "Deleting…" : "Delete report"}</button>
    </Sheet>
  );
}

export default function PhoneIncidents({
  loading, error, onRetry, reports, total, counts, statuses, severities,
  status, onStatusFilter, severity, onSeverity, search, onSearch,
  deletingId, onNew, onEdit, onDelete, onStatus, initialOpenId = null,
}) {
  const searchBox = useSearch(search, onSearch, "Student or type");
  const [openId, setOpenId] = useState(initialOpenId);
  const open = openId && reports.find(r => r.inc.id === openId);

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={Plus} label="New report" onClick={onNew} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label="All" count={loading ? null : total} active={status === "all"} onClick={() => onStatusFilter("all")} />
        {statuses.map(s => (
          <Chip key={s.value} label={s.label} count={loading ? null : counts[s.value] || 0} active={status === s.value} onClick={() => onStatusFilter(s.value)} />
        ))}
        <select className={`pu-chip${severity !== "all" ? " pu-chip--set" : ""}`} value={severity} onChange={e => onSeverity(e.target.value)} aria-label="Severity">
          <option value="all">Any severity</option>
          {severities.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : reports.length === 0 ? (
        <Empty>
          <p>{total === 0 ? "No incidents recorded." : "No reports match."}</p>
          {total === 0 && <button className="pu-act pu-act--out" onClick={onNew}>New Report</button>}
        </Empty>
      ) : (
        <ul className="pu-list">
          {reports.map(r => (
            <li key={r.inc.id} className="pu-row">
              <button className="pu-open" onClick={() => setOpenId(r.inc.id)}>
                <span className="pu-dot" style={{ background: r.severity.dot }} aria-hidden="true" />
                <span className="pu-info">
                  <span className="pu-name">{r.child || r.inc.incidentType}</span>
                  <span className="pu-meta">{r.inc.incidentType} · {r.severity.label}</span>
                  <span className="pu-meta">{[r.status.label, r.when].filter(Boolean).join(" · ")}</span>
                  {r.inc.acknowledgementRequired && !r.inc.acknowledged && <span className="pu-note pu-note--wait">Waiting on parent</span>}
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
