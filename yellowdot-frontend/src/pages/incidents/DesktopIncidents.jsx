/**
 * DesktopIncidents.jsx — Incident Reports on a desktop or tablet, laid out like
 * Visitors and the Gate Register: the counts are the views, each report is one
 * row with the one step it needs next, and the whole report opens beside the
 * list. Display only; Incidents.jsx owns the data, the actions and the dialogs.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreVertical, Plus, RefreshCw, Search, X } from "lucide-react";
import { Button, Drawer, PageHeader } from "../../components/ui";
import { avatarGradient, initials } from "../gateRegister/helpers";
import IncidentDetail, { IncidentActions, ParentNote, Severity } from "./IncidentDetail";
import { NEXT, OTHER, SEVERITIES, isSerious, needsAction, placeName, severityName, statusName, typeName, whenText } from "./incidentMeta";
import "../gateRegister/desktopRegister.css";
import "../visitors/visitors.css";
import "./incidents.css";

function Row({ inc, busy, current, menuOpen, onMenu, onOpen, onStatus, onEdit, onDelete }) {
  const { t } = useTranslation("staff");
  const next = NEXT[inc.status];
  const parent = <ParentNote inc={inc} />;
  const about = [placeName(inc), inc.reportedByName && t("incidents.byName", { name: inc.reportedByName })].filter(Boolean).join(", ");
  return (
    <li className={`gd-row${menuOpen ? " gd-row--open" : ""}${inc.severity === "critical" && needsAction(inc) ? " vz-row--stale" : ""}${current ? " ir-row--current" : ""}`}>
      <button className="vz-open" onClick={() => onOpen(inc.id)}>
        <span className="gd-ava" style={{ background: avatarGradient(inc.child) }} aria-hidden="true">{initials(inc.child)}</span>
        <span className="gd-info">
          <span className="gd-name">{[inc.child, typeName(inc)].filter(Boolean).join(": ")} <Severity value={inc.severity} /></span>
          <span className="gd-meta">{about}</span>
          <span className="gd-meta">
            {[whenText(t, inc.incidentDate, inc.incidentTime), statusName(t, inc.status)].filter(Boolean).join(" · ")}
            {(inc.acknowledged || inc.acknowledgementRequired) && <> · {parent}</>}
          </span>
        </span>
      </button>
      {busy ? <span className="gd-busy" role="status" aria-label={t("form.saving")} />
        : next && (
          <button className={`gd-act${needsAction(inc) && isSerious(inc.severity) ? " vz-act--main" : ""}`} onClick={() => onStatus(inc, next)}
            aria-label={`${t(`incidents.to.${next}`)}: ${inc.child}`}>{t(`incidents.to.${next}`)}</button>
        )}
      <div className="gd-more-wrap">
        <button className="gd-more" aria-label={t("incidents.moreFor", { name: inc.child })} aria-expanded={menuOpen}
          onClick={e => { e.stopPropagation(); onMenu(menuOpen ? null : inc.id); }}>
          <MoreVertical size={17} />
        </button>
        {menuOpen && (
          <div className="gd-menu">
            <button onClick={() => onOpen(inc.id)}>{t("incidents.view")}</button>
            <button onClick={() => onEdit(inc)}>{t("form.edit")}</button>
            <button onClick={() => onStatus(inc, OTHER[inc.status])}>{t(`incidents.to.${OTHER[inc.status]}`)}</button>
            <button className="ir-bad" onClick={() => onDelete(inc)}>{t("form.delete")}</button>
          </div>
        )}
      </div>
    </li>
  );
}

export default function DesktopIncidents({
  view, onView, counts, loading, error, onRetry, reports, open, onOpen, busyId,
  search, onSearch, severity, onSeverity, onNew, ...actions
}) {
  const { t } = useTranslation("staff");
  const [menuId, setMenuId] = useState(null);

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

  const stats = [["action", t("incidents.views.action")], ["parent", t("incidents.views.parent")], ["resolved", t("incidents.views.resolved")], ["all", t("incidents.all")]];
  const filtered = !!search || severity !== "all";

  return (
    <div className="gd">
      <PageHeader
        title={t("incidents.title")}
        subtitle={t("incidents.subtitle")}
        actions={<>
          <Button variant="outline" size="md" icon onClick={onRetry} aria-label={t("incidents.refresh")} title={t("incidents.refresh")}><RefreshCw size={15} /></Button>
          <Button variant="primary" size="md" leftIcon={<Plus size={15} />} onClick={onNew}>{t("incidents.new")}</Button>
        </>}
      />

      <div className="gd-stats vz-stats" role="group" aria-label={t("incidents.show")}>
        {stats.map(([key, label]) => (
          <button key={key} className={`gd-stat${key === "parent" && counts?.parent ? " vz-stat--wait" : ""}`} aria-pressed={view === key} onClick={() => onView(key)}>
            <b>{counts ? counts[key] : "–"}</b><span>{label}</span>
          </button>
        ))}
      </div>

      <div className="gd-tools">
        <div className="gd-search">
          <Search size={16} aria-hidden="true" />
          <input value={search} onChange={e => onSearch(e.target.value)} placeholder={t("incidents.searchPh")} aria-label={t("incidents.searchPh")} />
          {search && <button onClick={() => onSearch("")} aria-label={t("incidents.clearSearch")}><X size={14} /></button>}
        </div>
        <select value={severity} onChange={e => onSeverity(e.target.value)} aria-label={t("incidents.severityLabel")}>
          <option value="all">{t("incidents.anySeverity")}</option>
          {SEVERITIES.map(s => <option key={s} value={s}>{severityName(t, s)}</option>)}
        </select>
      </div>

      {loading ? (
        <ul className="gd-list ir-list" aria-label={t("ui.loading")}>
          {Array.from({ length: 5 }, (_, i) => <li key={i} className="gd-row gd-row--ghost"><span className="gd-ava" /><span className="gd-bar" /></li>)}
        </ul>
      ) : error ? (
        <div className="gd-empty" role="alert">
          <p>{error}</p>
          <Button variant="outline" size="md" onClick={onRetry}>{t("common:actions.retry")}</Button>
        </div>
      ) : reports.length === 0 ? (
        <div className="gd-empty"><p>{filtered ? t("incidents.noMatch") : t(`incidents.empty.${view}`)}</p></div>
      ) : (
        <ul className="gd-list ir-list">
          {reports.map(inc => (
            <Row key={inc.id} inc={inc} busy={busyId === inc.id} current={open?.id === inc.id}
              menuOpen={menuId === inc.id} onMenu={setMenuId} onOpen={onOpen} {...actions} />
          ))}
        </ul>
      )}

      <Drawer isOpen={!!open} onClose={() => onOpen(null)} width={440}
        title={open ? [open.child, typeName(open)].filter(Boolean).join(": ") : ""}
        footer={open && <IncidentActions inc={open} busy={busyId === open.id} {...actions} />}>
        {open && <IncidentDetail inc={open} />}
      </Drawer>
    </div>
  );
}
